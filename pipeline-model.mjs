// Stable demo master data. Replace these synthetic IDs with controlled IDs from the asset registry.
export const catalog = {
  data_sources: [
    { source_id: 'sim-edr-falcon-07', category: 'EDR', display_name: 'Simulated Electronic Drilling Recorder', role: 'Stroke rate, measured flow, activity, mode, and mud context', status: 'streaming', is_simulated: true },
    { source_id: 'sim-plc-falcon-07', category: 'PLC', display_name: 'Simulated pump PLC', role: 'Discharge/suction pressure, motor current, and pump run state', status: 'streaming', is_simulated: true },
    { source_id: 'sim-vibration-falcon-07', category: 'Vibration sensor', display_name: 'Simulated power-end vibration sensors', role: 'Pump-mounted vibration RMS by pump/component', status: 'streaming', is_simulated: true },
    { source_id: 'sim-maintenance-falcon-07', category: 'Maintenance records', display_name: 'Simulated CMMS / maintenance log', role: 'Maintenance and inspection history', status: 'seeded records', is_simulated: true },
    { source_id: 'sim-human-feedback-falcon-07', category: 'Human feedback', display_name: 'Simulated operator review', role: 'Alert acknowledgement, disposition, and outcome', status: 'review events', is_simulated: true },
  ],
  rigs: [{ rig_id: 'rig-falcon-07-demo', display_name: 'Falcon-07', is_simulated: true }],
  wells: [{ well_id: 'well-falcon-07-demo-001', rig_id: 'rig-falcon-07-demo', display_name: 'Demo Well 001', is_simulated: true }],
  operations: [{ operation_id: 'operation-falcon-07-demo-001', rig_id: 'rig-falcon-07-demo', well_id: 'well-falcon-07-demo-001', activity: 'drilling', description: 'Synthetic drilling operation context', is_simulated: true }],
  pumps: [],
  assemblies: [],
  components: [],
  sensors: [],
  tags: [],
  maintenance_events: [],
  inspections: [],
  failure_events: [],
};

const channels = [
  { key: 'vibration_rms_mm_s', quantity: 'vibration_rms', unit: 'mm/s', location: 'power_end', axis: 'radial', component_type: 'power_end_bearing', sampling_hz: 1, calibration_id: 'cal-demo-vibration-v1', source_id: 'sim-vibration-falcon-07' },
  { key: 'discharge_pressure_psi', quantity: 'discharge_pressure', unit: 'psi', location: 'discharge_manifold', axis: null, component_type: 'discharge_manifold', sampling_hz: 1, calibration_id: 'cal-demo-pressure-v1', source_id: 'sim-plc-falcon-07' },
  { key: 'suction_pressure_psi', quantity: 'suction_pressure', unit: 'psi', location: 'suction_manifold', axis: null, component_type: 'suction_manifold', sampling_hz: 1, calibration_id: 'cal-demo-suction-pressure-v1', source_id: 'sim-plc-falcon-07' },
  { key: 'measured_flow_l_min', quantity: 'measured_flow', unit: 'L/min', location: 'discharge_line', axis: null, component_type: 'flow_meter', sampling_hz: 1, calibration_id: 'cal-demo-flow-v1', source_id: 'sim-edr-falcon-07' },
  { key: 'strokes_per_min', quantity: 'pump_speed', unit: 'spm', location: 'power_end', axis: null, component_type: 'power_end', sampling_hz: 1, calibration_id: 'cal-demo-speed-v1', source_id: 'sim-edr-falcon-07' },
  { key: 'current_a', quantity: 'motor_current', unit: 'A', location: 'drive_cabinet', axis: null, component_type: 'electric_motor', sampling_hz: 1, calibration_id: 'cal-demo-current-v1', source_id: 'sim-plc-falcon-07' },
];

for (const pumpNumber of ['01', '02']) {
  const short = `mp-${pumpNumber}`;
  const pumpId = `pump-falcon-07-${short}`;
  const powerAssembly = `assembly-falcon-07-${short}-power-end`;
  const fluidAssembly = `assembly-falcon-07-${short}-fluid-end`;
  const bearing = `component-falcon-07-${short}-power-end-bearing-01`;
  const motor = `component-falcon-07-${short}-electric-motor-01`;
  const valve = `component-falcon-07-${short}-fluid-end-valve-seat-cylinder-02`;
  const manifold = `component-falcon-07-${short}-discharge-manifold-01`;
  const suctionManifold = `component-falcon-07-${short}-suction-manifold-01`;
  const flowMeter = `component-falcon-07-${short}-flow-meter-01`;
  catalog.pumps.push({
    pump_id: pumpId, rig_id: 'rig-falcon-07-demo', manufacturer: 'Synthetic demo', model: 'Triplex demo model', pump_type: 'triplex mud pump',
    serial_number: `SIM-F07-MP${pumpNumber}`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 4610 : 4820,
    pump_configuration: { configuration_type: 'triplex_single_acting', cylinder_count: 3, stroke_length_mm: 279.4, liner_inner_diameter_mm: 152.4, rod_diameter_mm: null, volumetric_efficiency_assumption: 0.90, source_status: 'illustrative_unverified', note: 'Synthetic demo assumptions only; replace with installed pump and liner records plus field-calibrated volumetric efficiency.' },
    oem_limits: { maximum_differential_pressure_psi: null, maximum_flow_l_min: null, maximum_hydraulic_power_kw: null, maximum_motor_current_a: null, source_document_id: null, status: 'not_supplied' },
    is_simulated: true,
  });
  catalog.assemblies.push(
    { assembly_id: powerAssembly, pump_id: pumpId, assembly_type: 'power_end', serial_number: `SIM-${pumpId}-PE`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, is_simulated: true },
    { assembly_id: fluidAssembly, pump_id: pumpId, assembly_type: 'fluid_end', serial_number: `SIM-${pumpId}-FE`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, is_simulated: true },
  );
  catalog.components.push(
    { component_id: bearing, assembly_id: powerAssembly, component_type: 'power_end_bearing', cylinder: null, manufacturer: 'Synthetic demo', model: 'Bearing demo', serial_number: `SIM-${pumpId}-BRG`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 2170 : 1910, is_simulated: true },
    { component_id: motor, assembly_id: powerAssembly, component_type: 'electric_motor', cylinder: null, manufacturer: 'Synthetic demo', model: 'Drive motor demo', serial_number: `SIM-${pumpId}-MTR`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 4610 : 4820, rated_current_a: null, rated_power_kw: null, voltage_v: null, power_factor: null, rating_source_status: 'not_supplied', is_simulated: true },
    { component_id: valve, assembly_id: fluidAssembly, component_type: 'valve_seat', cylinder: 2, manufacturer: 'Synthetic demo', model: 'Valve seat demo', serial_number: `SIM-${pumpId}-VS-C2`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 860 : 420, is_simulated: true },
    { component_id: manifold, assembly_id: fluidAssembly, component_type: 'discharge_manifold', cylinder: null, manufacturer: 'Synthetic demo', model: 'Discharge manifold demo', serial_number: `SIM-${pumpId}-MAN`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 4610 : 4820, is_simulated: true },
    { component_id: suctionManifold, assembly_id: fluidAssembly, component_type: 'suction_manifold', cylinder: null, manufacturer: 'Synthetic demo', model: 'Suction manifold demo', serial_number: `SIM-${pumpId}-SMAN`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 4610 : 4820, is_simulated: true },
    { component_id: flowMeter, assembly_id: fluidAssembly, component_type: 'flow_meter', cylinder: null, manufacturer: 'Synthetic demo', model: 'Flow meter demo', serial_number: `SIM-${pumpId}-FM`, installed_at: '2026-01-01T00:00:00Z', removed_at: null, meter_hours: pumpNumber === '01' ? 4610 : 4820, is_simulated: true },
  );
  for (const channel of channels) {
    const tagId = `tag-falcon-07-${short}-${channel.key.replaceAll('_', '-')}`;
    const sensorId = `sensor-falcon-07-${short}-${channel.key.replaceAll('_', '-')}`;
    const componentId = ({ power_end_bearing: bearing, power_end: bearing, electric_motor: motor, valve_seat: valve, discharge_manifold: manifold, suction_manifold: suctionManifold, flow_meter: flowMeter })[channel.component_type];
    const assemblyId = ['discharge_manifold', 'suction_manifold', 'discharge_line'].includes(channel.location) ? fluidAssembly : powerAssembly;
    catalog.sensors.push({ sensor_id: sensorId, source_id: channel.source_id, measured_quantity: channel.quantity, location: channel.location, axis: channel.axis, sampling_configuration: { nominal_hz: channel.sampling_hz, demo: true }, calibration: { calibration_id: channel.calibration_id, calibrated_at: '2026-01-01T00:00:00Z', due_at: '2027-01-01T00:00:00Z', status: 'illustrative', measurement_uncertainty: null, uncertainty_status: 'not_supplied' }, valid_from: '2026-01-01T00:00:00Z', valid_to: null, is_simulated: true });
    catalog.tags.push({ tag_id: tagId, sensor_id: sensorId, rig_id: 'rig-falcon-07-demo', well_id: 'well-falcon-07-demo-001', operation_id: 'operation-falcon-07-demo-001', pump_id: pumpId, assembly_id: assemblyId, component_id: componentId, source_id: channel.source_id, measured_quantity: channel.quantity, unit: channel.unit, is_simulated: true });
  }
}

catalog.maintenance_events.push({ maintenance_event_id: 'maintenance-falcon-07-mp02-valve-demo-001', source_id: 'sim-maintenance-falcon-07', component_id: 'component-falcon-07-mp-02-fluid-end-valve-seat-cylinder-02', effective_at: '2026-06-07T08:00:00Z', reason: 'Synthetic example only', failure_mode: 'illustrative_valve_seat_wear', action: 'Example replacement record', downtime_minutes: null, confirmed_by: 'demo-user', evidence: 'Simulated seed event; not an actual maintenance record', is_simulated: true });
catalog.inspections.push({ inspection_id: 'inspection-falcon-07-mp02-demo-001', source_id: 'sim-maintenance-falcon-07', component_id: 'component-falcon-07-mp-02-fluid-end-valve-seat-cylinder-02', effective_at: '2026-06-07T08:00:00Z', finding: 'Synthetic example only', evidence: 'No physical inspection occurred', confirmed_by: 'demo-user', is_simulated: true });

export const tagsById = new Map(catalog.tags.map((tag) => [tag.tag_id, tag]));
export const pumpsByShortId = new Map(catalog.pumps.map((pump) => [pump.pump_id.endsWith('mp-01') ? 'MP-01' : 'MP-02', pump]));
export const componentsById = new Map(catalog.components.map((component) => [component.component_id, component]));
export const sensorsById = new Map(catalog.sensors.map((sensor) => [sensor.sensor_id, sensor]));
