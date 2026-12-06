import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { catalog, tagsById, sensorsById, componentsById } from './pipeline-model.mjs';
import { calculateEngineeringValidation } from './engineering-checks.mjs';
import { createPipelineStore } from './pipeline-store.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8766);
const MAX_BODY_BYTES = 32 * 1024;
const store = createPipelineStore(catalog);
const startupState = store.getState();
const latestByPump = new Map(startupState.latest.map((pump) => [pump.pump_id, pump]));
const activeAlertByPump = new Map(startupState.alerts.map((alert) => [alert.pump_id, alert.alert_id]));
const clients = new Set();
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.png': 'image/png', '.ico': 'image/x-icon',
};

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  });
  res.end(JSON.stringify(body));
}

function publish(event, data) {
  const frame = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const client of clients) if (!client.destroyed) client.write(frame);
}

function finiteNumber(value) { return typeof value === 'number' && Number.isFinite(value); }

function validateEnvelope(record) {
  const errors = [];
  if (record?.schema_version !== '1.0') errors.push('schema_version must be 1.0');
  if (typeof record?.envelope_id !== 'string' || !record.envelope_id) errors.push('envelope_id is required');
  if (typeof record?.event_time !== 'string' || !Number.isFinite(Date.parse(record.event_time))) errors.push('event_time must be ISO-8601');
  if (!Number.isInteger(record?.sequence) || record.sequence < 0) errors.push('sequence must be a non-negative integer');
  if (record?.gateway_read_only !== true) errors.push('gateway_read_only must be true');
  if (record?.is_simulated !== true || record?.source_mode !== 'simulated') errors.push('this build accepts only explicitly simulated data');
  if (typeof record?.source_id !== 'string' || !record.source_id) errors.push('source_id is required');
  const contributionIds = new Set((Array.isArray(record?.source_contributions) ? record.source_contributions : []).map((item) => item?.source_id));
  if (contributionIds.size < 3) errors.push('source_contributions must include simulated EDR, PLC, and vibration sources');
  for (const sourceId of contributionIds) {
    if (!catalog.data_sources.some((source) => source.source_id === sourceId && ['EDR', 'PLC', 'Vibration sensor'].includes(source.category))) errors.push('unknown telemetry source contribution ' + sourceId);
  }
  if (!['running', 'stopped'].includes(record?.run_state)) errors.push('run_state must be running or stopped');
  if (!['drilling', 'tripping', 'circulating', 'idle'].includes(record?.operation_mode)) errors.push('operation_mode must describe the well activity');
  if (!['active', 'off'].includes(record?.circulation_mode)) errors.push('circulation_mode must be active or off');
  if (record?.run_state === 'stopped' && record?.circulation_mode !== 'off') errors.push('a stopped pump cannot have active circulation');
  if (!['circulation', 'idle'].includes(record?.operating_state)) errors.push('operating_state must be circulation or idle');
  const pump = catalog.pumps.find((item) => item.pump_id === record?.pump_id);
  if (!pump) errors.push('pump_id is not in the demo asset registry');
  if (pump && pump.rig_id !== record.rig_id) errors.push('pump/rig relationship does not match the asset registry');
  if (!catalog.wells.some((item) => item.well_id === record?.well_id && item.rig_id === record?.rig_id)) errors.push('well/rig relationship does not match the asset registry');
  if (!catalog.operations.some((item) => item.operation_id === record?.operation_id && item.rig_id === record?.rig_id && item.well_id === record?.well_id)) errors.push('operation relationship does not match the asset registry');
  if (!Array.isArray(record?.readings) || record.readings.length < 1 || record.readings.length > 128) errors.push('readings must contain 1 to 128 tagged samples');
  const sampleIds = new Set();
  const tagIds = new Set();
  const acceptedQuality = new Set(['good', 'uncertain', 'bad', 'missing', 'out_of_range']);
  for (const sample of record?.readings || []) {
    const tag = tagsById.get(sample?.tag_id);
    if (!tag) { errors.push('unknown tag_id ' + (sample?.tag_id ?? '')); continue; }
    if (tag.pump_id !== record.pump_id || tag.rig_id !== record.rig_id || tag.well_id !== record.well_id || tag.operation_id !== record.operation_id) errors.push('tag ' + tag.tag_id + ' does not belong to supplied rig/well/operation/pump');
    if (!contributionIds.has(tag.source_id)) errors.push('tag source ' + tag.source_id + ' is missing from source_contributions');
    if (sample.unit !== tag.unit) errors.push('unit mismatch for ' + tag.tag_id + '; expected ' + tag.unit);
    if (!acceptedQuality.has(sample.quality)) errors.push('invalid quality for ' + tag.tag_id);
    if (sample.quality === 'missing' ? sample.value !== null : !finiteNumber(sample.value)) errors.push('value for ' + tag.tag_id + ' must be finite unless quality is missing');
    if (typeof sample.sample_id !== 'string' || !sample.sample_id) errors.push('sample_id is required for ' + tag.tag_id);
    else if (sampleIds.has(sample.sample_id) || store.hasSample(sample.sample_id)) errors.push('duplicate sample_id ' + sample.sample_id);
    if (tagIds.has(sample.tag_id)) errors.push('duplicate tag_id ' + sample.tag_id + ' in one envelope');
    sampleIds.add(sample.sample_id); tagIds.add(sample.tag_id);
    const sensor = sensorsById.get(tag.sensor_id);
    const eventTime = Date.parse(record.event_time);
    if (sensor?.valid_from && eventTime < Date.parse(sensor.valid_from)) errors.push('event_time predates sensor/tag validity for ' + tag.tag_id);
    if (sensor?.valid_to && eventTime >= Date.parse(sensor.valid_to)) errors.push('event_time is outside sensor/tag validity for ' + tag.tag_id);
  }
  for (const forbidden of ['command', 'target', 'control_value', 'write_tag', 'actuator']) {
    if (Object.hasOwn(record || {}, forbidden)) errors.push('field ' + forbidden + ' is forbidden on the read-only telemetry path');
  }
  return errors;
}

async function readJsonBody(req) {
  const chunks = [];
  let byteLength = 0;
  for await (const chunk of req) {
    byteLength += chunk.length;
    if (byteLength > MAX_BODY_BYTES) throw new Error('request body exceeds 32 KB limit');
    chunks.push(chunk);
  }
  const rawText = Buffer.concat(chunks).toString('utf8');
  try { return { body: JSON.parse(rawText), rawText }; }
  catch { throw new Error('invalid JSON'); }
}

function makeNormalized(sample, envelope, tag, receivedAt, lateDataStatus) {
  const sensor = sensorsById.get(tag.sensor_id);
  const component = componentsById.get(tag.component_id);
  return {
    telemetry_sample_id: sample.sample_id,
    raw_envelope_id: envelope.envelope_id,
    rig_id: tag.rig_id, well_id: tag.well_id, operation_id: tag.operation_id,
    pump_id: tag.pump_id, assembly_id: tag.assembly_id, component_id: tag.component_id,
    sensor_id: tag.sensor_id, tag_id: tag.tag_id,
    event_time: envelope.event_time, arrival_time: receivedAt,
    value: sample.value, unit: sample.unit, quality: sample.quality,
    source_id: tag.source_id, gateway_source_id: envelope.source_id, source_mode: envelope.source_mode, is_simulated: true,
    run_state: envelope.run_state, operation_mode: envelope.operation_mode, circulation_mode: envelope.circulation_mode,
    operating_state: envelope.operating_state, activity: envelope.activity,
    mud_context: envelope.mud_context,
    measured_quantity: tag.measured_quantity,
    transformation_version: 'identity-normalization-v1',
    sensor_calibration_id: sensor?.calibration?.calibration_id ?? null,
    component_type: component?.component_type ?? null,
    late_data_status: lateDataStatus,
  };
}

function makeFeatureSet(envelope, normalized, receivedAt) {
  const byQuantity = Object.fromEntries(normalized.filter((item) => item.quality === 'good').map((item) => [item.measured_quantity, item.value]));
  const pump = catalog.pumps.find((item) => item.pump_id === envelope.pump_id);
  const powerAssemblyIds = new Set(catalog.assemblies.filter((item) => item.pump_id === envelope.pump_id && item.assembly_type === 'power_end').map((item) => item.assembly_id));
  const motor = catalog.components.find((item) => item.component_type === 'electric_motor' && powerAssemblyIds.has(item.assembly_id));
  const sensorRecords = normalized.map((item) => sensorsById.get(item.sensor_id)).filter(Boolean);
  const engineeringValidation = calculateEngineeringValidation(pump, {
    ...byQuantity, raw_envelope_id: envelope.envelope_id, mud_context: envelope.mud_context,
  }, sensorRecords, motor);
  return {
    feature_set_id: 'features-' + envelope.envelope_id,
    rig_id: envelope.rig_id, well_id: envelope.well_id, operation_id: envelope.operation_id, pump_id: envelope.pump_id,
    raw_envelope_id: envelope.envelope_id,
    telemetry_sample_ids: normalized.map((item) => item.telemetry_sample_id),
    input_window: { start: envelope.event_time, end: envelope.event_time, kind: 'single-sample demo window' },
    source_lineage: { source_contributions: envelope.source_contributions, sample_source_ids: [...new Set(normalized.map((item) => item.source_id))] },
    operation_context: { run_state: envelope.run_state, operation_mode: envelope.operation_mode, circulation_mode: envelope.circulation_mode, activity: envelope.activity, mud_properties: envelope.mud_context },
    features: {
      vibration_rms_mm_s: byQuantity.vibration_rms ?? null,
      discharge_pressure_psi: byQuantity.discharge_pressure ?? null,
      suction_pressure_psi: byQuantity.suction_pressure ?? null,
      measured_flow_l_min: byQuantity.measured_flow ?? null,
      strokes_per_min: byQuantity.pump_speed ?? null,
      motor_current_a: byQuantity.motor_current ?? null,
      run_state: envelope.run_state,
      operation_mode: envelope.operation_mode,
      circulation_mode: envelope.circulation_mode,
    },
    engineering_validation: engineeringValidation,
    feature_version: 'demo-feature-set-v2',
    transformation_version: 'identity-normalization-v1',
    source_mode: 'simulated', is_simulated: true, created_at: receivedAt,
  };
}

function makeRuleIndicator(envelope, featureSet, receivedAt) {
  const value = featureSet.features.vibration_rms_mm_s;
  const eligible = envelope.run_state === 'running' && envelope.circulation_mode === 'active' && typeof value === 'number';
  const threshold = 8;
  const triggered = eligible && value >= threshold;
  return {
    prediction_id: 'prediction-' + envelope.envelope_id,
    rig_id: envelope.rig_id, well_id: envelope.well_id, operation_id: envelope.operation_id, pump_id: envelope.pump_id,
    raw_envelope_id: envelope.envelope_id,
    prediction_type: 'rule_indicator',
    target: 'illustrative_vibration_review',
    failure_mode_id: null,
    horizon: 'current single-sample window',
    score: triggered ? 1 : 0,
    score_type: 'binary_rule_indicator',
    failure_probability: null,
    confidence: null,
    calibration: 'not applicable; heuristic only',
    evaluation_status: eligible ? 'evaluated' : 'suppressed_inactive_mode_or_missing_quality',
    model_version: 'illustrative-threshold-rule-v1',
    feature_set_id: featureSet.feature_set_id,
    input_window: featureSet.input_window,
    evidence: {
      metric: 'vibration_rms_mm_s', observed_value: value, threshold_value: threshold, threshold_unit: 'mm/s',
      statement: 'Demo rule only; not a validated alarm limit, anomaly score, failure probability, or remaining useful life.',
    },
    source_mode: 'simulated', is_simulated: true, created_at: receivedAt,
  };
}

async function processEnvelope(envelope, rawPayloadText, receivedAt) {
  const previous = latestByPump.get(envelope.pump_id);
  const isLate = previous && Date.parse(envelope.event_time) < Date.parse(previous.event_time);
  const lateDataStatus = isLate ? 'late_arrival' : 'on_time_or_latest';
  const rawRecord = { raw_record_id: envelope.envelope_id, arrival_time: receivedAt, raw_payload_text: rawPayloadText, payload: envelope };
  const normalized = envelope.readings.map((sample) => makeNormalized(sample, envelope, tagsById.get(sample.tag_id), receivedAt, lateDataStatus));
  const featureSet = makeFeatureSet(envelope, normalized, receivedAt);
  const prediction = makeRuleIndicator(envelope, featureSet, receivedAt);
  let alertEvent = null;
  if (!isLate && prediction.evaluation_status === 'evaluated') {
    const activeAlertId = activeAlertByPump.get(envelope.pump_id);
    if (prediction.score === 1 && !activeAlertId) {
      alertEvent = {
        alert_event_id: 'alert-event-' + randomUUID(),
        alert_id: 'alert-' + envelope.envelope_id,
        prediction_id: prediction.prediction_id,
        rig_id: envelope.rig_id, well_id: envelope.well_id, operation_id: envelope.operation_id, pump_id: envelope.pump_id,
        component_id: normalized.find((item) => item.measured_quantity === 'vibration_rms')?.component_id ?? null,
        status: 'open', severity: 'review', title: 'Illustrative vibration review',
        evidence: prediction.evidence, source_mode: 'simulated', is_simulated: true, created_at: receivedAt,
      };
    } else if (prediction.score === 0 && activeAlertId) {
      alertEvent = {
        alert_event_id: 'alert-event-' + randomUUID(),
        alert_id: activeAlertId, pump_id: envelope.pump_id, status: 'cleared',
        event_type: 'alert_state_transition', evidence: 'Demo signal returned below illustrative threshold',
        source_mode: 'simulated', is_simulated: true, created_at: receivedAt,
      };
    }
  }

  store.persistEnvelope({ rawRecord, normalized, featureSet, prediction, alertEvent });
  const measurements = Object.fromEntries(normalized.map((item) => [item.measured_quantity, { value: item.value, unit: item.unit }]));
  const telemetry = { ...envelope, received_at: receivedAt, late_data_status: lateDataStatus, readings: normalized, measurements };
  const envelopeView = { raw_record_id: envelope.envelope_id, telemetry, normalized, feature_set: featureSet, prediction, alert: alertEvent };
  if (!isLate && (!previous || Date.parse(envelope.event_time) >= Date.parse(previous.event_time))) latestByPump.set(envelope.pump_id, telemetry);
  if (alertEvent?.status === 'open') {
    activeAlertByPump.set(envelope.pump_id, alertEvent.alert_id);
    publish('alert', alertEvent);
  }
  if (alertEvent?.status === 'cleared') activeAlertByPump.delete(envelope.pump_id);
  publish('telemetry', envelopeView);
  return envelopeView;
}

async function ingest(req, res) {
  let parsed;
  try { parsed = await readJsonBody(req); }
  catch (error) { return json(res, 400, { error: error.message }); }
  const envelope = parsed.body;
  const errors = validateEnvelope(envelope);
  if (errors.length) return json(res, 422, { error: 'telemetry rejected', details: errors });
  if (store.hasEnvelope(envelope.envelope_id)) return json(res, 409, { error: 'duplicate envelope_id' });
  const receivedAt = new Date().toISOString();
  try {
    const view = await processEnvelope(envelope, parsed.rawText, receivedAt);
    return json(res, 202, {
      accepted: true, envelope_id: envelope.envelope_id, sample_ids: envelope.readings.map((reading) => reading.sample_id),
      source_mode: 'simulated', gateway_read_only: true,
      late_data_status: view.telemetry.late_data_status,
      feature_set_id: view.feature_set.feature_set_id,
      prediction_id: view.prediction.prediction_id,
      engineering_validation_id: view.feature_set.engineering_validation.validation_id,
    });
  } catch (error) {
    const status = String(error.message).includes('UNIQUE constraint failed') ? 409 : 500;
    return json(res, status, { error: status === 409 ? 'duplicate sample or envelope ID' : 'database transaction failed', detail: error.message });
  }
}

async function reviewAlert(req, res, alertId) {
  let parsed;
  try { parsed = await readJsonBody(req); }
  catch (error) { return json(res, 400, { error: error.message }); }
  const body = parsed.body;
  const alert = store.getState().alerts.find((item) => item.alert_id === alertId);
  if (!alert) return json(res, 404, { error: 'open alert not found' });
  const decisions = ['acknowledged', 'false_positive', 'maintenance_planned'];
  if (!decisions.includes(body?.decision)) return json(res, 422, { error: 'decision must be acknowledged, false_positive, or maintenance_planned' });
  if (typeof body?.reviewer_id !== 'string' || !body.reviewer_id.trim()) return json(res, 422, { error: 'reviewer_id is required' });
  const reviewedAt = new Date().toISOString();
  const review = {
    review_id: 'review-' + randomUUID(), alert_id: alertId, reviewer_id: body.reviewer_id, source_id: 'sim-human-feedback-falcon-07',
    decision: body.decision, note: typeof body.note === 'string' ? body.note.slice(0, 1000) : '',
    reviewed_at: reviewedAt, source_mode: 'simulated', is_simulated: true,
  };
  let outcome = null;
  if (body.outcome && typeof body.outcome === 'object') {
    const effectiveAt = typeof body.outcome.effective_at === 'string' && Number.isFinite(Date.parse(body.outcome.effective_at))
      ? body.outcome.effective_at : reviewedAt;
    outcome = {
      outcome_id: 'outcome-' + randomUUID(), alert_id: alertId, review_id: review.review_id, source_id: 'sim-human-feedback-falcon-07',
      outcome_type: String(body.outcome.type || 'unspecified').slice(0, 80),
      detail: String(body.outcome.detail || '').slice(0, 1000), effective_at: effectiveAt,
      source_mode: 'simulated', is_simulated: true,
    };
  }
  try {
    store.persistReview(review, outcome);
    publish('review', { review, outcome });
    return json(res, 201, { review, outcome });
  } catch (error) {
    return json(res, 500, { error: 'review persistence failed', detail: error.message });
  }
}

function serveStatic(urlPath, res) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath.split('?')[0]); }
  catch { res.writeHead(400); return res.end('Bad URL'); }
  if (decoded.includes('\\') || decoded.split('/').some((segment) => segment === '..' || segment === '.')) {
    res.writeHead(403); return res.end('Forbidden');
  }
  const dist = path.join(root, 'dist');
  let candidate;
  if (decoded === '/pipeline.html' || decoded === '/pipeline') {
    if (!existsSync(path.join(dist, 'index.html'))) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      return res.end('React application is not built yet. Run npm run build first.');
    }
    candidate = path.join(dist, 'index.html');
  } else if (decoded.startsWith('/assets/')) {
    const builtAsset = path.resolve(dist, decoded.slice(1));
    const prototypeAsset = path.resolve(root, decoded.slice(1));
    candidate = existsSync(builtAsset) ? builtAsset : existsSync(prototypeAsset) ? prototypeAsset : null;
    if (!candidate) { res.writeHead(404); return res.end('Not found'); }
  } else if (decoded === '/index.html') {
    candidate = path.join(root, 'index.html');
  } else {
    res.writeHead(404); return res.end('Not found');
  }
  if (!candidate.startsWith(root + path.sep) && candidate !== path.join(root, 'index.html')) {
    res.writeHead(403); return res.end('Forbidden');
  }
  createReadStream(candidate)
    .on('error', () => { if (!res.headersSent) res.writeHead(404); res.end('Not found'); })
    .on('open', () => {
      const hashedAsset = candidate.includes(path.sep + 'assets' + path.sep);
      res.writeHead(200, {
        'content-type': mime[path.extname(candidate)] || 'application/octet-stream',
        'cache-control': hashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'",
      });
    })
    .pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://' + host + ':' + port);
  if (req.method === 'GET' && url.pathname === '/api/v1/health') {
    return json(res, 200, { ok: true, gateway_read_only: true, source_mode: 'simulated', database: 'sqlite', schema_version: '1.0', auth_enabled: false, control_routes: false });
  }
  if (req.method === 'GET' && url.pathname === '/api/v1/catalog') return json(res, 200, { catalog, is_simulated: true });
  if (req.method === 'GET' && url.pathname === '/api/v1/state') return json(res, 200, store.getState());
  if (req.method === 'GET' && url.pathname === '/api/v1/telemetry/recent') return json(res, 200, { records: store.getRecentTelemetry(), is_simulated: true });
  if (req.method === 'GET' && url.pathname === '/api/v1/features/recent') return json(res, 200, { records: store.getRecentFeatures(), is_simulated: true });
  if (req.method === 'GET' && url.pathname === '/api/v1/predictions/recent') return json(res, 200, { records: store.getRecentPredictions(), is_simulated: true });
  if (req.method === 'GET' && url.pathname === '/api/v1/alerts') return json(res, 200, store.getAlerts());
  if (req.method === 'GET' && url.pathname === '/api/v1/maintenance') return json(res, 200, store.getMaintenance());
  if (req.method === 'GET' && url.pathname === '/api/v1/raw/latest') {
    const requestedLimit = Number(url.searchParams.get('limit')) || 20;
    const limit = Math.max(1, Math.min(50, Math.floor(requestedLimit)));
    return json(res, 200, { records: store.getRawLatest(limit), is_simulated: true, immutable_store: store.databasePath });
  }
  if (req.method === 'POST' && url.pathname === '/api/v1/telemetry') return ingest(req, res);
  const reviewMatch = url.pathname.match(/^\/api\/v1\/alerts\/([^/]+)\/reviews$/);
  if (req.method === 'POST' && reviewMatch) return reviewAlert(req, res, decodeURIComponent(reviewMatch[1]));
  if (req.method === 'GET' && url.pathname === '/api/v1/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('event: snapshot\ndata: ' + JSON.stringify(store.getState()) + '\n\n');
    clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
  return json(res, 405, { error: 'method not allowed' });
});

server.headersTimeout = 10000;
server.requestTimeout = 15000;
server.keepAliveTimeout = 5000;
server.listen(port, host, () => {
  console.log('DrillSightTwin production build server: http://' + host + ':' + port + '/pipeline.html');
  console.log('Database: ' + store.databasePath);
  console.log('Mode: read-only gateway · simulated source only · authentication not configured');
});
setInterval(() => { for (const client of clients) if (!client.destroyed) client.write(': keep-alive\n\n'); }, 15000).unref();
