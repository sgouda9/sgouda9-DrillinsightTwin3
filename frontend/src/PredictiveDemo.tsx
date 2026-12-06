import { useState } from 'react';
import type { PumpView } from './types';
import { runLifeForecastDemo, runRandomForestDemo, scenarioLabel, type DemoScenario, type ForestResult, type LifeForecast } from './predictive-demo';
import './predictive-demo.css';

const scenarios: DemoScenario[] = ['routine', 'load-shift', 'wear-signature'];
const nameByScenario: Record<DemoScenario, string> = {
  routine: 'Routine operation',
  'load-shift': 'Higher load, healthy pattern',
  'wear-signature': 'Fluid-end wear signature',
};

export default function PredictiveDemo({ pumps }: { pumps: PumpView[] }) {
  const [pumpNumber, setPumpNumber] = useState<1 | 2>(2);
  const [scenario, setScenario] = useState<DemoScenario>('wear-signature');
  const [forest, setForest] = useState<ForestResult | null>(null);
  const [lifeForecast, setLifeForecast] = useState<LifeForecast | null>(null);
  const [runningForest, setRunningForest] = useState(false);
  const [assistantAnswer, setAssistantAnswer] = useState('');

  const activePump = pumps.find((pump) => pump.pump_id.endsWith(pumpNumber === 1 ? 'mp-01' : 'mp-02'));
  const currentVibration = activePump?.measurements.vibration_rms?.value;
  const currentPressure = activePump?.measurements.discharge_pressure?.value;
  const currentSpeed = activePump?.measurements.pump_speed?.value;
  const currentAmps = activePump?.measurements.motor_current?.value;
  const telemetryFeatures = scenario === 'wear-signature' ? {
    ...(typeof currentVibration === 'number' ? { vibrationRms: Math.max(7.5, currentVibration) } : {}),
    ...(typeof currentPressure === 'number' ? { dischargePressurePsi: currentPressure } : {}),
    ...(typeof currentSpeed === 'number' ? { pumpSpeedSpm: currentSpeed } : {}),
    ...(typeof currentAmps === 'number' ? { motorCurrentDeltaPct: Math.max(18, Math.min(35, (currentAmps - 280) / 5)) } : {}),
  } : {};

  const runForest = async () => {
    setRunningForest(true);
    setAssistantAnswer('');
    await new Promise((resolve) => window.setTimeout(resolve, 90));
    setForest(runRandomForestDemo(scenario, telemetryFeatures));
    setLifeForecast(null);
    setRunningForest(false);
  };

  const makeLifeForecast = () => {
    setLifeForecast(runLifeForecastDemo(scenario, pumpNumber));
    setAssistantAnswer('');
  };

  const answer = (intent: 'why' | 'data' | 'action') => {
    const forecast = lifeForecast || runLifeForecastDemo(scenario, pumpNumber);
    setLifeForecast(forecast);
    const name = `Mud Pump ${pumpNumber} fluid-end valve / seat`;
    const answers = {
      why: `${name} has an illustrative remaining-life window of ${forecast.lowHours}–${forecast.highHours} pump hours (${forecast.expectedWindow}). The demo life model compares its simulated service history with ${forecast.trainingHistories.toLocaleString()} synthetic component life histories. This range is a planning illustration, not a field-validated RUL.`,
      data: `The life outlook combines component age since replacement (${forecast.ageHours} h), operating context, vibration trend, discharge pressure, pump speed, motor-current change and flow deviation. In this demo, the history and measurements are synthetic; an operational model would require verified component installation/removal events and service-hour histories.`,
      action: `Use this as an advisory planning signal: review the fluid-end inspection history, confirm recent operating context and data quality, and let the responsible maintenance lead decide whether to inspect. The demo does not create a work order or send equipment commands.`,
    };
    setAssistantAnswer(answers[intent]);
  };

  const risk = forest ? (forest.score >= 0.58 ? 'Elevated' : forest.score >= 0.32 ? 'Watch' : 'Lower') : 'Not run';

  return <section className="panel predictive-demo" id="predictive-demo" aria-label="Simulated machine learning and GenAI demonstrations">
    <div className="panel-head"><div><p className="eyebrow">PREDICTIVE MAINTENANCE DEMO</p><h2>Short-term ML and component-life outlook</h2><p>Two separate demo engines: a synthetic Random Forest for near-term condition classification, and a life-model outlook with a GenAI-style evidence explanation.</p></div><span className="panel-chip advisory">SIMULATED MODELS</span></div>
    <div className="predictive-columns">
      <article className="predictive-card">
        <div className="predictive-title"><div><span className="capability-index">01</span><h3>Random Forest · short term</h3></div><span className="demo-model-tag">RUNS IN BROWSER</span></div>
        <p className="predictive-description">Ensemble classification for a fluid-end valve / seat wear signature in the next 24 pump operating hours. The demo trains and runs a small forest against synthetic windows.</p>
        <div className="demo-controls">
          <label>Pump<select value={pumpNumber} onChange={(event) => setPumpNumber(Number(event.target.value) as 1 | 2)}><option value={1}>Mud Pump 1</option><option value={2}>Mud Pump 2</option></select></label>
          <label>Operating scenario<select value={scenario} onChange={(event) => setScenario(event.target.value as DemoScenario)}>{scenarios.map((item) => <option key={item} value={item}>{nameByScenario[item]}</option>)}</select></label>
        </div>
        <div className="rf-run-row"><button className="button primary" type="button" onClick={() => void runForest()} disabled={runningForest}>{runningForest ? 'Fitting forest…' : 'Train & run Random Forest'}</button><span>31 trees · 12,000 synthetic windows</span></div>
        {forest ? <div className="prediction-result">
          <div className="prediction-score"><span>Ensemble score · simulated</span><strong>{Math.round(forest.score * 100)}<small>/100</small></strong><b className={`risk-${risk.toLowerCase()}`}>{risk} short-term signal</b></div>
          <div className="prediction-details"><div><small>Target / horizon</small><b>Fluid-end valve / seat · 24 pump h</b></div><div><small>Tree vote</small><b>{forest.positiveVotes} / {forest.trees} trees elevated</b></div><div><small>Run</small><b>{forest.trainingWindows.toLocaleString()} windows · {forest.elapsedMs} ms</b></div></div>
          <div className="feature-evidence"><small>Highest-used split features</small><div>{forest.topFeatures.map((name) => <span key={name}>{name}</span>)}</div></div>
          <p className="prediction-limitation">Synthetic labels and simulated operating scenarios. Score is not a calibrated failure probability and is not validated against field failures.</p>
        </div> : <div className="model-placeholder"><div className="placeholder-icon">RF</div><div><b>Run the demo forest</b><span>Generates synthetic history, fits 31 shallow trees, then scores the selected operating window.</span></div></div>}
        <div className="context-callout"><b>Operating context matters</b><span>The load-shift scenario raises pressure and vibration together. Context normalization is intended to avoid treating a load change alone as wear.</span></div>
      </article>

      <article className="predictive-card life-card">
        <div className="predictive-title"><div><span className="capability-index">02</span><h3>Component life · long term</h3></div><span className="demo-model-tag genai-tag">GENAI-STYLE DEMO</span></div>
        <p className="predictive-description">Synthetic asset-life model estimates a replacement planning window from component history. A grounded GenAI-style assistant explains the outlook and evidence.</p>
        <div className="life-input-summary"><div><small>Component</small><b>Mud Pump {pumpNumber} · fluid-end valve / seat</b></div><div><small>Selected condition</small><b>{scenarioLabel(scenario)}</b></div><div><small>History used</small><b>2,480 synthetic component lives</b></div></div>
        <button className="button primary life-button" type="button" onClick={makeLifeForecast}>Generate long-term life outlook</button>
        {lifeForecast && <div className="life-result"><div className="life-window"><span>Illustrative remaining life window</span><strong>{lifeForecast.lowHours}–{lifeForecast.highHours}<small> pump hours</small></strong><b>Approx. {lifeForecast.expectedWindow}</b></div><div className="life-meta"><span>Simulated component age <b>{lifeForecast.ageHours} h</b></span><span>Life histories compared <b>{lifeForecast.trainingHistories.toLocaleString()}</b></span></div>
          <div className="genai-box"><div className="genai-heading"><b>GenAI maintenance copilot</b><span>MOCK RESPONSE · NO LLM SERVICE CONNECTED</span></div><p>Ask for an evidence-grounded explanation of this simulated life window:</p><div className="question-chips"><button type="button" onClick={() => answer('why')}>Why this window?</button><button type="button" onClick={() => answer('data')}>What data is used?</button><button type="button" onClick={() => answer('action')}>What should I review?</button></div>{assistantAnswer && <blockquote>{assistantAnswer}</blockquote>}</div>
        </div>}
        <p className="prediction-limitation">Not an actual GenAI call or field RUL. Real long-term life estimation needs verified component change-out histories, operating hours, and rig / equipment context. No maintenance action is automated.</p>
      </article>
    </div>
    <div className="reference-principle"><b>Design principle reflected from the Precision / Prescient studies</b><span>Join sensor signals with EDR / control context and maintenance events; feed field review back into model improvement. Their published component-life work describes a Transformer-based life model using component histories. This demo does not reproduce their proprietary models or reported results.</span></div>
  </section>;
}

