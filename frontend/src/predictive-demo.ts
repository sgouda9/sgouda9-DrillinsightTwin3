export type DemoScenario = 'routine' | 'load-shift' | 'wear-signature';

export type DemoFeatures = {
  vibrationRms: number;
  vibrationKurtosis: number;
  dischargePressurePsi: number;
  pumpSpeedSpm: number;
  motorCurrentDeltaPct: number;
  flowDeviationPct: number;
};

export type ForestResult = {
  score: number;
  positiveVotes: number;
  trees: number;
  trainingWindows: number;
  elapsedMs: number;
  topFeatures: string[];
  features: DemoFeatures;
};

type Sample = { x: number[]; y: number };
type Node = { probability: number } | { feature: number; threshold: number; left: Node; right: Node };

const featureNames = ['Load-adjusted vibration', 'Vibration kurtosis', 'Discharge pressure', 'Pump speed', 'Motor current change', 'Flow deviation'];
const TREE_COUNT = 31;
const TRAINING_WINDOWS = 12_000;

function randomFor(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
function sigmoid(value: number) { return 1 / (1 + Math.exp(-value)); }

function contextAdjustedVibration(vibration: number, pressure: number) {
  // Synthetic context normalization: reduce the vibration contribution when load rises.
  return clamp(vibration - Math.max(0, pressure - 2500) / 1000 * 0.65, 0, 12);
}

function makeFeatures(random: () => number): DemoFeatures {
  const pressure = 1800 + random() * 3600;
  const loadBand = pressure > 3900 ? 1 : pressure < 2700 ? -1 : 0;
  const vibration = clamp(2.2 + random() * 5.5 + loadBand * 0.85, 1.5, 11);
  return {
    vibrationRms: vibration,
    vibrationKurtosis: 1.6 + random() * 5.4,
    dischargePressurePsi: pressure,
    pumpSpeedSpm: 75 + random() * 65,
    motorCurrentDeltaPct: -6 + random() * 40,
    flowDeviationPct: random() * 24,
  };
}

function asVector(features: DemoFeatures): number[] {
  return [contextAdjustedVibration(features.vibrationRms, features.dischargePressurePsi), features.vibrationKurtosis, features.dischargePressurePsi, features.pumpSpeedSpm, features.motorCurrentDeltaPct, features.flowDeviationPct];
}

function syntheticFailureLabel(features: DemoFeatures, random: () => number): number {
  const adjustedVibration = contextAdjustedVibration(features.vibrationRms, features.dischargePressurePsi);
  const signal = -6.1 + adjustedVibration * 0.48 + features.vibrationKurtosis * 0.28 + features.flowDeviationPct * 0.115 + Math.max(0, features.motorCurrentDeltaPct) * 0.055 + Math.abs(features.pumpSpeedSpm - 112) * 0.012;
  return random() < sigmoid(signal) ? 1 : 0;
}

function gini(positive: number, total: number) {
  if (!total) return 0;
  const p = positive / total;
  return 2 * p * (1 - p);
}

function buildTree(rows: Sample[], random: () => number, splitCounts: number[], depth = 0): Node {
  const positives = rows.reduce((sum, row) => sum + row.y, 0);
  const probability = (positives + 1) / (rows.length + 2);
  if (depth >= 5 || rows.length < 18 || positives === 0 || positives === rows.length) return { probability };

  const candidates = new Set<number>();
  while (candidates.size < 3) candidates.add(Math.floor(random() * featureNames.length));
  let best: { feature: number; threshold: number; loss: number } | undefined;
  const parentLoss = gini(positives, rows.length);
  for (const feature of candidates) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const threshold = rows[Math.floor(random() * rows.length)].x[feature];
      let leftN = 0, leftP = 0, rightN = 0, rightP = 0;
      for (const row of rows) {
        if (row.x[feature] <= threshold) { leftN++; leftP += row.y; }
        else { rightN++; rightP += row.y; }
      }
      if (leftN < 6 || rightN < 6) continue;
      const loss = parentLoss - (leftN / rows.length) * gini(leftP, leftN) - (rightN / rows.length) * gini(rightP, rightN);
      if (!best || loss > best.loss) best = { feature, threshold, loss };
    }
  }
  if (!best || best.loss <= 0.0001) return { probability };
  splitCounts[best.feature]++;
  const leftRows: Sample[] = [], rightRows: Sample[] = [];
  for (const row of rows) (row.x[best.feature] <= best.threshold ? leftRows : rightRows).push(row);
  return { feature: best.feature, threshold: best.threshold, left: buildTree(leftRows, random, splitCounts, depth + 1), right: buildTree(rightRows, random, splitCounts, depth + 1) };
}

function probabilityAt(node: Node, x: number[]): number {
  if ('probability' in node) return node.probability;
  return probabilityAt(x[node.feature] <= node.threshold ? node.left : node.right, x);
}

function presetFeatures(scenario: DemoScenario, telemetry?: Partial<DemoFeatures>): DemoFeatures {
  const base: Record<DemoScenario, DemoFeatures> = {
    routine: { vibrationRms: 3.8, vibrationKurtosis: 2.4, dischargePressurePsi: 2600, pumpSpeedSpm: 112, motorCurrentDeltaPct: 3, flowDeviationPct: 2.5 },
    'load-shift': { vibrationRms: 7.2, vibrationKurtosis: 2.7, dischargePressurePsi: 4300, pumpSpeedSpm: 124, motorCurrentDeltaPct: 17, flowDeviationPct: 3.2 },
    'wear-signature': { vibrationRms: 8.6, vibrationKurtosis: 5.8, dischargePressurePsi: 2800, pumpSpeedSpm: 108, motorCurrentDeltaPct: 28, flowDeviationPct: 16 },
  };
  return { ...base[scenario], ...telemetry };
}

export function runRandomForestDemo(scenario: DemoScenario, telemetry?: Partial<DemoFeatures>): ForestResult {
  const started = performance.now();
  const random = randomFor(0x5eed2026);
  const rows: Sample[] = [];
  for (let index = 0; index < TRAINING_WINDOWS; index++) {
    const features = makeFeatures(random);
    rows.push({ x: asVector(features), y: syntheticFailureLabel(features, random) });
  }
  const splitCounts = Array(featureNames.length).fill(0) as number[];
  const trees: Node[] = [];
  for (let treeIndex = 0; treeIndex < TREE_COUNT; treeIndex++) {
    const bootstrap: Sample[] = [];
    for (let sample = 0; sample < 1300; sample++) bootstrap.push(rows[Math.floor(random() * rows.length)]);
    trees.push(buildTree(bootstrap, random, splitCounts));
  }
  const features = presetFeatures(scenario, telemetry);
  const x = asVector(features);
  const probabilities = trees.map((tree) => probabilityAt(tree, x));
  const score = probabilities.reduce((sum, item) => sum + item, 0) / probabilities.length;
  return {
    score,
    positiveVotes: probabilities.filter((item) => item >= 0.5).length,
    trees: TREE_COUNT,
    trainingWindows: TRAINING_WINDOWS,
    elapsedMs: Math.round(performance.now() - started),
    topFeatures: splitCounts.map((count, index) => ({ count, name: featureNames[index] })).sort((a, b) => b.count - a.count).slice(0, 3).map((item) => item.name),
    features,
  };
}

export type LifeForecast = { lowHours: number; highHours: number; ageHours: number; trainingHistories: number; expectedWindow: string };

export function runLifeForecastDemo(scenario: DemoScenario, pumpNumber: number): LifeForecast {
  const random = randomFor(0x11fe2026 + pumpNumber);
  const syntheticLifetimes = Array.from({ length: 2480 }, () => 640 + random() * 920);
  const medianLife = syntheticLifetimes.sort((a, b) => a - b)[Math.floor(syntheticLifetimes.length / 2)];
  const ageHours = pumpNumber === 1 ? 618 : 742;
  const remainingByScenario: Record<DemoScenario, number> = { routine: 0.44, 'load-shift': 0.33, 'wear-signature': 0.19 };
  const center = Math.max(80, medianLife * remainingByScenario[scenario]);
  const lowHours = Math.round(center * 0.78 / 10) * 10;
  const highHours = Math.round(center * 1.24 / 10) * 10;
  const lowDays = Math.max(1, Math.round(lowHours / 18 / 7));
  const highDays = Math.max(lowDays + 1, Math.round(highHours / 18 / 7));
  return { lowHours, highHours, ageHours, trainingHistories: syntheticLifetimes.length, expectedWindow: `${lowDays}–${highDays} weeks` };
}

export function scenarioLabel(scenario: DemoScenario) {
  return scenario === 'routine' ? 'Routine operation' : scenario === 'load-shift' ? 'Higher load, healthy pattern' : 'Fluid-end wear signature';
}

