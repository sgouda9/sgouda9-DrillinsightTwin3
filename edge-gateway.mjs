import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { catalog, pumpsByShortId, tagsById } from './pipeline-model.mjs';

// Read-only source adapter. This simulator emits readings; it has no write/control API.
const api = process.env.DRILLSIGHT_API || 'http://127.0.0.1:8766/api/v1/telemetry';
const intervalMs = Number(process.env.SAMPLE_INTERVAL_MS || 3000);
const runId = `sim-run-${randomUUID()}`;
let sequence = 0;

function readingFor(tag, cycle, asset, idle) {
  const pump = pumpsByShortId.get(asset);
  const configuration = pump.pump_configuration;
  const strokesPerMinute = idle ? 0 : Math.round(112 + cycle * 8);
  const displacementPerStrokeL = configuration.cylinder_count
    * Math.PI / 4
    * configuration.liner_inner_diameter_mm ** 2
    * configuration.stroke_length_mm / 1_000_000;
  const expectedFlowLMin = displacementPerStrokeL * strokesPerMinute * configuration.volumetric_efficiency_assumption;
  const signals = {
    vibration_rms: Number(((asset === 'MP-02' ? 7.0 : 5.2) + cycle * (asset === 'MP-02' ? 2.0 : 0.5)).toFixed(2)),
    discharge_pressure: idle ? 0 : Math.round(3300 + cycle * 160),
    suction_pressure: idle ? 0 : Number((12 + cycle).toFixed(1)),
    measured_flow: idle ? 0 : Math.round(expectedFlowLMin * (0.992 + cycle * 0.016)),
    pump_speed: strokesPerMinute,
    motor_current: idle ? 0 : Math.round(405 + cycle * 28),
  };
  return { sample_id: `${runId}:${sequence}:${tag.tag_id}`, tag_id: tag.tag_id, value: signals[tag.measured_quantity], unit: tag.unit, quality: 'good' };
}

async function* readTelemetry() {
  for (;;) {
    sequence += 1;
    const eventTime = new Date().toISOString();
    for (const asset of ['MP-01', 'MP-02']) {
      const pump = pumpsByShortId.get(asset);
      const phase = asset === 'MP-02' ? 1.2 : 0;
      const cycle = (Math.sin(sequence / 3 + phase) + 1) / 2;
      const idle = sequence % 17 === 0;
      const tags = catalog.tags.filter((tag) => tag.pump_id === pump.pump_id);
      yield {
        schema_version: '1.0',
        envelope_id: `${runId}:${asset}:${sequence}`,
        run_id: runId,
        sequence,
        event_time: eventTime,
      source_id: 'simulated-edge-gateway-falcon-07',
      source_contributions: [
        { source_id: 'sim-edr-falcon-07', category: 'EDR', fields: ['pump_speed', 'measured_flow', 'operation_mode', 'circulation_mode', 'activity', 'mud_context'] },
        { source_id: 'sim-plc-falcon-07', category: 'PLC', fields: ['discharge_pressure', 'suction_pressure', 'motor_current', 'run_state'] },
        { source_id: 'sim-vibration-falcon-07', category: 'Vibration sensor', fields: ['vibration_rms'] },
      ],
        source_mode: 'simulated',
        is_simulated: true,
        gateway_read_only: true,
        rig_id: pump.rig_id,
        well_id: 'well-falcon-07-demo-001',
        operation_id: 'operation-falcon-07-demo-001',
        pump_id: pump.pump_id,
        run_state: idle ? 'stopped' : 'running',
        operation_mode: 'drilling',
        circulation_mode: idle ? 'off' : 'active',
        operating_state: idle ? 'idle' : 'circulation',
        activity: 'drilling',
        mud_context: { density_sg: 1.2, viscosity_cp: 38, temperature_c: 28, is_simulated: true },
        readings: tags.map((tag) => readingFor(tag, cycle, asset, idle)),
      };
    }
    await sleep(intervalMs);
  }
}

console.log(`Read-only gateway demo → ${api}`);
console.log('Source: SIMULATED. Stable rig/pump/component/sensor/tag IDs are attached to every reading. No control route exists.');
for await (const envelope of readTelemetry()) {
  const invalidTag = envelope.readings.some((reading) => !tagsById.has(reading.tag_id));
  if (invalidTag) { console.error(`Unknown tag in ${envelope.envelope_id}; dropping envelope.`); continue; }
  try {
    const response = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(envelope), signal: AbortSignal.timeout(5000) });
    if (!response.ok) console.error(`Rejected ${envelope.envelope_id}: ${response.status} ${await response.text()}`);
    else console.log(`Accepted simulated ${envelope.pump_id} sequence ${envelope.sequence}`);
  } catch (error) {
    console.error(`Gateway delivery failed; sample was not persisted locally: ${error.message}`);
    await sleep(1000);
  }
}
