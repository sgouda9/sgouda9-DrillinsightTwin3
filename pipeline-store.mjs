import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.join(root, 'pipeline-data');
const databasePath = path.join(dataDirectory, 'drillsighttwin.sqlite');
const json = (value) => JSON.stringify(value);
const parse = (value) => value == null ? null : JSON.parse(value);

const schema = [
  'PRAGMA foreign_keys = ON;',
  'PRAGMA journal_mode = WAL;',
  'PRAGMA synchronous = FULL;',
  'PRAGMA busy_timeout = 5000;',
  'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS data_sources (source_id TEXT PRIMARY KEY, category TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS rigs (rig_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_simulated INTEGER NOT NULL CHECK (is_simulated IN (0,1)), payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS wells (well_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL REFERENCES rigs(rig_id), display_name TEXT NOT NULL, is_simulated INTEGER NOT NULL CHECK (is_simulated IN (0,1)), payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS operations (operation_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL REFERENCES rigs(rig_id), well_id TEXT NOT NULL REFERENCES wells(well_id), activity TEXT NOT NULL, is_simulated INTEGER NOT NULL CHECK (is_simulated IN (0,1)), payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS pumps (pump_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL REFERENCES rigs(rig_id), serial_number TEXT NOT NULL UNIQUE, manufacturer TEXT NOT NULL, model TEXT NOT NULL, installed_at TEXT, removed_at TEXT, meter_hours REAL, configuration_json TEXT NOT NULL, oem_limits_json TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS assemblies (assembly_id TEXT PRIMARY KEY, pump_id TEXT NOT NULL REFERENCES pumps(pump_id), assembly_type TEXT NOT NULL, serial_number TEXT, installed_at TEXT, removed_at TEXT, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS components (component_id TEXT PRIMARY KEY, assembly_id TEXT NOT NULL REFERENCES assemblies(assembly_id), component_type TEXT NOT NULL, cylinder INTEGER, serial_number TEXT, installed_at TEXT, removed_at TEXT, meter_hours REAL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS sensors (sensor_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, measured_quantity TEXT NOT NULL, location TEXT NOT NULL, axis TEXT, valid_from TEXT, valid_to TEXT, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS tags (tag_id TEXT PRIMARY KEY, sensor_id TEXT NOT NULL REFERENCES sensors(sensor_id), rig_id TEXT NOT NULL REFERENCES rigs(rig_id), well_id TEXT NOT NULL REFERENCES wells(well_id), operation_id TEXT NOT NULL REFERENCES operations(operation_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), assembly_id TEXT NOT NULL REFERENCES assemblies(assembly_id), component_id TEXT NOT NULL REFERENCES components(component_id), measured_quantity TEXT NOT NULL, unit TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS maintenance_events (maintenance_event_id TEXT PRIMARY KEY, component_id TEXT NOT NULL REFERENCES components(component_id), effective_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS inspections (inspection_id TEXT PRIMARY KEY, component_id TEXT NOT NULL REFERENCES components(component_id), effective_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS failure_events (failure_event_id TEXT PRIMARY KEY, component_id TEXT NOT NULL REFERENCES components(component_id), effective_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS raw_envelopes (envelope_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL REFERENCES rigs(rig_id), well_id TEXT NOT NULL REFERENCES wells(well_id), operation_id TEXT NOT NULL REFERENCES operations(operation_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), event_time TEXT NOT NULL, arrival_time TEXT NOT NULL, source_id TEXT NOT NULL, source_mode TEXT NOT NULL CHECK (source_mode = \'simulated\'), is_simulated INTEGER NOT NULL CHECK (is_simulated = 1), raw_payload_text TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS raw_pump_event_idx ON raw_envelopes(pump_id, event_time DESC, arrival_time DESC);',
  'CREATE INDEX IF NOT EXISTS raw_arrival_idx ON raw_envelopes(arrival_time DESC);',
  'CREATE TABLE IF NOT EXISTS telemetry_samples (sample_id TEXT PRIMARY KEY, envelope_id TEXT NOT NULL REFERENCES raw_envelopes(envelope_id), tag_id TEXT NOT NULL REFERENCES tags(tag_id), rig_id TEXT NOT NULL REFERENCES rigs(rig_id), well_id TEXT NOT NULL REFERENCES wells(well_id), operation_id TEXT NOT NULL REFERENCES operations(operation_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), assembly_id TEXT NOT NULL REFERENCES assemblies(assembly_id), component_id TEXT NOT NULL REFERENCES components(component_id), sensor_id TEXT NOT NULL REFERENCES sensors(sensor_id), event_time TEXT NOT NULL, arrival_time TEXT NOT NULL, value REAL, unit TEXT NOT NULL, quality TEXT NOT NULL, source_id TEXT NOT NULL, transformation_version TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS telemetry_envelope_idx ON telemetry_samples(envelope_id);',
  'CREATE INDEX IF NOT EXISTS samples_pump_event_idx ON telemetry_samples(pump_id, event_time DESC);',
  'CREATE INDEX IF NOT EXISTS samples_tag_event_idx ON telemetry_samples(tag_id, event_time DESC);',
  'CREATE TABLE IF NOT EXISTS feature_sets (feature_set_id TEXT PRIMARY KEY, envelope_id TEXT NOT NULL REFERENCES raw_envelopes(envelope_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), feature_version TEXT NOT NULL, input_window_start TEXT NOT NULL, input_window_end TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS features_envelope_idx ON feature_sets(envelope_id);',
  'CREATE INDEX IF NOT EXISTS features_pump_created_idx ON feature_sets(pump_id, created_at DESC);',
  'CREATE TABLE IF NOT EXISTS engineering_validations (validation_id TEXT PRIMARY KEY, feature_set_id TEXT NOT NULL REFERENCES feature_sets(feature_set_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), validation_version TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS predictions (prediction_id TEXT PRIMARY KEY, envelope_id TEXT NOT NULL REFERENCES raw_envelopes(envelope_id), feature_set_id TEXT NOT NULL REFERENCES feature_sets(feature_set_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), prediction_type TEXT NOT NULL, target TEXT NOT NULL, score REAL NOT NULL, score_type TEXT NOT NULL, model_version TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS predictions_envelope_idx ON predictions(envelope_id);',
  'CREATE INDEX IF NOT EXISTS predictions_pump_created_idx ON predictions(pump_id, created_at DESC);',
  'CREATE TABLE IF NOT EXISTS alert_events (alert_event_id TEXT PRIMARY KEY, alert_id TEXT NOT NULL, envelope_id TEXT REFERENCES raw_envelopes(envelope_id), pump_id TEXT NOT NULL REFERENCES pumps(pump_id), status TEXT NOT NULL, event_time TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS alert_events_id_idx ON alert_events(alert_id, event_time DESC);',
  'CREATE INDEX IF NOT EXISTS alert_events_envelope_idx ON alert_events(envelope_id, event_time DESC);',
  'CREATE TABLE IF NOT EXISTS alert_current (alert_id TEXT PRIMARY KEY, pump_id TEXT NOT NULL REFERENCES pumps(pump_id), status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS reviews (review_id TEXT PRIMARY KEY, alert_id TEXT NOT NULL REFERENCES alert_current(alert_id), reviewer_id TEXT NOT NULL, decision TEXT NOT NULL, reviewed_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS outcomes (outcome_id TEXT PRIMARY KEY, alert_id TEXT NOT NULL REFERENCES alert_current(alert_id), review_id TEXT NOT NULL REFERENCES reviews(review_id), outcome_type TEXT NOT NULL, effective_at TEXT NOT NULL, payload_json TEXT NOT NULL);',
  'CREATE TRIGGER IF NOT EXISTS raw_envelopes_immutable_update BEFORE UPDATE ON raw_envelopes BEGIN SELECT RAISE(ABORT, \'raw telemetry is immutable\'); END;',
  'CREATE TRIGGER IF NOT EXISTS raw_envelopes_immutable_delete BEFORE DELETE ON raw_envelopes BEGIN SELECT RAISE(ABORT, \'raw telemetry is immutable\'); END;',
  'CREATE TRIGGER IF NOT EXISTS telemetry_samples_immutable_update BEFORE UPDATE ON telemetry_samples BEGIN SELECT RAISE(ABORT, \'normalized telemetry is append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS telemetry_samples_immutable_delete BEFORE DELETE ON telemetry_samples BEGIN SELECT RAISE(ABORT, \'normalized telemetry is append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS feature_sets_immutable_update BEFORE UPDATE ON feature_sets BEGIN SELECT RAISE(ABORT, \'feature sets are append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS feature_sets_immutable_delete BEFORE DELETE ON feature_sets BEGIN SELECT RAISE(ABORT, \'feature sets are append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS predictions_immutable_update BEFORE UPDATE ON predictions BEGIN SELECT RAISE(ABORT, \'predictions are append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS predictions_immutable_delete BEFORE DELETE ON predictions BEGIN SELECT RAISE(ABORT, \'predictions are append-only\'); END;',
].join('\n');

export function createPipelineStore(catalog) {
  mkdirSync(dataDirectory, { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(schema);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(1, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(2, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(3, ?)').run(new Date().toISOString());
  seedCatalog(db, catalog);

  const statements = {
    hasEnvelope: db.prepare('SELECT 1 FROM raw_envelopes WHERE envelope_id = ?'),
    hasSample: db.prepare('SELECT 1 FROM telemetry_samples WHERE sample_id = ?'),
    insertRaw: db.prepare('INSERT INTO raw_envelopes(envelope_id,rig_id,well_id,operation_id,pump_id,event_time,arrival_time,source_id,source_mode,is_simulated,raw_payload_text,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'),
    insertSample: db.prepare('INSERT INTO telemetry_samples(sample_id,envelope_id,tag_id,rig_id,well_id,operation_id,pump_id,assembly_id,component_id,sensor_id,event_time,arrival_time,value,unit,quality,source_id,transformation_version,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'),
    insertFeature: db.prepare('INSERT INTO feature_sets(feature_set_id,envelope_id,pump_id,feature_version,input_window_start,input_window_end,created_at,payload_json) VALUES(?,?,?,?,?,?,?,?)'),
    insertEngineering: db.prepare('INSERT INTO engineering_validations(validation_id,feature_set_id,pump_id,validation_version,created_at,payload_json) VALUES(?,?,?,?,?,?)'),
    insertPrediction: db.prepare('INSERT INTO predictions(prediction_id,envelope_id,feature_set_id,pump_id,prediction_type,target,score,score_type,model_version,created_at,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)'),
    insertAlertEvent: db.prepare('INSERT INTO alert_events(alert_event_id,alert_id,envelope_id,pump_id,status,event_time,payload_json) VALUES(?,?,?,?,?,?,?)'),
    insertCurrentAlert: db.prepare('INSERT INTO alert_current(alert_id,pump_id,status,created_at,updated_at,payload_json) VALUES(?,?,?,?,?,?) ON CONFLICT(alert_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,payload_json=excluded.payload_json'),
    clearCurrentAlert: db.prepare("UPDATE alert_current SET status='cleared',updated_at=?,payload_json=? WHERE alert_id=?"),
    insertReview: db.prepare('INSERT INTO reviews(review_id,alert_id,reviewer_id,decision,reviewed_at,payload_json) VALUES(?,?,?,?,?,?)'),
    insertOutcome: db.prepare('INSERT INTO outcomes(outcome_id,alert_id,review_id,outcome_type,effective_at,payload_json) VALUES(?,?,?,?,?,?)'),
  };

  return {
    databasePath,
    hasEnvelope(id) { return Boolean(statements.hasEnvelope.get(id)); },
    hasSample(id) { return Boolean(statements.hasSample.get(id)); },
    persistEnvelope({ rawRecord, normalized, featureSet, prediction, alertEvent }) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const envelope = rawRecord.payload;
        statements.insertRaw.run(rawRecord.raw_record_id, envelope.rig_id, envelope.well_id, envelope.operation_id, envelope.pump_id, envelope.event_time, rawRecord.arrival_time, envelope.source_id, envelope.source_mode, 1, rawRecord.raw_payload_text, json(envelope));
        for (const sample of normalized) {
          statements.insertSample.run(sample.telemetry_sample_id, sample.raw_envelope_id, sample.tag_id, sample.rig_id, sample.well_id, sample.operation_id, sample.pump_id, sample.assembly_id, sample.component_id, sample.sensor_id, sample.event_time, sample.arrival_time, sample.value, sample.unit, sample.quality, sample.source_id, sample.transformation_version, json(sample));
        }
        statements.insertFeature.run(featureSet.feature_set_id, envelope.envelope_id, envelope.pump_id, featureSet.feature_version, featureSet.input_window.start, featureSet.input_window.end, featureSet.created_at, json(featureSet));
        const validation = featureSet.engineering_validation;
        statements.insertEngineering.run(validation.validation_id, featureSet.feature_set_id, envelope.pump_id, validation.validation_version, featureSet.created_at, json(validation));
        statements.insertPrediction.run(prediction.prediction_id, envelope.envelope_id, featureSet.feature_set_id, envelope.pump_id, prediction.prediction_type, prediction.target, prediction.score, prediction.score_type, prediction.model_version, prediction.created_at, json(prediction));
        if (alertEvent) {
          statements.insertAlertEvent.run(alertEvent.alert_event_id, alertEvent.alert_id, envelope.envelope_id, envelope.pump_id, alertEvent.status, alertEvent.created_at, json(alertEvent));
          if (alertEvent.status === 'open') statements.insertCurrentAlert.run(alertEvent.alert_id, envelope.pump_id, 'open', alertEvent.created_at, alertEvent.created_at, json(alertEvent));
          if (alertEvent.status === 'cleared') statements.clearCurrentAlert.run(alertEvent.created_at, json(alertEvent), alertEvent.alert_id);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    persistReview(review, outcome) {
      db.exec('BEGIN IMMEDIATE');
      try {
        statements.insertReview.run(review.review_id, review.alert_id, review.reviewer_id, review.decision, review.reviewed_at, json(review));
        if (outcome) statements.insertOutcome.run(outcome.outcome_id, outcome.alert_id, outcome.review_id, outcome.outcome_type, outcome.effective_at, json(outcome));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    getState() { return buildState(db, catalog); },
    getRawLatest(limit = 100) {
      return db.prepare('SELECT envelope_id,arrival_time,raw_payload_text,payload_json FROM raw_envelopes ORDER BY arrival_time DESC LIMIT ?').all(limit).map((row) => ({ raw_record_id: row.envelope_id, arrival_time: row.arrival_time, raw_payload_text: row.raw_payload_text, payload: parse(row.payload_json) }));
    },
    getRecentTelemetry(limit = 500) {
      return db.prepare('SELECT payload_json FROM telemetry_samples ORDER BY arrival_time DESC LIMIT ?').all(limit).map((row) => parse(row.payload_json));
    },
    getRecentFeatures(limit = 100) {
      return db.prepare('SELECT payload_json FROM feature_sets ORDER BY created_at DESC LIMIT ?').all(limit).map((row) => parse(row.payload_json));
    },
    getRecentPredictions(limit = 100) {
      return db.prepare('SELECT payload_json FROM predictions ORDER BY created_at DESC LIMIT ?').all(limit).map((row) => parse(row.payload_json));
    },
    getAlerts() {
      const state = this.getState();
      return { records: state.alerts, reviews: state.reviews, outcomes: state.outcomes, is_simulated: true };
    },
    getMaintenance() {
      return {
        events: db.prepare('SELECT payload_json FROM maintenance_events ORDER BY effective_at DESC').all().map((row) => parse(row.payload_json)),
        inspections: db.prepare('SELECT payload_json FROM inspections ORDER BY effective_at DESC').all().map((row) => parse(row.payload_json)),
        failures: db.prepare('SELECT payload_json FROM failure_events ORDER BY effective_at DESC').all().map((row) => parse(row.payload_json)),
        is_simulated: true,
      };
    },
    close() { db.close(); },
  };
}

function seedCatalog(db, catalog) {
  const insert = (sql, values) => db.prepare(sql).run(...values);
  for (const source of catalog.data_sources ?? []) insert('INSERT INTO data_sources(source_id,category,payload_json) VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET category=excluded.category,payload_json=excluded.payload_json', [source.source_id, source.category, json(source)]);
  for (const rig of catalog.rigs) insert('INSERT OR IGNORE INTO rigs(rig_id,display_name,is_simulated,payload_json) VALUES(?,?,?,?)', [rig.rig_id, rig.display_name, 1, json(rig)]);
  for (const well of catalog.wells) insert('INSERT OR IGNORE INTO wells(well_id,rig_id,display_name,is_simulated,payload_json) VALUES(?,?,?,?,?)', [well.well_id, well.rig_id, well.display_name, 1, json(well)]);
  for (const operation of catalog.operations) insert('INSERT OR IGNORE INTO operations(operation_id,rig_id,well_id,activity,is_simulated,payload_json) VALUES(?,?,?,?,?,?)', [operation.operation_id, operation.rig_id, operation.well_id, operation.activity, 1, json(operation)]);
  for (const pump of catalog.pumps) insert('INSERT OR IGNORE INTO pumps(pump_id,rig_id,serial_number,manufacturer,model,installed_at,removed_at,meter_hours,configuration_json,oem_limits_json,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [pump.pump_id, pump.rig_id, pump.serial_number, pump.manufacturer, pump.model, pump.installed_at, pump.removed_at, pump.meter_hours, json(pump.pump_configuration ?? {}), json(pump.oem_limits ?? {}), json(pump)]);
  for (const assembly of catalog.assemblies) insert('INSERT OR IGNORE INTO assemblies(assembly_id,pump_id,assembly_type,serial_number,installed_at,removed_at,payload_json) VALUES(?,?,?,?,?,?,?)', [assembly.assembly_id, assembly.pump_id, assembly.assembly_type, assembly.serial_number ?? null, assembly.installed_at ?? null, assembly.removed_at ?? null, json(assembly)]);
  for (const component of catalog.components) insert('INSERT OR IGNORE INTO components(component_id,assembly_id,component_type,cylinder,serial_number,installed_at,removed_at,meter_hours,payload_json) VALUES(?,?,?,?,?,?,?,?,?)', [component.component_id, component.assembly_id, component.component_type, component.cylinder ?? null, component.serial_number ?? null, component.installed_at ?? null, component.removed_at ?? null, component.meter_hours ?? null, json(component)]);
  for (const sensor of catalog.sensors) insert('INSERT INTO sensors(sensor_id,source_id,measured_quantity,location,axis,valid_from,valid_to,payload_json) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(sensor_id) DO UPDATE SET source_id=excluded.source_id,payload_json=excluded.payload_json', [sensor.sensor_id, sensor.source_id, sensor.measured_quantity, sensor.location, sensor.axis ?? null, sensor.valid_from ?? null, sensor.valid_to ?? null, json(sensor)]);
  for (const tag of catalog.tags) insert('INSERT INTO tags(tag_id,sensor_id,rig_id,well_id,operation_id,pump_id,assembly_id,component_id,measured_quantity,unit,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tag_id) DO UPDATE SET payload_json=excluded.payload_json', [tag.tag_id, tag.sensor_id, tag.rig_id, tag.well_id, tag.operation_id, tag.pump_id, tag.assembly_id, tag.component_id, tag.measured_quantity, tag.unit, json(tag)]);
  for (const event of catalog.maintenance_events) insert('INSERT INTO maintenance_events(maintenance_event_id,component_id,effective_at,payload_json) VALUES(?,?,?,?) ON CONFLICT(maintenance_event_id) DO UPDATE SET payload_json=excluded.payload_json', [event.maintenance_event_id, event.component_id, event.effective_at, json(event)]);
  for (const inspection of catalog.inspections) insert('INSERT INTO inspections(inspection_id,component_id,effective_at,payload_json) VALUES(?,?,?,?) ON CONFLICT(inspection_id) DO UPDATE SET payload_json=excluded.payload_json', [inspection.inspection_id, inspection.component_id, inspection.effective_at, json(inspection)]);
  for (const failure of catalog.failure_events) insert('INSERT OR IGNORE INTO failure_events(failure_event_id,component_id,effective_at,payload_json) VALUES(?,?,?,?)', [failure.failure_event_id, failure.component_id, failure.effective_at, json(failure)]);
}

function buildState(db, catalog) {
  const buildView = (envelopeId) => {
    const raw = db.prepare('SELECT envelope_id,arrival_time,payload_json FROM raw_envelopes WHERE envelope_id=?').get(envelopeId);
    if (!raw) return null;
    const payload = parse(raw.payload_json);
    const normalized = db.prepare('SELECT payload_json FROM telemetry_samples WHERE envelope_id=? ORDER BY rowid').all(envelopeId).map((row) => parse(row.payload_json));
    const featureRow = db.prepare('SELECT payload_json FROM feature_sets WHERE envelope_id=?').get(envelopeId);
    const predictionRow = db.prepare('SELECT payload_json FROM predictions WHERE envelope_id=?').get(envelopeId);
    const alertRow = db.prepare('SELECT payload_json FROM alert_events WHERE envelope_id=? ORDER BY event_time DESC LIMIT 1').get(envelopeId);
    const measurements = Object.fromEntries(normalized.map((sample) => [sample.measured_quantity, { value: sample.value, unit: sample.unit }]));
    const telemetry = { ...payload, received_at: raw.arrival_time, readings: normalized, measurements };
    return { raw_record_id: raw.envelope_id, telemetry, normalized, feature_set: featureRow ? parse(featureRow.payload_json) : null, prediction: predictionRow ? parse(predictionRow.payload_json) : null, alert: alertRow ? parse(alertRow.payload_json) : null };
  };
  const recentIds = db.prepare('SELECT envelope_id FROM raw_envelopes ORDER BY arrival_time DESC LIMIT 40').all().map((row) => row.envelope_id);
  const recent = recentIds.map(buildView).filter((view) => view?.feature_set && view?.prediction);
  const latestIds = db.prepare('SELECT (SELECT latest.envelope_id FROM raw_envelopes latest WHERE latest.pump_id=p.pump_id ORDER BY latest.event_time DESC,latest.arrival_time DESC LIMIT 1) AS envelope_id FROM pumps p').all().map((row) => row.envelope_id).filter(Boolean);
  const latest = latestIds.map(buildView).filter(Boolean).map((view) => view.telemetry);
  const latestFeatures = db.prepare('SELECT f.payload_json FROM pumps p JOIN feature_sets f ON f.feature_set_id=(SELECT latest.feature_set_id FROM feature_sets latest WHERE latest.pump_id=p.pump_id ORDER BY latest.created_at DESC LIMIT 1)').all().map((row) => parse(row.payload_json));
  const alerts = db.prepare("SELECT payload_json FROM alert_current WHERE status='open' ORDER BY updated_at DESC").all().map((row) => parse(row.payload_json));
  const reviews = db.prepare('SELECT payload_json FROM reviews ORDER BY reviewed_at DESC LIMIT 500').all().map((row) => parse(row.payload_json));
  const outcomes = db.prepare('SELECT payload_json FROM outcomes ORDER BY effective_at DESC LIMIT 500').all().map((row) => parse(row.payload_json));
  const predictions = db.prepare('SELECT payload_json FROM predictions ORDER BY created_at DESC LIMIT 100').all().map((row) => parse(row.payload_json));
  const sampleCount = db.prepare('SELECT COUNT(*) AS count FROM telemetry_samples').get().count;
  return {
    service: 'DrillSightTwin local pipeline demo', gateway_read_only: true, source_mode: 'simulated',
    simulated_data_notice: 'All records are generated locally. No rig sensors are connected.',
    schema_version: '1.0', sample_count_total: sampleCount, catalog,
    latest, latest_features: latestFeatures, recent, predictions, alerts, reviews, outcomes,
    storage: 'SQLite database with append-only raw and derived records at pipeline-data/drillsighttwin.sqlite',
  };
}
