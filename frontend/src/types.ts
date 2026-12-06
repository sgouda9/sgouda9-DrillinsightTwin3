export type Measurement = { value: number; unit: string };

export type NormalizedSample = {
  telemetry_sample_id: string;
  raw_envelope_id: string;
  rig_id: string;
  well_id: string;
  operation_id: string;
  pump_id: string;
  assembly_id: string;
  component_id: string;
  sensor_id: string;
  tag_id: string;
  measured_quantity: string;
  event_time: string;
  arrival_time: string;
  value: number;
  unit: string;
  quality: string;
  source_id: string;
  gateway_source_id?: string;
  source_mode: 'simulated';
  is_simulated: true;
  transformation_version: string;
};

export type PumpView = {
  envelope_id: string;
  run_id: string;
  sequence: number;
  rig_id: string;
  well_id: string;
  operation_id: string;
  pump_id: string;
  event_time: string;
  received_at: string;
  source_id: string;
  source_mode: 'simulated';
  is_simulated: true;
  run_state: 'running' | 'stopped';
  operation_mode: string;
  circulation_mode: 'active' | 'off';
  operating_state: string;
  mud_context: Record<string, unknown>;
  readings: NormalizedSample[];
  measurements: Record<string, Measurement>;
};

export type EngineeringCheck = {
  validation_id: string;
  validation_version: string;
  status: string;
  inputs: {
    liner_inner_diameter_mm: number | null;
    stroke_length_mm: number | null;
    cylinder_count: number | null;
    pump_stroke_rate_spm: number | null;
    discharge_pressure_psi: number | null;
    suction_pressure_psi: number | null;
    measured_flow_l_min: number | null;
    motor_current_a: number | null;
  };
  calculations: {
    theoretical_displacement_l_per_stroke: number | null;
    theoretical_flow_l_min: number | null;
    assumed_volumetric_efficiency: number | null;
    expected_delivered_flow_l_min: number | null;
    measured_flow_deviation_pct_vs_expected: number | null;
    apparent_volumetric_efficiency_from_flow_sensor: number | null;
    differential_pressure_psi: number | null;
    hydraulic_power_measured_flow_kw: number | null;
    hydraulic_power_expected_flow_kw: number | null;
  };
  limit_comparisons: Record<string, { status: string; value: number | null; unit: string; configured_limit: number | null; source_document_id: string | null }>;
  assumptions: Array<{ name: string; value: unknown; status: string }>;
  measurement_uncertainty: Record<string, { value: number | null; unit: string; status: string; calibration_id: string | null }>;
  limit_source_status: string;
  is_simulated: true;
};

export type FeatureSet = {
  feature_set_id: string;
  raw_envelope_id: string;
  pump_id: string;
  feature_version: string;
  source_lineage?: { source_contributions: Array<{ source_id: string; category: string; fields: string[] }>; sample_source_ids: string[] };
  features: Record<string, number | string | null>;
  engineering_validation: EngineeringCheck;
  created_at: string;
  is_simulated: true;
};

export type Prediction = {
  prediction_id: string;
  raw_envelope_id: string;
  feature_set_id: string;
  pump_id: string;
  prediction_type: 'rule_indicator' | 'anomaly_score' | 'failure_forecast' | 'remaining_useful_life';
  target: string;
  score: number;
  score_type: string;
  failure_probability: number | null;
  horizon: string;
  model_version: string;
  is_simulated: true;
};

export type Alert = {
  alert_id: string;
  prediction_id: string;
  rig_id: string;
  well_id: string;
  operation_id: string;
  pump_id: string;
  component_id: string | null;
  status: 'open' | 'cleared';
  severity: 'review';
  title: string;
  evidence: { metric: string; observed_value: number; threshold_value: number; threshold_unit: string; statement: string };
  source_mode: 'simulated';
  is_simulated: true;
  created_at: string;
};

export type Review = {
  review_id: string;
  alert_id: string;
  reviewer_id: string;
  decision: string;
  note: string;
  reviewed_at: string;
  is_simulated: true;
};

export type RawEnvelope = {
  raw_record_id: string;
  arrival_time: string;
  raw_payload_text: string;
  payload: Record<string, unknown>;
};

export type PipelineRecord = {
  telemetry: PumpView;
  raw_record_id?: string;
  normalized: NormalizedSample[];
  feature_set: FeatureSet;
  prediction: Prediction;
  alert: Alert | null;
};

export type Catalog = {
  rigs: Array<Record<string, unknown>>;
  wells: Array<Record<string, unknown>>;
  operations: Array<Record<string, unknown>>;
  pumps: Array<{
    pump_id: string;
    rig_id: string;
    manufacturer: string;
    model: string;
    serial_number: string;
    meter_hours: number;
    pump_configuration: {
      configuration_type: string;
      cylinder_count: number;
      stroke_length_mm: number;
      liner_inner_diameter_mm: number;
      volumetric_efficiency_assumption: number;
      source_status: string;
    };
    oem_limits: Record<string, number | string | null>;
  }>;
  assemblies: Array<{ assembly_id: string; pump_id: string; assembly_type: string }>;
  components: Array<Record<string, unknown>>;
  sensors: Array<Record<string, unknown>>;
  tags: Array<{
    tag_id: string;
    sensor_id: string;
    pump_id: string;
    component_id: string;
    measured_quantity: string;
    unit: string;
  }>;
  data_sources: Array<{ source_id: string; category: string; display_name: string; role: string; status: string; is_simulated: true }>;
  maintenance_events: Array<Record<string, unknown>>;
  inspections: Array<Record<string, unknown>>;
  failure_events: Array<Record<string, unknown>>;
};

export type PipelineState = {
  service: string;
  gateway_read_only: true;
  source_mode: 'simulated';
  simulated_data_notice: string;
  schema_version: string;
  sample_count_total: number;
  catalog: Catalog;
  latest: PumpView[];
  latest_features: FeatureSet[];
  recent: PipelineRecord[];
  predictions: Prediction[];
  alerts: Alert[];
  reviews: Review[];
  outcomes: Array<Record<string, unknown>>;
  storage: string;
};

export type TelemetryEvent = {
  telemetry: PumpView;
  normalized: NormalizedSample[];
  feature_set: FeatureSet;
  prediction: Prediction;
  alert: Alert | { alert_id: string; pump_id: string; status: 'cleared'; is_simulated: true } | null;
};
