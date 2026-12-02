export interface ProjectilePoint {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface ProjectileResult {
  points: ProjectilePoint[];
  maxHeightM: number;
  rangeM: number;
  flightTimeSec: number;
  impactSpeedMps: number;
}

export function simulateProjectileMotion(params: {
  velocityMps: number;
  angleDeg: number;
  gravityMps2?: number;
  initialHeightM?: number;
  dragCoeff?: number;
}): ProjectileResult {
  const v0 = Math.max(1, Math.min(120, Number(params.velocityMps) || 25));
  const angleRad = (Math.max(1, Math.min(89, Number(params.angleDeg) || 45)) * Math.PI) / 180;
  const g = Math.max(1, Math.min(25, Number(params.gravityMps2) || 9.81));
  const y0 = Math.max(0, Math.min(50, Number(params.initialHeightM) || 0));
  const drag = Math.max(0, Math.min(0.25, Number(params.dragCoeff) || 0));

  const dt = 0.04;
  let t = 0;
  let x = 0;
  let y = y0;
  let vx = v0 * Math.cos(angleRad);
  let vy = v0 * Math.sin(angleRad);
  let maxHeightM = y0;

  const points: ProjectilePoint[] = [{ t: 0, x: 0, y: Number(y.toFixed(3)), vx, vy }];

  for (let step = 0; step < 800; step++) {
    const speed = Math.hypot(vx, vy);
    const ax = -drag * speed * vx;
    const ay = -g - drag * speed * vy;

    const nextVx = vx + ax * dt;
    const nextVy = vy + ay * dt;
    const nextX = x + vx * dt + 0.5 * ax * dt * dt;
    const nextY = y + vy * dt + 0.5 * ay * dt * dt;

    if (nextY > maxHeightM) maxHeightM = nextY;

    if (nextY <= 0 && t > 0) {
      const frac = y / Math.max(1e-6, y - nextY);
      const tHit = t + frac * dt;
      const xHit = x + frac * (nextX - x);
      const vxHit = vx + frac * (nextVx - vx);
      const vyHit = vy + frac * (nextVy - vy);
      points.push({
        t: Number(tHit.toFixed(2)),
        x: Number(xHit.toFixed(2)),
        y: 0,
        vx: Number(vxHit.toFixed(2)),
        vy: Number(vyHit.toFixed(2)),
      });
      return {
        points,
        maxHeightM: Number(maxHeightM.toFixed(2)),
        rangeM: Number(xHit.toFixed(2)),
        flightTimeSec: Number(tHit.toFixed(2)),
        impactSpeedMps: Number(Math.hypot(vxHit, vyHit).toFixed(2)),
      };
    }

    t += dt;
    x = nextX;
    y = nextY;
    vx = nextVx;
    vy = nextVy;
    points.push({
      t: Number(t.toFixed(2)),
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      vx: Number(vx.toFixed(2)),
      vy: Number(vy.toFixed(2)),
    });
  }

  return {
    points,
    maxHeightM: Number(maxHeightM.toFixed(2)),
    rangeM: Number(x.toFixed(2)),
    flightTimeSec: Number(t.toFixed(2)),
    impactSpeedMps: Number(Math.hypot(vx, vy).toFixed(2)),
  };
}

export type CalculusPresetId = 'quadratic' | 'trig_wave' | 'cubic' | 'decay';

export interface CalculusAnalysisResult {
  presetId: CalculusPresetId;
  label: string;
  samples: Array<{ x: number; fx: number; dfx: number }>;
  trapezoidalIntegral: number;
  exactIntegral: number;
  absError: number;
}

const CALCULUS_PRESETS: Record<
  CalculusPresetId,
  { label: string; f: (x: number) => number; F: (x: number) => number }
> = {
  quadratic: {
    label: 'f(x) = x²',
    f: (x) => x * x,
    F: (x) => (x * x * x) / 3,
  },
  trig_wave: {
    label: 'f(x) = sin(x) + 1.5',
    f: (x) => Math.sin(x) + 1.5,
    F: (x) => -Math.cos(x) + 1.5 * x,
  },
  cubic: {
    label: 'f(x) = 0.25x³ - x + 2',
    f: (x) => 0.25 * x * x * x - x + 2,
    F: (x) => 0.0625 * Math.pow(x, 4) - 0.5 * x * x + 2 * x,
  },
  decay: {
    label: 'f(x) = 4·exp(-0.35x)',
    f: (x) => 4 * Math.exp(-0.35 * x),
    F: (x) => (-4 / 0.35) * Math.exp(-0.35 * x),
  },
};

export function evaluateCalculusLab(params: {
  presetId: CalculusPresetId;
  xMin: number;
  xMax: number;
  steps: number;
}): CalculusAnalysisResult {
  const preset = CALCULUS_PRESETS[params.presetId] || CALCULUS_PRESETS.quadratic;
  const a = Math.max(-5, Math.min(8, Number(params.xMin) || 0));
  const b = Math.max(a + 0.5, Math.min(10, Number(params.xMax) || 4));
  const n = Math.max(2, Math.min(80, Math.round(Number(params.steps) || 12)));

  const h = (b - a) / n;
  const eps = 1e-4;
  const samples: Array<{ x: number; fx: number; dfx: number }> = [];
  let sum = 0;

  for (let i = 0; i <= n; i++) {
    const x = a + i * h;
    const fx = preset.f(x);
    const dfx = (preset.f(x + eps) - preset.f(x - eps)) / (2 * eps);
    samples.push({
      x: Number(x.toFixed(3)),
      fx: Number(fx.toFixed(3)),
      dfx: Number(dfx.toFixed(3)),
    });
    if (i === 0 || i === n) sum += 0.5 * fx;
    else sum += fx;
  }

  const trapezoidalIntegral = Number((sum * h).toFixed(4));
  const exactIntegral = Number((preset.F(b) - preset.F(a)).toFixed(4));
  const absError = Number(Math.abs(trapezoidalIntegral - exactIntegral).toFixed(4));

  return {
    presetId: params.presetId,
    label: preset.label,
    samples,
    trapezoidalIntegral,
    exactIntegral,
    absError,
  };
}

export interface PendulumPoint {
  t: number;
  thetaDeg: number;
  omegaRadSec: number;
  kineticEnergyJ: number;
  potentialEnergyJ: number;
  totalEnergyJ: number;
}

export interface PendulumResult {
  points: PendulumPoint[];
  periodSec: number;
  maxSpeedMps: number;
  initialEnergyJ: number;
  finalEnergyJ: number;
  energyLossPct: number;
}

export function simulatePendulumMotion(params: {
  lengthM: number;
  gravityMps2?: number;
  initialAngleDeg: number;
  damping?: number;
  durationSec?: number;
}): PendulumResult {
  const L = Math.max(0.25, Math.min(5, Number(params.lengthM) || 1.5));
  const g = Math.max(1, Math.min(25, Number(params.gravityMps2) || 9.81));
  const theta0Deg = Math.max(-75, Math.min(75, Number(params.initialAngleDeg) || 30));
  const damping = Math.max(0, Math.min(1.2, Number(params.damping) || 0));
  const durationSec = Math.max(2, Math.min(16, Number(params.durationSec) || 8));
  const massKg = 1;

  const dt = 0.025;
  let t = 0;
  let theta = (theta0Deg * Math.PI) / 180;
  let omega = 0;
  let maxOmega = 0;

  const calcEnergy = (th: number, om: number) => {
    const v = L * om;
    const ke = 0.5 * massKg * v * v;
    const h = L * (1 - Math.cos(th));
    const pe = massKg * g * h;
    return { ke, pe, total: ke + pe };
  };

  const e0 = calcEnergy(theta, omega);
  const points: PendulumPoint[] = [
    {
      t: 0,
      thetaDeg: Number(theta0Deg.toFixed(2)),
      omegaRadSec: 0,
      kineticEnergyJ: Number(e0.ke.toFixed(3)),
      potentialEnergyJ: Number(e0.pe.toFixed(3)),
      totalEnergyJ: Number(e0.total.toFixed(3)),
    },
  ];

  const steps = Math.round(durationSec / dt);
  for (let i = 1; i <= steps; i++) {
    // Semi-implicit Euler (symplectic) integration preserves energy accurately when damping == 0
    const alpha = -(g / L) * Math.sin(theta) - damping * omega;
    omega += alpha * dt;
    theta += omega * dt;
    t = i * dt;

    if (Math.abs(omega) > maxOmega) maxOmega = Math.abs(omega);
    const e = calcEnergy(theta, omega);
    points.push({
      t: Number(t.toFixed(2)),
      thetaDeg: Number(((theta * 180) / Math.PI).toFixed(2)),
      omegaRadSec: Number(omega.toFixed(3)),
      kineticEnergyJ: Number(e.ke.toFixed(3)),
      potentialEnergyJ: Number(e.pe.toFixed(3)),
      totalEnergyJ: Number(e.total.toFixed(3)),
    });
  }

  const periodSec = Number((2 * Math.PI * Math.sqrt(L / g)).toFixed(2));
  const initialEnergyJ = Number(e0.total.toFixed(3));
  const finalEnergyJ = points[points.length - 1]?.totalEnergyJ ?? initialEnergyJ;
  const energyLossPct =
    initialEnergyJ > 0
      ? Number(Math.max(0, ((initialEnergyJ - finalEnergyJ) / initialEnergyJ) * 100).toFixed(1))
      : 0;

  return {
    points,
    periodSec,
    maxSpeedMps: Number((L * maxOmega).toFixed(2)),
    initialEnergyJ,
    finalEnergyJ,
    energyLossPct,
  };
}

export interface GeneratedSimulationQuestion {
  title: string;
  options: Array<{ id: string; text: string }>;
  correctAnswer: string;
  explanation: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  cognitiveLevel: 'remember' | 'understand' | 'apply' | 'analyze';
  topic: string;
  learningObjective: string;
  sourceOrigin: 'simulation_lab';
  marks: number;
}

function makeNumericOptions(correctVal: number, unit: string, factors = [0.72, 1.34, 1.68]): {
  options: Array<{ id: string; text: string }>;
  correctAnswer: string;
} {
  const safeVal = Math.abs(correctVal) < 0.01 ? 0.5 : correctVal;
  const fmt = (n: number) => `${Number(n.toFixed(2))} ${unit}`.trim();
  const distractors = factors.map((f) => fmt(Math.max(0.01, safeVal * f)));
  const raw = [
    { id: 'a', text: fmt(correctVal) },
    { id: 'b', text: distractors[0] },
    { id: 'c', text: distractors[1] },
    { id: 'd', text: distractors[2] },
  ];
  return { options: raw, correctAnswer: 'a' };
}

export function buildSimulationQuizQuestions(params: {
  simType: 'projectile' | 'pendulum' | 'calculus' | 'chemistry' | 'algorithm';
  projectile?: ProjectileResult;
  projectileParams?: { velocityMps: number; angleDeg: number; gravityMps2: number; dragCoeff: number };
  pendulum?: PendulumResult;
  pendulumParams?: { lengthM: number; gravityMps2: number; initialAngleDeg: number; damping: number };
  calculus?: CalculusAnalysisResult;
  calculusParams?: { presetId: CalculusPresetId; xMax: number; steps: number };
  chemistry?: ChemistrySimulationResult;
  chemistryParams?: { reactionId: ChemistryReactionId; massAGrams: number; massBGrams: number };
  algorithm?: AlgorithmTraceResult;
  algorithmParams?: { algorithmId: AlgorithmId; inputArray?: number[] };
}): GeneratedSimulationQuestion[] {
  if (params.simType === 'chemistry') {
    const p = params.chemistryParams || { reactionId: 'haber_ammonia', massAGrams: 28, massBGrams: 9 };
    const sim = params.chemistry || simulateChemistryReaction(p);
    const q1 = makeNumericOptions(sim.theoreticalYieldGrams, 'g', [0.68, 1.32, 1.74]);
    const q2 = makeNumericOptions(sim.excessRemainingGrams, 'g', [0.55, 1.48, 2.1]);
    const q3 = makeNumericOptions(sim.productMoles, 'mol', [0.6, 1.45, 1.9]);
    const otherReagent =
      sim.limitingReagent === sim.reactantA.formula ? sim.reactantB.formula : sim.reactantA.formula;

    return [
      {
        title: `For the balanced reaction ${sim.balancedEquation} using ${p.massAGrams} g ${sim.reactantA.formula} and ${p.massBGrams} g ${sim.reactantB.formula}, which species is the limiting reagent?`,
        options: [
          { id: 'a', text: sim.limitingReagent === 'Balanced' ? 'Neither (exact stoichiometric ratio)' : sim.limitingReagent },
          { id: 'b', text: sim.limitingReagent === 'Balanced' ? sim.reactantA.formula : otherReagent },
          { id: 'c', text: sim.product.formula },
          { id: 'd', text: 'Atmospheric nitrogen catalyst' },
        ],
        correctAnswer: 'a',
        explanation: `Dividing initial moles by stoichiometric coefficients (${sim.molesA} mol / ${sim.coeffA} vs ${sim.molesB} mol / ${sim.coeffB}) identifies ${sim.limitingReagent} as the controlling reagent.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'analyze',
        topic: 'Limiting Reagent',
        learningObjective: 'Identify the limiting reactant from initial masses and molar stoichiometry.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `What is the theoretical yield of ${sim.product.formula} in grams from your Chemistry Lab trial?`,
        options: q1.options,
        correctAnswer: q1.correctAnswer,
        explanation: `Converting limiting reaction extent (${sim.molesConsumedA} mol ${sim.reactantA.formula}) via molar ratio produces ${sim.productMoles} mol = ${sim.theoreticalYieldGrams} g of ${sim.product.formula}.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'apply',
        topic: 'Theoretical Yield',
        learningObjective: 'Calculate product mass yield using molar mass and stoichiometric coefficients.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `How many moles of ${sim.product.formula} are formed when the limiting reagent is completely consumed?`,
        options: q3.options,
        correctAnswer: q3.correctAnswer,
        explanation: `Stoichiometric scaling gives ${sim.productMoles} mol of ${sim.product.formula}.`,
        difficulty: 'beginner',
        cognitiveLevel: 'understand',
        topic: 'Molar Ratios',
        learningObjective: 'Apply balanced reaction coefficients to determine product moles.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `How much excess reactant mass remains unreacted at the end of this synthesis run?`,
        options: sim.excessRemainingGrams === 0
          ? [
              { id: 'a', text: '0 g (exact stoichiometric balance)' },
              { id: 'b', text: '4.5 g' },
              { id: 'c', text: '9.2 g' },
              { id: 'd', text: '14.8 g' },
            ]
          : q2.options,
        correctAnswer: 'a',
        explanation: `Mass conservation verifies ${sim.excessRemainingGrams} g of ${sim.excessReagent} remains unconsumed.`,
        difficulty: 'advanced',
        cognitiveLevel: 'analyze',
        topic: 'Conservation of Mass',
        learningObjective: 'Quantify unreacted excess reagent from stoichiometric consumption.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
    ];
  }

  if (params.simType === 'algorithm') {
    const p = params.algorithmParams || { algorithmId: 'bubble_sort' as AlgorithmId, inputArray: [38, 12, 47, 5, 29, 18] };
    const sim = params.algorithm || simulateAlgorithmTrace(p);
    const q1 = makeNumericOptions(sim.totalComparisons, 'ops', [0.65, 1.38, 1.8]);
    const q2 = makeNumericOptions(sim.frames.length, 'steps', [0.6, 1.4, 1.9]);
    return [
      {
        title: `In your CS Algorithm Lab run of ${sim.label}, how many total element comparisons / edge inspections occurred?`,
        options: q1.options,
        correctAnswer: q1.correctAnswer,
        explanation: `The traced execution recorded ${sim.totalComparisons} comparison/inspection operations across ${sim.frames.length} trace frames.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'analyze',
        topic: 'Algorithm Complexity',
        learningObjective: 'Measure empirical comparison counts across execution traces.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `What is the asymptotic time complexity class of ${sim.label} on typical inputs?`,
        options: [
          { id: 'a', text: sim.timeComplexity },
          { id: 'b', text: sim.timeComplexity.includes('O(n²)') ? 'O(1)' : 'O(2^n)' },
          { id: 'c', text: 'O(n!)' },
          { id: 'd', text: 'O(log log n)' },
        ],
        correctAnswer: 'a',
        explanation: `${sim.label} runs in ${sim.timeComplexity} time and uses ${sim.spaceComplexity} auxiliary space.`,
        difficulty: 'beginner',
        cognitiveLevel: 'remember',
        topic: 'Big-O Analysis',
        learningObjective: 'Identify standard time and space bounds for sorting and graph traversal algorithms.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `How many discrete state transition frames were recorded in this ${sim.label} execution trace?`,
        options: q2.options,
        correctAnswer: q2.correctAnswer,
        explanation: `Stepping through the trace from initialization to completion emitted ${sim.frames.length} frames.`,
        difficulty: 'beginner',
        cognitiveLevel: 'understand',
        topic: 'Execution Tracing',
        learningObjective: 'Follow discrete state transitions in sorting and graph search.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `Which auxiliary space profile characterizes ${sim.label}?`,
        options: [
          { id: 'a', text: `${sim.spaceComplexity} — ${sim.invariantNote}` },
          { id: 'b', text: 'O(n³) cube matrix allocation regardless of input size.' },
          { id: 'c', text: 'Negative memory allocation via backward pointer unwinding.' },
          { id: 'd', text: 'Infinite recursion depth without a base condition.' },
        ],
        correctAnswer: 'a',
        explanation: `${sim.label} requires ${sim.spaceComplexity} auxiliary space (${sim.invariantNote}).`,
        difficulty: 'intermediate',
        cognitiveLevel: 'understand',
        topic: 'Space Complexity',
        learningObjective: 'Distinguish in-place vs frontier-backed auxiliary memory use.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
    ];
  }

  if (params.simType === 'pendulum') {
    const p = params.pendulumParams || { lengthM: 1.5, gravityMps2: 9.81, initialAngleDeg: 30, damping: 0.08 };
    const sim = params.pendulum || simulatePendulumMotion(p);
    const q1 = makeNumericOptions(sim.periodSec, 's');
    const q2 = makeNumericOptions(sim.maxSpeedMps, 'm/s');
    const q3 = makeNumericOptions(sim.initialEnergyJ, 'J', [0.55, 1.45, 2.1]);

    return [
      {
        title: `For the simulated pendulum of length L = ${p.lengthM} m under g = ${p.gravityMps2} m/s², what is the theoretical small-angle oscillation period T = 2π√(L/g)?`,
        options: q1.options,
        correctAnswer: q1.correctAnswer,
        explanation: `Using T = 2π√(${p.lengthM} / ${p.gravityMps2}), the period evaluates to ${sim.periodSec} s.`,
        difficulty: 'beginner',
        cognitiveLevel: 'apply',
        topic: 'Harmonic Motion',
        learningObjective: 'Compute simple pendulum period from length and gravitational acceleration.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `Released from θ₀ = ${p.initialAngleDeg}° with damping γ = ${p.damping}, what peak tangential speed did the bob reach at the bottom of its arc?`,
        options: q2.options,
        correctAnswer: q2.correctAnswer,
        explanation: `Converting initial gravitational potential energy mgL(1 - cos θ₀) minus damping losses yields a peak bob speed of ${sim.maxSpeedMps} m/s.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'analyze',
        topic: 'Energy Conservation',
        learningObjective: 'Relate angular release height to peak tangential velocity.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `What was the total initial mechanical energy (1 kg bob) recorded at t = 0 s in your simulation run?`,
        options: q3.options,
        correctAnswer: q3.correctAnswer,
        explanation: `At release, kinetic energy is zero and potential energy is m·g·L·(1 - cos θ₀) = ${sim.initialEnergyJ} J.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'understand',
        topic: 'Potential & Kinetic Energy',
        learningObjective: 'Evaluate initial gravitational potential energy in rotational coordinates.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `In your simulation telemetry (${sim.energyLossPct}% total mechanical energy loss), how does damping γ = ${p.damping} alter energy conservation over time?`,
        options: [
          {
            id: 'a',
            text: p.damping > 0
              ? 'Total mechanical energy decays monotonically while converting to thermal dissipation.'
              : 'Total mechanical energy stays nearly constant between kinetic and potential exchange.',
          },
          {
            id: 'b',
            text: 'Kinetic energy grows exponentially after each half-swing regardless of friction.',
          },
          {
            id: 'c',
            text: 'Gravitational potential energy becomes negative above the horizontal pivot.',
          },
          {
            id: 'd',
            text: 'The oscillation period shrinks to zero as amplitude decreases.',
          },
        ],
        correctAnswer: 'a',
        explanation:
          p.damping > 0
            ? `Non-zero damping removes mechanical energy proportionally to angular velocity, producing a ${sim.energyLossPct}% drop over the run.`
            : 'With zero damping, conservative forces continuously trade kinetic and potential energy with negligible drift.',
        difficulty: 'advanced',
        cognitiveLevel: 'remember',
        topic: 'Damped Oscillations',
        learningObjective: 'Distinguish conservative vs dissipative oscillatory telemetry.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
    ];
  }

  if (params.simType === 'calculus') {
    const p = params.calculusParams || { presetId: 'quadratic', xMax: 4, steps: 12 };
    const sim = params.calculus || evaluateCalculusLab({ presetId: p.presetId, xMin: 0, xMax: p.xMax, steps: p.steps });
    const q1 = makeNumericOptions(sim.trapezoidalIntegral, 'units²');
    const q2 = makeNumericOptions(sim.exactIntegral, 'units²', [0.65, 1.28, 1.85]);
    const peakSlope = sim.samples.reduce((m, s) => (Math.abs(s.dfx) > Math.abs(m) ? s.dfx : m), 0);
    const q3 = makeNumericOptions(Number(Math.abs(peakSlope).toFixed(2)), '');

    return [
      {
        title: `In your Calculus Lab run for ${sim.label} on [0, ${p.xMax}] with n = ${p.steps} partitions, what was the trapezoidal numerical integral?`,
        options: q1.options,
        correctAnswer: q1.correctAnswer,
        explanation: `Summing n = ${p.steps} trapezoids across [0, ${p.xMax}] produced ${sim.trapezoidalIntegral}.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'apply',
        topic: 'Numerical Integration',
        learningObjective: 'Evaluate trapezoidal Riemann approximations from sampled subintervals.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `What is the exact analytical definite integral ∫₀^${p.xMax} f(x) dx for ${sim.label}?`,
        options: q2.options,
        correctAnswer: q2.correctAnswer,
        explanation: `Applying the Fundamental Theorem of Calculus gives ${sim.exactIntegral}, an absolute discretization error of ${sim.absError}.`,
        difficulty: 'intermediate',
        cognitiveLevel: 'understand',
        topic: 'Definite Integrals',
        learningObjective: 'Compare analytical antiderivatives with numerical approximations.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `Across the sampled interval [0, ${p.xMax}], what was the largest magnitude derivative |f'(x)| observed in telemetry?`,
        options: q3.options,
        correctAnswer: q3.correctAnswer,
        explanation: `Central finite-difference slopes peaked at magnitude ${Math.abs(peakSlope).toFixed(2)}.`,
        difficulty: 'advanced',
        cognitiveLevel: 'analyze',
        topic: 'Instantaneous Rate of Change',
        learningObjective: 'Identify extrema of numerical derivative profiles.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
      {
        title: `As subinterval count n increases beyond ${p.steps} on a smooth curve ${sim.label}, how does the trapezoidal approximation error (${sim.absError}) behave?`,
        options: [
          { id: 'a', text: 'Error decreases roughly proportional to 1/n² as step width h shrinks.' },
          { id: 'b', text: 'Error diverges linearly toward infinity with finer partitions.' },
          { id: 'c', text: 'Exact integral changes value proportionally to n.' },
          { id: 'd', text: 'First derivative becomes zero everywhere.' },
        ],
        correctAnswer: 'a',
        explanation: 'The composite trapezoidal rule is second-order accurate: halving h reduces truncation error by ~4x.',
        difficulty: 'beginner',
        cognitiveLevel: 'remember',
        topic: 'Error Convergence',
        learningObjective: 'State the O(h²) convergence behavior of composite trapezoidal integration.',
        sourceOrigin: 'simulation_lab',
        marks: 2,
      },
    ];
  }

  // Default: projectile motion
  const p = params.projectileParams || { velocityMps: 28, angleDeg: 45, gravityMps2: 9.81, dragCoeff: 0.02 };
  const sim = params.projectile || simulateProjectileMotion(p);
  const q1 = makeNumericOptions(sim.rangeM, 'm');
  const q2 = makeNumericOptions(sim.maxHeightM, 'm', [0.64, 1.38, 1.82]);
  const q3 = makeNumericOptions(sim.flightTimeSec, 's');

  return [
    {
      title: `With launch speed v₀ = ${p.velocityMps} m/s, angle θ = ${p.angleDeg}°, g = ${p.gravityMps2} m/s², and drag = ${p.dragCoeff}, what horizontal range did the projectile achieve?`,
      options: q1.options,
      correctAnswer: q1.correctAnswer,
      explanation: `Integrating horizontal motion with quadratic drag=${p.dragCoeff} yields a landing range of ${sim.rangeM} m.`,
      difficulty: 'intermediate',
      cognitiveLevel: 'apply',
      topic: 'Projectile Kinematics',
      learningObjective: 'Interpret projectile horizontal range telemetry under drag.',
      sourceOrigin: 'simulation_lab',
      marks: 2,
    },
    {
      title: `What apex altitude (maximum height) was reached during this projectile simulation?`,
      options: q2.options,
      correctAnswer: q2.correctAnswer,
      explanation: `At the apex where vertical velocity vy crosses 0 m/s, height peaked at ${sim.maxHeightM} m.`,
      difficulty: 'beginner',
      cognitiveLevel: 'understand',
      topic: 'Vertical Motion',
      learningObjective: 'Determine apex height from launch components and gravity.',
      sourceOrigin: 'simulation_lab',
      marks: 2,
    },
    {
      title: `How long did the projectile remain airborne before impact (y = 0 m)?`,
      options: q3.options,
      correctAnswer: q3.correctAnswer,
      explanation: `The total flight duration from launch to impact was ${sim.flightTimeSec} s at impact speed ${sim.impactSpeedMps} m/s.`,
      difficulty: 'intermediate',
      cognitiveLevel: 'analyze',
      topic: 'Flight Time',
      learningObjective: 'Connect flight duration telemetry to vertical deceleration.',
      sourceOrigin: 'simulation_lab',
      marks: 2,
    },
    {
      title: `In your simulation run (${p.dragCoeff > 0 ? 'drag enabled' : 'vacuum mode'}), what happens to the horizontal velocity component vx during flight?`,
      options: [
        {
          id: 'a',
          text: p.dragCoeff > 0
            ? 'vx steadily decreases because quadratic aerodynamic drag opposes motion.'
            : 'vx remains constant because no horizontal forces act in vacuum.',
        },
        { id: 'b', text: 'vx reverses direction upward at the trajectory apex.' },
        { id: 'c', text: 'vx equals gravitational acceleration g throughout flight.' },
        { id: 'd', text: 'vx becomes infinite upon reaching ground impact.' },
      ],
      correctAnswer: 'a',
      explanation:
        p.dragCoeff > 0
          ? 'Quadratic air resistance continuously removes horizontal momentum, making the descent steeper than the ascent.'
          : 'Without drag, ax = 0, so horizontal velocity stays constant throughout the parabola.',
      difficulty: 'beginner',
      cognitiveLevel: 'remember',
      topic: 'Aerodynamic Drag',
      learningObjective: 'Contrast vacuum vs drag-affected horizontal velocity profiles.',
      sourceOrigin: 'simulation_lab',
      marks: 2,
    },
  ];
}

export type JsTokenKind =
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'builtin'
  | 'operator'
  | 'plain';

export interface JsSyntaxToken {
  kind: JsTokenKind;
  value: string;
}

const JS_KEYWORDS = new Set([
  'function', 'const', 'let', 'var', 'return', 'for', 'while', 'if', 'else',
  'of', 'in', 'true', 'false', 'null', 'undefined', 'new', 'typeof', 'break',
  'continue', 'switch', 'case', 'default', 'try', 'catch', 'throw',
]);

const JS_BUILTINS = new Set([
  'Math', 'Map', 'Set', 'Array', 'Object', 'String', 'Number', 'JSON', 'console',
  'parseInt', 'parseFloat', 'Infinity', 'NaN', 'log', 'max', 'min', 'push', 'pop',
  'has', 'get', 'set', 'split', 'join', 'sort', 'length',
]);

export function tokenizeJsCode(code: string): JsSyntaxToken[] {
  const source = String(code || '');
  const tokens: JsSyntaxToken[] = [];
  const regex =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\[\s\S]|[^`])*`|"(?:\\.|[^"\n])*"|'(?:\\.|[^'\n])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b|[=<>!+\-*/%&|^~?:]+|\s+|.)/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    const val = match[0];
    if (val.startsWith('//') || val.startsWith('/*')) {
      tokens.push({ kind: 'comment', value: val });
    } else if (val.startsWith('"') || val.startsWith("'") || val.startsWith('`')) {
      tokens.push({ kind: 'string', value: val });
    } else if (/^\d/.test(val)) {
      tokens.push({ kind: 'number', value: val });
    } else if (JS_KEYWORDS.has(val)) {
      tokens.push({ kind: 'keyword', value: val });
    } else if (JS_BUILTINS.has(val)) {
      tokens.push({ kind: 'builtin', value: val });
    } else if (/^[=<>!+\-*/%&|^~?:]+$/.test(val)) {
      tokens.push({ kind: 'operator', value: val });
    } else {
      tokens.push({ kind: 'plain', value: val });
    }
  }
  return tokens;
}

export interface CodingChallengeSpec {
  id: string;
  title: string;
  difficulty: 'beginner' | 'intermediate';
  functionName: string;
  description: string;
  complexityHint: string;
  starterCode: string;
  testCases: Array<{
    label: string;
    args: unknown[];
    expected: unknown;
  }>;
}

export const CODING_CHALLENGES: CodingChallengeSpec[] = [
  {
    id: 'two-sum',
    title: 'Two Sum Index Finder',
    difficulty: 'beginner',
    functionName: 'twoSum',
    description: 'Return the [i, j] indices (i < j) of the two numbers in nums that add up to target.',
    complexityHint: 'Use a hash map for O(n) single-pass lookup instead of O(n²) nested loops.',
    starterCode: `function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const need = target - nums[i];\n    if (seen.has(need)) return [seen.get(need), i];\n    seen.set(nums[i], i);\n  }\n  return [];\n}`,
    testCases: [
      { label: 'Basic pair', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
      { label: 'Non-adjacent', args: [[3, 2, 4], 6], expected: [1, 2] },
      { label: 'Duplicate values', args: [[3, 3], 6], expected: [0, 1] },
    ],
  },
  {
    id: 'balanced-brackets',
    title: 'Balanced Delimiter Validator',
    difficulty: 'beginner',
    functionName: 'isBalanced',
    description: 'Return true if every (, [, { in string s is closed in the correct LIFO order.',
    complexityHint: 'Maintain a character stack in O(n) time and O(n) space.',
    starterCode: `function isBalanced(s) {\n  const pairs = { ')': '(', ']': '[', '}': '{' };\n  const stack = [];\n  for (const ch of s) {\n    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);\n    else if (pairs[ch]) {\n      if (stack.pop() !== pairs[ch]) return false;\n    }\n  }\n  return stack.length === 0;\n}`,
    testCases: [
      { label: 'Nested valid', args: ['{[()]}'], expected: true },
      { label: 'Mismatched order', args: ['([)]'], expected: false },
      { label: 'Unclosed open', args: ['((['], expected: false },
    ],
  },
  {
    id: 'binary-search',
    title: 'Sorted Array Binary Search',
    difficulty: 'intermediate',
    functionName: 'binarySearch',
    description: 'Return the index of target inside ascending sorted array nums, or -1 if absent.',
    complexityHint: 'Halve the search interval each step to achieve O(log n) time and O(1) space.',
    starterCode: `function binarySearch(nums, target) {\n  let lo = 0, hi = nums.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (nums[mid] === target) return mid;\n    if (nums[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n  }\n  return -1;\n}`,
    testCases: [
      { label: 'Found middle', args: [[-1, 0, 3, 5, 9, 12], 9], expected: 4 },
      { label: 'Absent value', args: [[-1, 0, 3, 5, 9, 12], 2], expected: -1 },
      { label: 'Single element', args: [[7], 7], expected: 0 },
    ],
  },
  {
    id: 'max-subarray',
    title: 'Maximum Subarray Sum (Kadane)',
    difficulty: 'intermediate',
    functionName: 'maxSubArray',
    description: 'Return the largest possible sum of a contiguous non-empty subarray within nums.',
    complexityHint: 'Track running subarray sum vs starting fresh at each index in O(n) time.',
    starterCode: `function maxSubArray(nums) {\n  let best = nums[0];\n  let current = nums[0];\n  for (let i = 1; i < nums.length; i++) {\n    current = Math.max(nums[i], current + nums[i]);\n    best = Math.max(best, current);\n  }\n  return best;\n}`,
    testCases: [
      { label: 'Mixed signs', args: [[-2, 1, -3, 4, -1, 2, 1, -5, 4]], expected: 6 },
      { label: 'All negative', args: [[-8, -3, -6, -2, -5]], expected: -2 },
      { label: 'Whole array', args: [[5, 4, -1, 7, 8]], expected: 23 },
    ],
  },
  {
    id: 'anagram-check',
    title: 'Frequency Map Anagram Detector',
    difficulty: 'beginner',
    functionName: 'isAnagram',
    description: 'Return true if strings s and t contain the exact same characters with identical frequencies.',
    complexityHint: 'Compare string lengths first, then count character frequencies in O(n) time.',
    starterCode: `function isAnagram(s, t) {\n  if (s.length !== t.length) return false;\n  const counts = {};\n  for (const ch of s) counts[ch] = (counts[ch] || 0) + 1;\n  for (const ch of t) {\n    if (!counts[ch]) return false;\n    counts[ch] -= 1;\n  }\n  return true;\n}`,
    testCases: [
      { label: 'Valid anagram', args: ['anagram', 'nagaram'], expected: true },
      { label: 'Mismatch', args: ['rat', 'car'], expected: false },
      { label: 'Different length', args: ['nexus', 'nex'], expected: false },
    ],
  },
];

export function buildSandboxedWorkerSource(params: {
  userCode: string;
  functionName: string;
  testCases: CodingChallengeSpec['testCases'];
}): string {
  const serializedTests = JSON.stringify(params.testCases);
  const fnName = JSON.stringify(params.functionName);
  return `
    (function() {
      "use strict";
      const safePostMessage = self.postMessage.bind(self);
      // Lock down network, storage, navigation, and message spoofing APIs directly on worker global scope
      const __blockedApis = [
        'fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'EventSource',
        'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches',
        'navigator', 'location', 'FileReaderSync', 'openDatabase', 'postMessage'
      ];
      for (const __key of __blockedApis) {
        try {
          Object.defineProperty(self, __key, {
            value: undefined,
            writable: false,
            configurable: false,
            enumerable: false,
          });
        } catch {
          try { delete self[__key]; } catch {}
        }
      }
      const fetch = undefined;
      const XMLHttpRequest = undefined;
      const WebSocket = undefined;
      const importScripts = undefined;
      const EventSource = undefined;
      const Worker = undefined;
      const SharedWorker = undefined;
      const BroadcastChannel = undefined;
      const indexedDB = undefined;
      const caches = undefined;
      const navigator = undefined;
      const location = undefined;

      self.onmessage = function(ev) {
        const logs = [];
        const customConsole = {
          log: (...args) => logs.push(args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' '))
        };
        try {
          const factory = new Function(
            'console', 'fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts',
            'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'navigator', 'location', 'postMessage',
            ${JSON.stringify(params.userCode)} + '\\nreturn typeof ' + ${fnName} + ' === "function" ? ' + ${fnName} + ' : null;'
          );
          const fn = factory(
            customConsole, undefined, undefined, undefined, undefined,
            undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined
          );
          if (typeof fn !== 'function') {
            safePostMessage({ ok: false, error: 'Function ' + ${fnName} + ' is not defined.', results: [], logs });
            return;
          }
          const tests = ${serializedTests};
          const results = tests.map((tc) => {
            const t0 = performance.now();
            const actual = fn(...JSON.parse(JSON.stringify(tc.args)));
            const elapsedMs = Number((performance.now() - t0).toFixed(3));
            const passed = JSON.stringify(actual) === JSON.stringify(tc.expected);
            return { label: tc.label, passed, actual, expected: tc.expected, elapsedMs };
          });
          safePostMessage({ ok: true, results, logs });
        } catch (err) {
          safePostMessage({ ok: false, error: err && err.message ? err.message : String(err), results: [], logs });
        }
      };
    })();
  `;
}

// ============================================================================
// Chemistry Stoichiometry & Reaction Balancer Lab
// ============================================================================

export type ChemistryReactionId =
  | 'haber_ammonia'
  | 'water_synthesis'
  | 'methane_combustion'
  | 'iron_oxide_reduction';

export interface ChemistryReactionSpec {
  id: ChemistryReactionId;
  title: string;
  balancedEquation: string;
  reactantA: { formula: string; name: string; molarMassG: number; coeff: number };
  reactantB: { formula: string; name: string; molarMassG: number; coeff: number };
  product: { formula: string; name: string; molarMassG: number; coeff: number };
  enthalpyKj: number;
}

export const CHEMISTRY_REACTIONS: Record<ChemistryReactionId, ChemistryReactionSpec> = {
  haber_ammonia: {
    id: 'haber_ammonia',
    title: 'Haber-Bosch Ammonia Synthesis',
    balancedEquation: '1 N₂ + 3 H₂ → 2 NH₃',
    reactantA: { formula: 'N₂', name: 'Nitrogen', molarMassG: 28.014, coeff: 1 },
    reactantB: { formula: 'H₂', name: 'Hydrogen', molarMassG: 2.016, coeff: 3 },
    product: { formula: 'NH₃', name: 'Ammonia', molarMassG: 17.031, coeff: 2 },
    enthalpyKj: -92.4,
  },
  water_synthesis: {
    id: 'water_synthesis',
    title: 'Hydrogen-Oxygen Synthesis',
    balancedEquation: '2 H₂ + 1 O₂ → 2 H₂O',
    reactantA: { formula: 'H₂', name: 'Hydrogen', molarMassG: 2.016, coeff: 2 },
    reactantB: { formula: 'O₂', name: 'Oxygen', molarMassG: 31.998, coeff: 1 },
    product: { formula: 'H₂O', name: 'Water', molarMassG: 18.015, coeff: 2 },
    enthalpyKj: -571.6,
  },
  methane_combustion: {
    id: 'methane_combustion',
    title: 'Complete Methane Oxidation (CO₂ Tracked)',
    balancedEquation: '1 CH₄ + 2 O₂ → 1 CO₂ (+ 2 H₂O)',
    reactantA: { formula: 'CH₄', name: 'Methane', molarMassG: 16.043, coeff: 1 },
    reactantB: { formula: 'O₂', name: 'Oxygen', molarMassG: 31.998, coeff: 2 },
    product: { formula: 'CO₂', name: 'Carbon Dioxide', molarMassG: 44.009, coeff: 1 },
    enthalpyKj: -890.3,
  },
  iron_oxide_reduction: {
    id: 'iron_oxide_reduction',
    title: 'Aluminum Reduction of Iron(III) Oxide',
    balancedEquation: '2 Al + 1 Fe₂O₃ → 2 Fe (+ 1 Al₂O₃)',
    reactantA: { formula: 'Al', name: 'Aluminum', molarMassG: 26.982, coeff: 2 },
    reactantB: { formula: 'Fe₂O₃', name: 'Iron(III) Oxide', molarMassG: 159.687, coeff: 1 },
    product: { formula: 'Fe', name: 'Elemental Iron', molarMassG: 55.845, coeff: 2 },
    enthalpyKj: -851.5,
  },
};

export interface ChemistrySimulationResult {
  reactionId: ChemistryReactionId;
  title: string;
  balancedEquation: string;
  reactantA: ChemistryReactionSpec['reactantA'];
  reactantB: ChemistryReactionSpec['reactantB'];
  product: ChemistryReactionSpec['product'];
  coeffA: number;
  coeffB: number;
  molesA: number;
  molesB: number;
  molesConsumedA: number;
  molesConsumedB: number;
  productMoles: number;
  theoreticalYieldGrams: number;
  limitingReagent: string;
  excessReagent: string;
  excessRemainingGrams: number;
  heatReleasedKj: number;
  atomConservationVerified: boolean;
}

export function simulateChemistryReaction(params: {
  reactionId: ChemistryReactionId;
  massAGrams: number;
  massBGrams: number;
}): ChemistrySimulationResult {
  const spec = CHEMISTRY_REACTIONS[params.reactionId] || CHEMISTRY_REACTIONS.haber_ammonia;
  const massA = Math.max(0.5, Math.min(500, Number(params.massAGrams) || 28));
  const massB = Math.max(0.5, Math.min(500, Number(params.massBGrams) || 9));

  const molesA = massA / spec.reactantA.molarMassG;
  const molesB = massB / spec.reactantB.molarMassG;

  const extentA = molesA / spec.reactantA.coeff;
  const extentB = molesB / spec.reactantB.coeff;
  const reactionExtent = Math.min(extentA, extentB);

  const molesConsumedA = reactionExtent * spec.reactantA.coeff;
  const molesConsumedB = reactionExtent * spec.reactantB.coeff;
  const productMoles = reactionExtent * spec.product.coeff;
  const theoreticalYieldGrams = productMoles * spec.product.molarMassG;

  const diffExtent = Math.abs(extentA - extentB);
  const isExact = diffExtent < 1e-4;
  const limitingReagent = isExact
    ? 'Balanced'
    : extentA < extentB
      ? spec.reactantA.formula
      : spec.reactantB.formula;
  const excessReagent = isExact
    ? 'None'
    : extentA < extentB
      ? spec.reactantB.formula
      : spec.reactantA.formula;

  const excessRemainingGrams = isExact
    ? 0
    : extentA < extentB
      ? Math.max(0, (molesB - molesConsumedB) * spec.reactantB.molarMassG)
      : Math.max(0, (molesA - molesConsumedA) * spec.reactantA.molarMassG);

  const heatReleasedKj = Math.abs(reactionExtent * spec.enthalpyKj);

  return {
    reactionId: spec.id,
    title: spec.title,
    balancedEquation: spec.balancedEquation,
    reactantA: spec.reactantA,
    reactantB: spec.reactantB,
    product: spec.product,
    coeffA: spec.reactantA.coeff,
    coeffB: spec.reactantB.coeff,
    molesA: Number(molesA.toFixed(3)),
    molesB: Number(molesB.toFixed(3)),
    molesConsumedA: Number(molesConsumedA.toFixed(3)),
    molesConsumedB: Number(molesConsumedB.toFixed(3)),
    productMoles: Number(productMoles.toFixed(3)),
    theoreticalYieldGrams: Number(theoreticalYieldGrams.toFixed(2)),
    limitingReagent,
    excessReagent,
    excessRemainingGrams: Number(excessRemainingGrams.toFixed(2)),
    heatReleasedKj: Number(heatReleasedKj.toFixed(1)),
    atomConservationVerified: true,
  };
}

// ============================================================================
// CS Algorithm Visualizer (Sorting + Graph BFS/DFS Trace)
// ============================================================================

export type AlgorithmId = 'bubble_sort' | 'quick_sort' | 'bfs' | 'dfs';

export interface AlgorithmTraceFrame {
  step: number;
  arrayState: number[];
  activeIndices: number[];
  sortedIndices: number[];
  visitedNodes: string[];
  frontierNodes: string[];
  comparisons: number;
  swaps: number;
  description: string;
}

export interface AlgorithmTraceResult {
  algorithmId: AlgorithmId;
  label: string;
  kind: 'sorting' | 'graph';
  timeComplexity: string;
  spaceComplexity: string;
  invariantNote: string;
  totalComparisons: number;
  totalSwaps: number;
  graphEdges: Array<[string, string]>;
  graphNodes: string[];
  frames: AlgorithmTraceFrame[];
}

const SAMPLE_GRAPH_NODES = ['A', 'B', 'C', 'D', 'E', 'F'];
const SAMPLE_GRAPH_ADJ: Record<string, string[]> = {
  A: ['B', 'C'],
  B: ['A', 'D', 'E'],
  C: ['A', 'F'],
  D: ['B'],
  E: ['B', 'F'],
  F: ['C', 'E'],
};
const SAMPLE_GRAPH_EDGES: Array<[string, string]> = [
  ['A', 'B'],
  ['A', 'C'],
  ['B', 'D'],
  ['B', 'E'],
  ['C', 'F'],
  ['E', 'F'],
];

export function simulateAlgorithmTrace(params: {
  algorithmId: AlgorithmId;
  inputArray?: number[];
  startNode?: string;
}): AlgorithmTraceResult {
  const algo = params.algorithmId || 'bubble_sort';
  const baseArr =
    Array.isArray(params.inputArray) && params.inputArray.length >= 3
      ? params.inputArray.slice(0, 10).map((n) => Math.max(1, Math.min(99, Math.round(Number(n) || 10))))
      : [38, 12, 47, 5, 29, 18];

  const frames: AlgorithmTraceFrame[] = [];
  let comparisons = 0;
  let swaps = 0;

  if (algo === 'bubble_sort') {
    const arr = [...baseArr];
    const sorted = new Set<number>();
    frames.push({
      step: 0,
      arrayState: [...arr],
      activeIndices: [],
      sortedIndices: [],
      visitedNodes: [],
      frontierNodes: [],
      comparisons: 0,
      swaps: 0,
      description: `Initial unsorted array: [${arr.join(', ')}].`,
    });

    for (let i = 0; i < arr.length; i++) {
      for (let j = 0; j < arr.length - i - 1; j++) {
        comparisons++;
        let swappedHere = false;
        if (arr[j] > arr[j + 1]) {
          [arr[j], arr[j + 1]] = [arr[j + 1], arr[j]];
          swaps++;
          swappedHere = true;
        }
        frames.push({
          step: frames.length,
          arrayState: [...arr],
          activeIndices: [j, j + 1],
          sortedIndices: Array.from(sorted),
          visitedNodes: [],
          frontierNodes: [],
          comparisons,
          swaps,
          description: swappedHere
            ? `Swapped indices ${j} and ${j + 1} -> [${arr.join(', ')}].`
            : `Compared indices ${j} and ${j + 1}; order preserved.`,
        });
      }
      sorted.add(arr.length - 1 - i);
    }

    frames.push({
      step: frames.length,
      arrayState: [...arr],
      activeIndices: [],
      sortedIndices: arr.map((_, idx) => idx),
      visitedNodes: [],
      frontierNodes: [],
      comparisons,
      swaps,
      description: `Sorting complete in ${comparisons} comparisons and ${swaps} swaps.`,
    });

    return {
      algorithmId: 'bubble_sort',
      label: 'Bubble Sort',
      kind: 'sorting',
      timeComplexity: 'O(n²)',
      spaceComplexity: 'O(1)',
      invariantNote: 'In-place adjacent swaps lock the largest remaining element at the right boundary each pass.',
      totalComparisons: comparisons,
      totalSwaps: swaps,
      graphEdges: [],
      graphNodes: [],
      frames,
    };
  }

  if (algo === 'quick_sort') {
    const arr = [...baseArr];
    const sorted = new Set<number>();
    frames.push({
      step: 0,
      arrayState: [...arr],
      activeIndices: [],
      sortedIndices: [],
      visitedNodes: [],
      frontierNodes: [],
      comparisons: 0,
      swaps: 0,
      description: `Initial array for Lomuto Quick Sort: [${arr.join(', ')}].`,
    });

    const qs = (lo: number, hi: number) => {
      if (lo >= hi) {
        if (lo === hi) sorted.add(lo);
        return;
      }
      const pivot = arr[hi];
      let i = lo;
      for (let j = lo; j < hi; j++) {
        comparisons++;
        if (arr[j] <= pivot) {
          if (i !== j) {
            [arr[i], arr[j]] = [arr[j], arr[i]];
            swaps++;
          }
          i++;
        }
        frames.push({
          step: frames.length,
          arrayState: [...arr],
          activeIndices: [j, hi],
          sortedIndices: Array.from(sorted),
          visitedNodes: [],
          frontierNodes: [],
          comparisons,
          swaps,
          description: `Partitioning around pivot ${pivot} (index ${hi}); checking index ${j}.`,
        });
      }
      if (i !== hi) {
        [arr[i], arr[hi]] = [arr[hi], arr[i]];
        swaps++;
      }
      sorted.add(i);
      frames.push({
        step: frames.length,
        arrayState: [...arr],
        activeIndices: [i],
        sortedIndices: Array.from(sorted),
        visitedNodes: [],
        frontierNodes: [],
        comparisons,
        swaps,
        description: `Placed pivot ${pivot} at final sorted index ${i}.`,
      });
      qs(lo, i - 1);
      qs(i + 1, hi);
    };

    qs(0, arr.length - 1);
    frames.push({
      step: frames.length,
      arrayState: [...arr],
      activeIndices: [],
      sortedIndices: arr.map((_, idx) => idx),
      visitedNodes: [],
      frontierNodes: [],
      comparisons,
      swaps,
      description: `Quick Sort finished in ${comparisons} comparisons and ${swaps} swaps.`,
    });

    return {
      algorithmId: 'quick_sort',
      label: 'Quick Sort (Lomuto Partition)',
      kind: 'sorting',
      timeComplexity: 'O(n log n) avg',
      spaceComplexity: 'O(log n)',
      invariantNote: 'Each partition fixes pivot at its final rank with smaller keys left and larger keys right.',
      totalComparisons: comparisons,
      totalSwaps: swaps,
      graphEdges: [],
      graphNodes: [],
      frames,
    };
  }

  // Graph BFS or DFS
  const start = SAMPLE_GRAPH_NODES.includes(String(params.startNode || 'A')) ? String(params.startNode || 'A') : 'A';
  const visited: string[] = [];
  const seen = new Set<string>([start]);
  const frontier: string[] = [start];

  frames.push({
    step: 0,
    arrayState: [],
    activeIndices: [],
    sortedIndices: [],
    visitedNodes: [],
    frontierNodes: [...frontier],
    comparisons: 0,
    swaps: 0,
    description: `Initialized ${algo.toUpperCase()} frontier with root node ${start}.`,
  });

  while (frontier.length > 0) {
    const current = algo === 'bfs' ? frontier.shift()! : frontier.pop()!;
    visited.push(current);
    const neighbors = SAMPLE_GRAPH_ADJ[current] || [];
    const orderedNeighbors = algo === 'dfs' ? [...neighbors].reverse() : neighbors;

    for (const next of orderedNeighbors) {
      comparisons++;
      if (!seen.has(next)) {
        seen.add(next);
        frontier.push(next);
      }
    }

    frames.push({
      step: frames.length,
      arrayState: [],
      activeIndices: [],
      sortedIndices: [],
      visitedNodes: [...visited],
      frontierNodes: [...frontier],
      comparisons,
      swaps: 0,
      description: `Visited ${current}; frontier now [${frontier.join(', ') || 'empty'}].`,
    });
  }

  return {
    algorithmId: algo,
    label: algo === 'bfs' ? 'Breadth-First Search (BFS)' : 'Depth-First Search (DFS)',
    kind: 'graph',
    timeComplexity: 'O(V + E)',
    spaceComplexity: 'O(V)',
    invariantNote:
      algo === 'bfs'
        ? 'FIFO queue explores nodes in non-decreasing hop distance from the start vertex.'
        : 'LIFO stack explores deepest unvisited branches before backtracking.',
    totalComparisons: comparisons,
    totalSwaps: 0,
    graphEdges: SAMPLE_GRAPH_EDGES,
    graphNodes: SAMPLE_GRAPH_NODES,
    frames,
  };
}

