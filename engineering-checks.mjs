const PSI_TO_PA = 6894.757293168;
const LITRES_PER_MIN_TO_M3_PER_SEC = 0.001 / 60;

function finite(value) { return typeof value === 'number' && Number.isFinite(value); }

function compareToLimit(value, unit, limit, sourceDocumentId) {
  if (!finite(value)) return { status: 'no_measurement', value: null, unit, configured_limit: limit ?? null, source_document_id: sourceDocumentId ?? null };
  if (!finite(limit)) return { status: 'not_configured', value, unit, configured_limit: null, source_document_id: sourceDocumentId ?? null };
  return {
    status: value > limit ? 'above_configured_limit' : 'within_configured_limit',
    value, unit, configured_limit: limit, source_document_id: sourceDocumentId ?? null,
  };
}

export function calculateEngineeringValidation(pump, values, sensors = [], motor = null) {
  const config = pump?.pump_configuration ?? {};
  const limits = pump?.oem_limits ?? {};
  const pressureSensor = sensors.find((sensor) => sensor.measured_quantity === 'discharge_pressure');
  const suctionSensor = sensors.find((sensor) => sensor.measured_quantity === 'suction_pressure');
  const flowSensor = sensors.find((sensor) => sensor.measured_quantity === 'measured_flow');
  const speedSensor = sensors.find((sensor) => sensor.measured_quantity === 'pump_speed');
  const currentSensor = sensors.find((sensor) => sensor.measured_quantity === 'motor_current');
  const geometryPresent = config.configuration_type === 'triplex_single_acting'
    && config.cylinder_count === 3
    && finite(config.stroke_length_mm) && config.stroke_length_mm > 0
    && finite(config.liner_inner_diameter_mm) && config.liner_inner_diameter_mm > 0;
  const spm = values.pump_speed;
  const pressure = values.discharge_pressure;
  const suction = values.suction_pressure;
  const flow = values.measured_flow;
  const current = values.motor_current;
  const validEfficiency = finite(config.volumetric_efficiency_assumption)
    && config.volumetric_efficiency_assumption > 0 && config.volumetric_efficiency_assumption <= 1;

  let displacementPerStrokeL = null;
  let theoreticalFlowLMin = null;
  let expectedDeliveredFlowLMin = null;
  if (geometryPresent && finite(spm) && spm >= 0) {
    const sweptVolumeMm3 = config.cylinder_count
      * (Math.PI / 4)
      * config.liner_inner_diameter_mm ** 2
      * config.stroke_length_mm;
    displacementPerStrokeL = sweptVolumeMm3 / 1_000_000;
    theoreticalFlowLMin = displacementPerStrokeL * spm;
    if (validEfficiency) expectedDeliveredFlowLMin = theoreticalFlowLMin * config.volumetric_efficiency_assumption;
  }

  const deltaPressurePsi = finite(pressure) && finite(suction) ? pressure - suction : null;
  const measuredHydraulicPowerKw = finite(deltaPressurePsi) && deltaPressurePsi >= 0 && finite(flow) && flow >= 0
    ? deltaPressurePsi * PSI_TO_PA * flow * LITRES_PER_MIN_TO_M3_PER_SEC / 1000
    : null;
  const modelFlowHydraulicPowerKw = finite(deltaPressurePsi) && deltaPressurePsi >= 0 && finite(expectedDeliveredFlowLMin)
    ? deltaPressurePsi * PSI_TO_PA * expectedDeliveredFlowLMin * LITRES_PER_MIN_TO_M3_PER_SEC / 1000
    : null;
  const flowDeviationPct = finite(flow) && finite(expectedDeliveredFlowLMin) && expectedDeliveredFlowLMin > 0
    ? ((flow - expectedDeliveredFlowLMin) / expectedDeliveredFlowLMin) * 100
    : null;
  const apparentVolumetricEfficiency = finite(flow) && finite(theoreticalFlowLMin) && theoreticalFlowLMin > 0
    ? flow / theoreticalFlowLMin
    : null;

  const sensorUncertainty = (sensor, unit) => ({
    value: sensor?.calibration?.measurement_uncertainty ?? null,
    unit,
    status: sensor?.calibration?.uncertainty_status ?? 'sensor_or_calibration_metadata_missing',
    calibration_id: sensor?.calibration?.calibration_id ?? null,
  });
  const sourceDoc = limits.source_document_id;
  const motorCurrentLimit = finite(limits.maximum_motor_current_a) ? limits.maximum_motor_current_a : motor?.rated_current_a;
  return {
    validation_id: 'engineering-' + values.raw_envelope_id,
    validation_version: 'mud-pump-triplex-check-v1',
    status: geometryPresent && validEfficiency ? 'calculated_with_illustrative_assumptions' : 'insufficient_configuration',
    applicability: { pump_type: config.configuration_type ?? 'not_configured', pump_action: 'single_acting', cylinder_count: config.cylinder_count ?? null },
    inputs: {
      liner_inner_diameter_mm: config.liner_inner_diameter_mm ?? null,
      stroke_length_mm: config.stroke_length_mm ?? null,
      cylinder_count: config.cylinder_count ?? null,
      pump_stroke_rate_spm: finite(spm) ? spm : null,
      discharge_pressure_psi: finite(pressure) ? pressure : null,
      suction_pressure_psi: finite(suction) ? suction : null,
      measured_flow_l_min: finite(flow) ? flow : null,
      motor_current_a: finite(current) ? current : null,
    },
    calculations: {
      theoretical_displacement_l_per_stroke: displacementPerStrokeL,
      theoretical_flow_l_min: theoreticalFlowLMin,
      assumed_volumetric_efficiency: validEfficiency ? config.volumetric_efficiency_assumption : null,
      expected_delivered_flow_l_min: expectedDeliveredFlowLMin,
      measured_flow_deviation_pct_vs_expected: flowDeviationPct,
      apparent_volumetric_efficiency_from_flow_sensor: apparentVolumetricEfficiency,
      differential_pressure_psi: deltaPressurePsi,
      hydraulic_power_measured_flow_kw: measuredHydraulicPowerKw,
      hydraulic_power_expected_flow_kw: modelFlowHydraulicPowerKw,
    },
    limit_comparisons: {
      differential_pressure: compareToLimit(deltaPressurePsi, 'psi', limits.maximum_differential_pressure_psi, sourceDoc),
      measured_flow: compareToLimit(flow, 'L/min', limits.maximum_flow_l_min, sourceDoc),
      hydraulic_power: compareToLimit(measuredHydraulicPowerKw, 'kW', limits.maximum_hydraulic_power_kw, sourceDoc),
      motor_current: compareToLimit(current, 'A', motorCurrentLimit, limits.motor_source_document_id ?? motor?.rating_document_id ?? sourceDoc),
    },
    assumptions: [
      { name: 'pump configuration', value: config.configuration_type ?? 'not configured', status: config.source_status ?? 'missing' },
      { name: 'volumetric efficiency', value: validEfficiency ? config.volumetric_efficiency_assumption : null, status: validEfficiency ? 'illustrative, unverified assumption' : 'missing' },
      { name: 'pump action', value: 'single-acting triplex', status: 'equation is not valid for duplex or other configurations' },
      { name: 'motor limit source', value: motor?.rating_document_id ?? null, status: motor?.rating_source_status ?? 'nameplate data not supplied' },
      { name: 'mud properties', value: values.mud_context ?? null, status: values.mud_context?.is_simulated ? 'simulated context; no rheology correction in this geometric displacement equation' : 'provided context' },
      { name: 'sensor uncertainty', value: 'not quantified unless calibration metadata supplies uncertainty', status: 'requires calibration records' },
    ],
    measurement_uncertainty: {
      discharge_pressure: sensorUncertainty(pressureSensor, 'psi'),
      suction_pressure: sensorUncertainty(suctionSensor, 'psi'),
      flow: sensorUncertainty(flowSensor, 'L/min'),
      stroke_rate: sensorUncertainty(speedSensor, 'spm'),
      motor_current: sensorUncertainty(currentSensor, 'A'),
    },
    limit_source_status: limits.status ?? 'not_supplied',
    equations: {
      theoretical_flow: 'Q_th[L/min] = Nc × (π/4) × D[mm]^2 × L[mm] × SPM ÷ 1,000,000',
      expected_delivered_flow: 'Q_expected[L/min] = Q_th × volumetric_efficiency',
      measured_hydraulic_power: 'P_h[kW] = (P_discharge − P_suction)[psi] × Q_measured[L/min] × 0.0001149126',
      power_basis: 'P_h = Δp × Q in SI base units; pressure is differential pressure across the pump.',
    },
    source_references: [
      'https://www.drillbotics.com/wp-content/uploads/simple-file-list/Design-Reports/Design-Reports-2022-Group-A/2022-UoC-A-Phase-I-Design-Report.pdf#page=25',
      'https://glossary.slb.com/terms/h/hydraulic_horsepower',
      'https://wiki.aapg.org/Wellsite_math',
    ],
    is_simulated: true,
  };
}
