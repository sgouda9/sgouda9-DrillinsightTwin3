import { useCallback, useEffect, useState } from 'react';
import { getPipelineState, getRawEnvelopes, streamPipeline, submitAlertReview } from './api';
import type { Alert, EngineeringCheck, FeatureSet, PipelineRecord, PipelineState, PumpView, RawEnvelope, TelemetryEvent } from './types';
import PredictiveDemo from './PredictiveDemo';
import './styles.css';

const pipelineStages = [
  ['01', 'Multi-source feeds', 'EDR · PLC · sensors'],
  ['02', 'Read-only gateway', 'collect · validate'],
  ['03', 'Immutable raw', 'preserve ingress'],
  ['04', 'Context join', 'asset · mode · time'],
  ['05', 'Features & checks', 'versioned · auditable'],
  ['06', 'Short-term ML', 'demo Random Forest'],
  ['07', 'Component life', 'long-horizon demo'],
  ['08', 'Human review', 'decision · outcome'],
];

function esc(value: unknown) { return String(value ?? '—'); }
function pumpName(id: string) { return id.endsWith('mp-01') ? 'Mud Pump 1' : 'Mud Pump 2'; }
function fmt(value: number | null | undefined, digits = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';
}
function shortTime(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString();
}
function measurement(pump: PumpView | undefined, quantity: string) {
  return pump?.measurements?.[quantity]?.value;
}

export default function App() {
  const [state, setState] = useState<PipelineState | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [loadError, setLoadError] = useState('');
  const [busyAlert, setBusyAlert] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [rawRecords, setRawRecords] = useState<RawEnvelope[]>([]);
  const [showRawData, setShowRawData] = useState(false);
  const [rawLoading, setRawLoading] = useState(false);
  const [rawError, setRawError] = useState('');

  useEffect(() => {
    let mounted = true;
    getPipelineState()
      .then((initial) => {
        if (!mounted) return;
        setState(initial);
        setConnection('online');
      })
      .catch((error: unknown) => {
        if (!mounted) return;
        setLoadError(error instanceof Error ? error.message : 'API request failed');
        setConnection('offline');
      });
    const close = streamPipeline(handleTelemetry, (connected) => {
      if (mounted) setConnection(connected ? 'online' : 'offline');
    });
    return () => {
      mounted = false;
      close();
    };
  }, []);

  const handleTelemetry = useCallback((event: TelemetryEvent) => {
    if (event.telemetry?.is_simulated !== true) return;
    setState((previous) => {
      if (!previous) return previous;
      const latest = new Map(previous.latest.map((pump) => [pump.pump_id, pump]));
      latest.set(event.telemetry.pump_id, event.telemetry);
      const features = new Map(previous.latest_features.map((feature) => [feature.pump_id, feature]));
      features.set(event.telemetry.pump_id, event.feature_set);
      let alerts = [...previous.alerts];
      if (event.alert?.status === 'open') alerts = [event.alert as Alert, ...alerts.filter((item) => item.alert_id !== event.alert?.alert_id)];
      if (event.alert?.status === 'cleared') alerts = alerts.filter((item) => item.alert_id !== event.alert?.alert_id);
      return {
        ...previous,
        sample_count_total: previous.sample_count_total + event.normalized.length,
        latest: [...latest.values()],
        latest_features: [...features.values()],
        recent: [event as PipelineRecord, ...previous.recent].slice(0, 40),
        predictions: [event.prediction, ...previous.predictions].slice(0, 100),
        alerts: alerts.slice(0, 100),
      };
    });
  }, []);

  const reviewAlert = async (alertId: string, decision: string) => {
    setBusyAlert(alertId);
    setReviewError('');
    try {
      const result = await submitAlertReview(alertId, decision);
      setState((previous) => previous ? {
        ...previous,
        reviews: [result.review, ...previous.reviews],
      } : previous);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not save review');
    } finally {
      setBusyAlert(null);
    }
  };

  const loadRawData = async () => {
    setShowRawData(true);
    setRawLoading(true);
    setRawError('');
    try {
      const result = await getRawEnvelopes(20);
      setRawRecords(result.records);
    } catch (error) {
      setRawError(error instanceof Error ? error.message : 'Could not load raw envelopes');
    } finally {
      setRawLoading(false);
    }
  };

  const openRawData = async () => {
    await loadRawData();
    window.setTimeout(() => document.getElementById('raw-data')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const reviewsByAlert = new Map((state?.reviews || []).map((review) => [review.alert_id, review]));
  const latestPump = state?.latest.reduce<PumpView | undefined>((latest, item) => (
    !latest || Date.parse(item.event_time) > Date.parse(latest.event_time) ? item : latest
  ), undefined);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/index.html" aria-label="DrillSightTwin prototype home"><span className="brand-mark">D</span><span>DrillSightTwin</span></a>
        <span className="pill read-only">READ-ONLY GATEWAY</span>
        <span className="pill simulated"><i />SIMULATED DATA</span>
        <nav className="command-nav" aria-label="Dashboard sections"><a href="#rig-overview">Rig</a><a href="#pipeline">Pipeline</a><a href="#sources">Feeds</a><a href="#telemetry">Telemetry</a><a href="#predictive-demo">AI &amp; Models</a><a href="#model">Data model</a><button type="button" onClick={() => void openRawData()}>Raw data</button></nav>
        <span className="top-note">No rig connection · No control path</span>
      </header>

      <main className="page-shell" id="overview">
        <section className="hero">
          <div><p className="eyebrow">MUD-PUMP MVP · END-TO-END PIPELINE</p><h1>Telemetry and equipment health</h1><p className="subtitle">Stable asset identity, sensor lineage, engineering consistency, and human review.</p></div>
          <div className="hero-side">
            <div className={'connection ' + connection}><i />{connection === 'online' ? 'API connected · simulated stream' : connection === 'offline' ? 'API unavailable · reconnecting' : 'Connecting to local API'}</div>
            <figure className="pump-reference"><img src="/assets/simulated-mud-pump-reference.png" alt="Triplex mud pump"/></figure>
          </div>
        </section>

        <section className="notice" role="status"><strong>Demonstration mode.</strong> All readings and asset records are synthetic. The 8 mm/s rule is illustrative only. The AI &amp; Models panel runs a synthetic Random Forest and mock component-life / GenAI explanation demo; these are not field-validated failure probabilities or remaining useful life.</section>
        {loadError && <div className="error-banner" role="alert">{loadError}. Run the API server to load pump data.</div>}

        <RigSystemsOverview pumps={state?.latest || []} />

        <section className="pipeline" id="pipeline" aria-label="Telemetry pipeline stages">
          {pipelineStages.map(([number, title, detail], index) => <div className="pipeline-stage" key={number}><b>{number}</b><strong>{title}</strong><small>{detail}</small>{index < pipelineStages.length - 1 && <span className="stage-arrow" aria-hidden="true">→</span>}</div>)}
        </section>

        <section className="metric-grid" aria-label="Pipeline status">
          <Metric label="Gateway mode" value="Read only" detail="Telemetry ingress only" />
          <Metric label="Source" value="Simulated" detail={state?.latest[0]?.source_id || 'local demo gateway'} />
          <Metric label="Samples accepted" value={String(state?.sample_count_total ?? 0)} detail="Persisted in the local database" />
          <Metric label="Latest event" value={shortTime(latestPump?.event_time)} detail={latestPump ? pumpName(latestPump.pump_id) : 'Waiting for samples'} />
        </section>

        {state?.catalog && <SourceInputs state={state} />}
        {showRawData && <RawDataPanel records={rawRecords} loading={rawLoading} error={rawError} onRefresh={loadRawData} />}

        <section className="primary-grid">
          <PumpTelemetry pumps={state?.latest || []} />
          <DataLineage records={state?.recent || []} />
        </section>

        <section className="insight-grid">
          <TelemetryTrend records={state?.recent || []} />
          {state?.catalog && <DataModelPanel state={state} />}
        </section>

        <EngineeringPanel features={state?.latest_features || []} />

        <PredictiveDemo pumps={state?.latest || []} />

        <section className="panel review-panel">
          <div className="panel-head">
            <div><p className="eyebrow">HUMAN-IN-THE-LOOP</p><h2>Review queue</h2><p>Rule-based hints are not anomaly scores or failure predictions. Reviews and outcomes are stored separately.</p></div>
            <span className="demo-rule">Demo rule only · vibration ≥ 8 mm/s</span>
          </div>
          <ReviewQueue alerts={state?.alerts || []} reviewsByAlert={reviewsByAlert} busyAlert={busyAlert} onReview={reviewAlert} />
          {reviewError && <p className="review-error" role="alert">Review could not be saved: {reviewError}</p>}
        </section>

        {state?.catalog && <AssetRegistry catalog={state.catalog} />}

        <footer><span>Readings, calculations, decisions, and records are simulated. No command path is present.</span><a href="/index.html">Open original prototype</a></footer>
      </main>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="metric-card"><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function RawDataPanel({ records, loading, error, onRefresh }: { records: RawEnvelope[]; loading: boolean; error: string; onRefresh: () => void }) {
  return <section className="panel raw-data-panel" id="raw-data" aria-label="Raw telemetry envelopes">
    <div className="panel-head"><div><p className="eyebrow">RAW INGESTION · IMMUTABLE</p><h2>Original telemetry envelopes</h2><p>Unmodified request payloads as accepted by the API, including source IDs, timestamps, tags, values, and quality.</p></div><div className="raw-panel-actions"><span className="panel-chip">{records.length} loaded</span><button className="button secondary" type="button" onClick={onRefresh} disabled={loading}>{loading ? 'Loading…' : 'Refresh raw data'}</button></div></div>
    {error && <p className="review-error" role="alert">Raw data unavailable: {error}</p>}
    {loading && records.length === 0 ? <p className="empty raw-empty">Loading recent raw envelopes from SQLite…</p> : <div className="table-scroll"><table><thead><tr><th>Arrival</th><th>Event time</th><th>Pump</th><th>Gateway</th><th>Source feeds</th><th>Readings</th><th>Original payload</th></tr></thead><tbody>
      {records.map((record) => {
        const payload = record.payload;
        const contributions = Array.isArray(payload.source_contributions) ? payload.source_contributions as Array<{ source_id?: string; category?: string }> : [];
        const readings = Array.isArray(payload.readings) ? payload.readings as unknown[] : [];
        return <tr key={record.raw_record_id}><td>{shortTime(record.arrival_time)}</td><td>{shortTime(String(payload.event_time || ''))}</td><td><code>{String(payload.pump_id || '—')}</code></td><td><code>{String(payload.source_id || '—')}</code></td><td>{contributions.map((source) => source.category || source.source_id).join(' · ') || '—'}</td><td>{readings.length}</td><td><details className="raw-json"><summary>View JSON</summary><pre>{record.raw_payload_text}</pre></details></td></tr>;
      })}
      {records.length === 0 && <tr><td colSpan={7} className="empty">No raw envelopes have been ingested yet.</td></tr>}
    </tbody></table></div>}
  </section>;
}

function SourceInputs({ state }: { state: PipelineState }) {
  const currentSamples = state.latest.flatMap((pump) => pump.readings);
  const cards = state.catalog.data_sources.map((source) => {
    const liveCount = currentSamples.filter((sample) => sample.source_id === source.source_id).length;
    const eventCount = source.category === 'Maintenance records'
      ? state.catalog.maintenance_events.length + state.catalog.inspections.length
      : source.category === 'Human feedback' ? state.reviews.length + state.outcomes.length : liveCount;
    const detail = ['EDR', 'PLC', 'Vibration sensor'].includes(source.category)
      ? `${liveCount} current tagged readings · simulated live feed`
      : source.category === 'Maintenance records'
        ? `${eventCount} seeded maintenance / inspection records`
        : `${state.reviews.length} reviews · ${state.outcomes.length} outcomes`;
    return { ...source, detail, eventCount };
  });
  return <section className="panel source-panel" id="sources" aria-label="Combined simulated source inputs">
    <div className="panel-head"><div><p className="eyebrow">COMBINED DEMO INPUTS</p><h2>Source feeds and event records</h2><p>EDR, PLC, vibration, maintenance, and human feedback are joined by stable rig, pump, component, and time context.</p></div><span className="panel-chip">5 simulated sources</span></div>
    <div className="source-grid">{cards.map((source) => <article className="source-card" key={source.source_id}>
      <div><b>{source.category}</b><span className="sim-tag">SIMULATED</span></div>
      <strong>{source.display_name}</strong><small>{source.role}</small><small className="source-detail">{source.detail}</small>
      <code>{source.source_id}</code>
    </article>)}</div>
  </section>;
}

function PumpTelemetry({ pumps }: { pumps: PumpView[] }) {
  return (
    <section className="panel telemetry-panel" id="telemetry">
      <div className="panel-head"><div><p className="eyebrow">LIVE SIGNALS</p><h2>Mud-pump telemetry</h2><p>Each sample retains its event time, unit, quality, and stable tag link.</p></div><span className="panel-chip">2 pump modules</span></div>
      <div className="table-scroll"><table><thead><tr><th>Pump / stable ID</th><th>Vibration RMS</th><th>Discharge / suction</th><th>Measured flow</th><th>Speed</th><th>Motor current</th><th>Run state</th></tr></thead>
        <tbody>{pumps.length ? pumps.map((pump) => {
          const vibration = measurement(pump, 'vibration_rms');
          const level = typeof vibration === 'number' && vibration >= 8 ? 'watch' : 'normal';
          return <tr key={pump.pump_id}>
            <td><b className="pump-name">{pumpName(pump.pump_id)}</b><code className="stable-id">{pump.pump_id}</code></td>
            <td><span className={'reading ' + level}>{fmt(vibration, 2)} mm/s</span><small className="cell-note">review at ≥ 8 mm/s (demo)</small></td>
            <td>{fmt(measurement(pump, 'discharge_pressure'))} / {fmt(measurement(pump, 'suction_pressure'))} <small>psi</small></td>
            <td>{fmt(measurement(pump, 'measured_flow'))} <small>L/min</small></td>
            <td>{fmt(measurement(pump, 'pump_speed'))} <small>spm</small></td>
            <td>{fmt(measurement(pump, 'motor_current'))} <small>A</small></td>
            <td><b>{pump.run_state}</b><small className="cell-note">circulation {pump.circulation_mode}</small></td>
          </tr>;
        }) : <tr><td colSpan={7} className="empty">Waiting for synthetic readings. Start the gateway process to stream data.</td></tr>}</tbody>
      </table></div>
    </section>
  );
}

function RigSystemsOverview({ pumps }: { pumps: PumpView[] }) {
  const pumpOne = pumps.find((pump) => pump.pump_id.endsWith('mp-01'));
  const pumpTwo = pumps.find((pump) => pump.pump_id.endsWith('mp-02'));
  const pumpStatus = (pump?: PumpView) => pump ? (pump.run_state === 'running' ? 'ONLINE · SIMULATED' : 'IDLE · SIMULATED') : 'WAITING FOR FEED';
  return <section className="panel rig-overview" id="rig-overview" aria-label="Simulated rig system overview">
    <div className="panel-head"><div><p className="eyebrow">FALCON-07 · SYSTEM OVERVIEW</p><h2>Rig and mud circulation view</h2><p>Illustrative isometric system map. Animated line shows simulated mud flow from the pumps up the standpipe to the top drive; this is not a live rig schematic.</p></div><span className="panel-chip advisory">SIMULATED RIG MODEL</span></div>
    <div className="rig-overview-grid">
      <svg className="rig-schematic" viewBox="0 0 760 360" role="img" aria-label="Isometric drilling rig layout with unnumbered equipment and simulated mud flow from the mud pumps to the top drive">
        <defs>
          <linearGradient id="rigSky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#c9eff0"/><stop offset=".65" stopColor="#e7f3ef"/><stop offset="1" stopColor="#f3eee5"/></linearGradient>
          <linearGradient id="rigDeck" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#c4d1cd"/><stop offset="1" stopColor="#71858a"/></linearGradient>
          <linearGradient id="rigSteel" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#edf2ed"/><stop offset="1" stopColor="#687d83"/></linearGradient>
          <linearGradient id="rigGreen" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#24a67b"/><stop offset="1" stopColor="#0c725e"/></linearGradient>
          <marker id="flowArrow" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0 10 5 0 10Z" fill="#14a99d"/></marker>
        </defs>
        <rect x="0" y="0" width="760" height="360" rx="10" fill="url(#rigSky)"/>
        {/* deck, pipe rack, and under-deck structure */}
        <path d="m35 252 425-145 275 98-421 151Z" fill="#91a5a5" stroke="#647b80" strokeWidth="3"/>
        <path d="m56 251 402-128 242 84-402 135Z" fill="url(#rigDeck)" stroke="#e0e8e2" strokeWidth="2"/>
        <path d="m69 253 389-119m-337 140 390-123m-336 143 386-122M176 214l75 101m63-137 73 99m69-133 71 95m-329-80 284 93m-211-115 287 95" stroke="#dce4dc" strokeOpacity=".35" strokeWidth="1.2"/>
        <g stroke="#586f75" strokeWidth="6" fill="none"><path d="m261 192-11 96m172-151 3 105m-105-82-8 110m196-137 5 92m-260 75 230-75"/></g>
        <g stroke="#d3dfdc" strokeWidth="2" fill="none"><path d="m245 286 175-53m-160 62 185-55m-27-103 88 66m-191-1 88 66"/></g>
        {/* mud storage tanks and shaker house */}
        <g stroke="#577d74" strokeWidth="2"><path d="m76 214 72-23 43 14-73 25Z" fill="url(#rigGreen)"/><path d="m76 214 0 30 42 14v-28Z" fill="#14856c"/><path d="m118 230 73-25v29l-73 24Z" fill="#0c715f"/><path d="m184 190 57-19 37 12-59 20Z" fill="#21a07a"/><path d="m184 190 0 24 35 12v-23Z" fill="#17755f"/><path d="m219 203 59-20v23l-59 20Z" fill="#0f685b"/></g>
        <path d="m72 247 127-41 13 5-129 43Z" fill="#60757a" stroke="#d2ded9" strokeWidth="2"/>
        {/* derrick mast with cross bracing */}
        <g fill="none" stroke="url(#rigSteel)" strokeWidth="3.2" strokeLinejoin="round"><path d="m277 204 30-176 41-3 40 180M307 28h42m-60 137h83m-76-37h68m-68-39h58m-60-34h50m-56 102 90-67m-82 35 70-52m-61 85 69-89m-3 89-73-69m61 44-52-49m44 77-70-50"/><path d="m284 195 81 0M275 207l94-2" stroke="#5b7178" strokeWidth="5"/></g>
        <path d="m304 28 3-19 28-2 15 18Z" fill="#d6963d" stroke="#fff0c6" strokeWidth="2"/>
        {/* top drive and travelling equipment */}
        <path d="m320 76 25 0 4 46-27 0Z" fill="#22a99c" stroke="#f4faf2" strokeWidth="2"/><path d="m316 73 31 0 0 8-31 0Z" fill="#d19a46"/><path d="m329 122 12 0 0 52-12 0Z" fill="#798d8f" stroke="#e9eeea" strokeWidth="2"/>
        <path d="m276 190 45-12 88 15-48 16Z" fill="#d8dfd7" stroke="#667e83" strokeWidth="3"/><path d="m292 205-5 25m99-18 5 30m-99-12 93-10" fill="none" stroke="#536c73" strokeWidth="4"/>
        {/* two mud pump skids with power ends and triplex fluid ends */}
        <g stroke="#536e76" strokeWidth="2">
          <path d="m82 278 77-28 65 22-78 31Z" fill="#53676d"/><path d="m91 272 43-15 28 10-44 16Z" fill="#1d9d91"/><path d="m138 256 30-10 25 8-31 11Z" fill="#e39d40"/><path d="m173 262 35-12 24 8-36 13Z" fill="#2b8190"/>
          <path d="m87 291 74-2m-53-29-2 29m68-44 1 39" fill="none" stroke="#d4dfdd"/>
          <path d="m177 316 77-28 65 22-79 32Z" fill="#53676d"/><path d="m187 310 43-15 28 10-44 16Z" fill="#1d9d91"/><path d="m234 294 30-10 25 8-31 11Z" fill="#e39d40"/><path d="m269 300 35-12 24 8-36 13Z" fill="#2b8190"/>
          <path d="m183 329 74-2m-53-29-2 29m68-44 1 39" fill="none" stroke="#d4dfdd"/>
          <g fill="#c4d1cf" stroke="#627980"><circle cx="150" cy="267" r="5"/><circle cx="160" cy="264" r="5"/><circle cx="170" cy="261" r="5"/><circle cx="246" cy="305" r="5"/><circle cx="256" cy="302" r="5"/><circle cx="266" cy="299" r="5"/></g>
        </g>
        {/* generator packages and power house on the far side */}
        <g stroke="#477a76" strokeWidth="2"><path d="m478 174 73-25 54 18-75 27Z" fill="#43b5a5"/><path d="m478 174 1 35 53 17v-32Z" fill="#218579"/><path d="m532 192 74-25v33l-74 26Z" fill="#18796e"/><path d="m570 151 73-24 55 18-75 27Z" fill="#43b5a5"/><path d="m570 151 1 34 53 18v-31Z" fill="#218579"/><path d="m624 172 74-27v34l-74 24Z" fill="#18796e"/><path d="m456 215 72-24 34 11-73 26Z" fill="#93a4a2"/><path d="m456 215 0 26 33 11v-24Z" fill="#6d8585"/><path d="m490 228 73-26v24l-73 26Z" fill="#5c7477"/></g>
        <g stroke="#657c81" strokeWidth="4"><path d="m491 236-2 19m75-43 2 22m67-48 2 24m56-18 2 19"/></g>
        {/* Simulated mud travels from pump discharges up the standpipe to the top drive. */}
        <path d="m190 271 51-18 37-11 30-20 14-36 9-35 10-28 0-42" className="mud-flow-line" markerEnd="url(#flowArrow)"/>
        <path d="m280 306 38-18 18-28 6-39 5-37 0-42" className="mud-flow-line flow-secondary" markerEnd="url(#flowArrow)"/>
        <text x="391" y="347" textAnchor="middle" fill="#42636a" fontSize="10" fontWeight="700" letterSpacing="1">SIMULATED MUD FLOW · PUMPS → TOP DRIVE</text>
      </svg>
      <div className="rig-equipment-list">
        <article><span className={'equipment-dot ' + (pumpOne ? 'online' : 'planned')}/><div><b>Mud Pump 1</b><small>{pumpStatus(pumpOne)}</small></div><strong>{fmt(measurement(pumpOne, 'pump_speed'))}<em> spm</em></strong></article>
        <article><span className={'equipment-dot ' + (pumpTwo ? 'online' : 'planned')}/><div><b>Mud Pump 2</b><small>{pumpStatus(pumpTwo)}</small></div><strong>{fmt(measurement(pumpTwo, 'pump_speed'))}<em> spm</em></strong></article>
        <article className="future-equipment"><span className="equipment-dot planned"/><div><b>Top drive</b><small>Planned analytics scope</small></div><strong>—</strong></article>
        <article className="future-equipment"><span className="equipment-dot planned"/><div><b>Power generators</b><small>Planned analytics scope</small></div><strong>—</strong></article>
      </div>
    </div>
  </section>;
}

function DataLineage({ records }: { records: PipelineRecord[] }) {
  return (
    <section className="panel lineage-panel">
      <div className="panel-head"><div><p className="eyebrow">REPRODUCIBLE RECORDS</p><h2>Data lineage</h2><p>Immutable raw input through versioned feature and rule records.</p></div><span className="panel-chip">Traceable</span></div>
      <ol className="lineage-list">{records.slice(0, 8).map((record) => <li key={record.telemetry.envelope_id}>
        <div className="lineage-title"><b>{pumpName(record.telemetry.pump_id)}</b><span className="sim-tag">SIMULATED</span></div>
        <LineageRow label="RAW" value={record.raw_record_id || record.telemetry.envelope_id} />
        <LineageRow label="SOURCES" value={record.feature_set.source_lineage?.sample_source_ids.join(', ') || record.telemetry.source_id} />
        <LineageRow label="FEATURE SET" value={record.feature_set.feature_set_id} />
        <LineageRow label="RULE RECORD" value={record.prediction.prediction_id} />
        <small>{record.normalized.length} tagged samples · event {shortTime(record.telemetry.event_time)} · arrival {shortTime(record.telemetry.received_at)}</small>
      </li>)}{records.length === 0 && <li className="empty">No records yet.</li>}</ol>
    </section>
  );
}

function LineageRow({ label, value }: { label: string; value: string }) {
  return <div className="lineage-row"><span>{label}</span><code>{value}</code></div>;
}

function TelemetryTrend({ records }: { records: PipelineRecord[] }) {
  const colors = ['#39c7ba', '#f0b35a'];
  const tracks = ['MP-01', 'MP-02'].map((pump, index) => {
    const rows = records.filter((record) => record.telemetry.pump_id.endsWith(pump.toLowerCase().replace('-', '-')))
      .slice(0, 24).reverse();
    const values = rows.map((record) => record.feature_set.features.vibration_rms_mm_s).filter((value): value is number => typeof value === 'number');
    const points = values.map((value, pointIndex) => {
      const x = values.length < 2 ? 50 : 50 + pointIndex * 470 / (values.length - 1);
      const y = 142 - Math.max(0, Math.min(12, value)) * 10;
      return `${x},${y}`;
    }).join(' ');
    return { pump, color: colors[index], values, points };
  });
  return <section className="panel trend-panel">
    <div className="panel-head"><div><p className="eyebrow">TIME-SERIES VIEW</p><h2>Vibration RMS · recent samples</h2><p>Live values from the simulated vibration feeds. Dashed line is a demo review threshold.</p></div><span className="panel-chip">mm/s</span></div>
    <div className="trend-chart">
      <div className="trend-axis"><span>12</span><span>8</span><span>4</span><span>0</span></div>
      <svg viewBox="0 0 540 170" role="img" aria-label="Recent vibration readings for the two simulated mud pumps">
        {[22, 62, 102, 142].map((y) => <line key={y} x1="42" y1={y} x2="520" y2={y} className="chart-gridline" />)}
        <line x1="42" y1="62" x2="520" y2="62" className="chart-threshold" />
        {tracks.map((track) => track.points && <polyline key={track.pump} points={track.points} fill="none" stroke={track.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />)}
      </svg>
    </div>
    <div className="trend-legend">{tracks.map((track) => <span key={track.pump}><i style={{ background: track.color }} />Mud Pump {track.pump.endsWith('01') ? '1' : '2'} · latest {fmt(track.values.at(-1), 2)} mm/s</span>)}<span className="threshold-label">Demo threshold · 8 mm/s</span></div>
  </section>;
}

function DataModelPanel({ state }: { state: PipelineState }) {
  const catalog = state.catalog;
  return <section className="panel model-panel" id="model">
    <div className="panel-head"><div><p className="eyebrow">ENTERPRISE DATA MODEL</p><h2>Assets, events, and model lineage</h2><p>Stable equipment identities are joined to source-tagged measurements and human-reviewed events.</p></div><span className="panel-chip">Schema {state.schema_version}</span></div>
    <div className="model-flow">
      <div><b>Equipment</b><span>Rig → Well → Operation</span><span>Rig → Pump → Assembly → Component</span></div>
      <i>↓</i>
      <div><b>Telemetry</b><span>Component → Sensor → Tag</span><span>Tag → Raw envelope → Normalized sample</span></div>
      <i>↓</i>
      <div><b>Analytics & feedback</b><span>Window → Feature set → Rule record</span><span>Alert → Review → Outcome</span></div>
    </div>
    <div className="model-counts">
      <span><b>{catalog.pumps.length}</b> pumps</span><span><b>{catalog.tags.length}</b> tags</span>
      <span><b>{catalog.maintenance_events.length + catalog.inspections.length}</b> maintenance / inspection rows</span>
      <span><b>{state.reviews.length + state.outcomes.length}</b> review / outcome rows</span>
    </div>
    <div className="model-version"><span>Feature pipeline <code>{state.latest_features[0]?.feature_version || 'demo-feature-set-v2'}</code></span><span>Current output <code>illustrative-threshold-rule-v1</code> · rule indicator only</span></div>
  </section>;
}

function EngineeringPanel({ features }: { features: FeatureSet[] }) {
  return (
    <section className="panel engineering-panel">
      <div className="panel-head"><div><p className="eyebrow">MODE-SPECIFIC CALCULATIONS</p><h2>Engineering consistency checks</h2><p>Triplex displacement and hydraulic power checked against simulated sensor values.</p></div><span className="panel-chip advisory">ADVISORY · SIMULATED</span></div>
      <div className="equation-strip"><span>Q<sub>th</sub> = 3 × (π/4) × D² × L × SPM</span><span>Q<sub>expected</sub> = Q<sub>th</sub> × η<sub>v</sub></span><span>P<sub>hyd</sub> = Δp × Q<sub>measured</sub></span></div>
      <div className="engineering-grid">{features.length ? features.map((feature) => <EngineeringCard key={feature.feature_set_id} pumpId={feature.pump_id} check={feature.engineering_validation} />) : <p className="empty">Waiting for telemetry and pump configuration.</p>}</div>
      <p className="engineering-footnote">Demo geometry and efficiency are illustrative assumptions. OEM limits, motor nameplate ratings, and sensor uncertainty were not provided; limit comparisons stay unavailable until sourced.</p>
    </section>
  );
}

function EngineeringCard({ pumpId, check }: { pumpId: string; check: EngineeringCheck }) {
  const c = check.calculations;
  const i = check.inputs;
  return (
    <article className="engineering-card">
      <div className="engineering-title"><div><b>{pumpName(pumpId)}</b><code className="stable-id">{pumpId}</code></div><span className="sim-tag">ASSUMPTION-BASED</span></div>
      <p className="config-line">{esc(i.cylinder_count)} cylinders · liner ID {esc(i.liner_inner_diameter_mm)} mm · stroke {esc(i.stroke_length_mm)} mm · ηv {fmt(c.assumed_volumetric_efficiency, 2)} (demo)</p>
      <div className="calculation-grid">
        <Calc label="Theoretical flow" value={fmt(c.theoretical_flow_l_min)} unit="L/min" />
        <Calc label="Expected at ηv" value={fmt(c.expected_delivered_flow_l_min)} unit="L/min" />
        <Calc label="Measured flow" value={fmt(i.measured_flow_l_min)} unit="L/min" />
        <Calc label="Flow deviation" value={fmt(c.measured_flow_deviation_pct_vs_expected, 2)} unit="%" />
        <Calc label="Differential pressure" value={fmt(c.differential_pressure_psi)} unit="psi" note="discharge − suction" />
        <Calc label="Hydraulic power" value={fmt(c.hydraulic_power_measured_flow_kw, 1)} unit="kW" note="measured Δp × flow" />
      </div>
      <div className="limit-list">
        <LimitCheck label="OEM differential pressure" check={check.limit_comparisons.differential_pressure} />
        <LimitCheck label="OEM flow rating" check={check.limit_comparisons.measured_flow} />
        <LimitCheck label="Pump hydraulic power" check={check.limit_comparisons.hydraulic_power} />
        <LimitCheck label="Motor current rating" check={check.limit_comparisons.motor_current} />
      </div>
      <small className="uncertainty-line">Flow sensor uncertainty: {check.measurement_uncertainty.flow?.status || 'not supplied'} · version {check.validation_version}</small>
    </article>
  );
}

function Calc({ label, value, unit, note }: { label: string; value: string; unit: string; note?: string }) {
  return <div className="calc-cell"><small>{label}</small><b>{value}<em> {unit}</em></b>{note && <small>{note}</small>}</div>;
}

function LimitCheck({ label, check }: { label: string; check?: { status: string; configured_limit: number | null } }) {
  const status = check?.status || 'not_configured';
  const text = status === 'not_configured' ? 'Limit unavailable' : status === 'above_configured_limit' ? 'Above sourced limit' : 'Within sourced limit';
  return <div className="limit-check"><span>{label}</span><b className={'limit-status ' + status}>{text}</b></div>;
}

function ReviewQueue({ alerts, reviewsByAlert, busyAlert, onReview }: {
  alerts: Alert[];
  reviewsByAlert: Map<string, { decision: string }>;
  busyAlert: string | null;
  onReview: (alertId: string, decision: string) => void;
}) {
  return <div className="review-list">{alerts.length ? alerts.map((alert) => {
    const review = reviewsByAlert.get(alert.alert_id);
    return <article className="review-row" key={alert.alert_id}>
      <div className="review-copy"><div className="review-title"><b>{pumpName(alert.pump_id)} · {alert.title}</b><span className="review-badge">SIMULATED · REVIEW</span></div>
        <p>{fmt(alert.evidence.observed_value, 2)} mm/s observed · demo threshold {alert.evidence.threshold_value} mm/s. Not a failure prediction.</p>
        <code className="stable-id">Alert {alert.alert_id} · component {alert.component_id || 'unassigned'}</code>
      </div>
      {review ? <span className="reviewed-chip">Recorded: {review.decision.replaceAll('_', ' ')}</span> : <div className="review-actions">
        <button type="button" className="button secondary" disabled={busyAlert === alert.alert_id} onClick={() => onReview(alert.alert_id, 'acknowledged')}>Acknowledge</button>
        <button type="button" className="button secondary" disabled={busyAlert === alert.alert_id} onClick={() => onReview(alert.alert_id, 'false_positive')}>False positive</button>
        <button type="button" className="button primary" disabled={busyAlert === alert.alert_id} onClick={() => onReview(alert.alert_id, 'maintenance_planned')}>Plan maintenance</button>
      </div>}
    </article>;
  }) : <p className="empty">No open illustrative review hints.</p>}</div>;
}

function AssetRegistry({ catalog }: { catalog: PipelineState['catalog'] }) {
  return (
    <section className="panel registry-panel">
      <div className="panel-head"><div><p className="eyebrow">EQUIPMENT MASTER</p><h2>Stable asset and tag registry</h2><p>Physical identity is separated from changing readings.</p></div><span className="panel-chip">{catalog.pumps.length} pumps · {catalog.tags.length} tags</span></div>
      <div className="asset-cards">{catalog.pumps.map((pump) => <article className="asset-card" key={pump.pump_id}>
        <b>{pumpName(pump.pump_id)}</b><code>{pump.pump_id}</code><small>{pump.manufacturer} · {pump.model} · S/N {pump.serial_number}</small>
        <small>{pump.pump_configuration.configuration_type} · {pump.pump_configuration.source_status.replaceAll('_', ' ')}</small>
      </article>)}</div>
      <details><summary>Inspect registered sensor/tag IDs, units, component links, and calibration</summary>
        <div className="table-scroll"><table><thead><tr><th>Tag</th><th>Quantity</th><th>Unit</th><th>Sensor</th><th>Component</th><th>Calibration status</th></tr></thead><tbody>
          {catalog.tags.map((tag) => {
            const sensor = catalog.sensors.find((row) => (row as { sensor_id?: string }).sensor_id === tag.sensor_id) as { calibration?: { calibration_id?: string; status?: string }; sampling_configuration?: { nominal_hz?: number } } | undefined;
            return <tr key={tag.tag_id}><td><code>{tag.tag_id}</code></td><td>{tag.measured_quantity}</td><td>{tag.unit}</td><td><code>{tag.sensor_id}</code></td><td><code>{tag.component_id}</code></td><td>{sensor?.calibration?.status || 'not supplied'} · {sensor?.sampling_configuration?.nominal_hz || '—'} Hz</td></tr>;
          })}
        </tbody></table></div>
      </details>
    </section>
  );
}
