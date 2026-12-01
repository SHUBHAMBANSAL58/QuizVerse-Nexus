export type HolodeckPresetId =
  | 'binary_search'
  | 'database_index'
  | 'physics_lab'
  | 'recursion_tree'
  | 'solar_system';

export interface HolodeckParameterSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit: string;
}

export interface HolodeckNodeSpec {
  id: string;
  label: string;
  shape: 'box' | 'sphere' | 'cylinder' | 'torus' | 'cone';
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  color: string;
  active?: boolean;
  visited?: boolean;
  target?: boolean;
  orbitRadius?: number;
  orbitSpeed?: number;
  metalness?: number;
  roughness?: number;
}

export interface HolodeckEdgeSpec {
  fromId: string;
  toId: string;
  color: string;
}

export interface HolodeckCheckpoint {
  stepIndex: number;
  question: string;
  expectedInsight: string;
}

export interface HolodeckSceneConfig {
  presetId: HolodeckPresetId;
  title: string;
  subtitle: string;
  prompt: string;
  backgroundHex: string;
  cameraPreset: {
    position: [number, number, number];
    target: [number, number, number];
  };
  parameters: HolodeckParameterSpec[];
  totalSteps: number;
  explanationSummary: string;
  checkpoints: HolodeckCheckpoint[];
}

export interface HolodeckEvaluatedFrame {
  stepIndex: number;
  stepTitle: string;
  stepExplanation: string;
  nodes: HolodeckNodeSpec[];
  edges: HolodeckEdgeSpec[];
  metrics: Array<{ label: string; value: string }>;
}

export const HOLODECK_PRESET_PROMPTS: Array<{
  presetId: HolodeckPresetId;
  label: string;
  samplePrompt: string;
}> = [
  {
    presetId: 'binary_search',
    label: 'Binary Search',
    samplePrompt: 'Create a visualization of binary search',
  },
  {
    presetId: 'database_index',
    label: 'Database B-Tree Index',
    samplePrompt: 'Show how a database index works',
  },
  {
    presetId: 'physics_lab',
    label: '3D Physics Experiment',
    samplePrompt: 'Build a 3D physics experiment',
  },
  {
    presetId: 'recursion_tree',
    label: 'Recursion Call Stack',
    samplePrompt: 'Visualize recursion',
  },
  {
    presetId: 'solar_system',
    label: 'Solar System Orbits',
    samplePrompt: 'Create an interactive solar-system learning environment',
  },
];

export function detectHolodeckPresetFromPrompt(prompt: string): HolodeckPresetId {
  const lower = String(prompt || '').toLowerCase();
  if (/\b(database|index|b-?tree|btree|sql\s+lookup)\b/.test(lower)) return 'database_index';
  if (/\b(solar|planet|orbit|gravity\s+well|kepler|astronomy)\b/.test(lower)) return 'solar_system';
  if (/\b(recurs\w*|fibonacci|call\s+stack|tree\s+traversal|divide\s+and\s+conquer)\b/.test(lower)) return 'recursion_tree';
  if (/\b(physics|projectile|pendulum|gravity|kinematics|force|trajectory)\b/.test(lower)) return 'physics_lab';
  return 'binary_search';
}

export function compileHolodeckSceneFromPrompt(
  prompt: string,
  overrides?: { presetId?: HolodeckPresetId; paramValues?: Record<string, number> },
): HolodeckSceneConfig {
  const cleanPrompt = String(prompt || '').trim() || 'Create a visualization of binary search';
  const presetId = overrides?.presetId || detectHolodeckPresetFromPrompt(cleanPrompt);
  const p = overrides?.paramValues || {};

  switch (presetId) {
    case 'database_index':
      return {
        presetId,
        title: 'Database B-Tree Index Lookup',
        subtitle: 'Balanced Page Traversal · O(log_B N)',
        prompt: cleanPrompt,
        backgroundHex: '#070C18',
        cameraPreset: { position: [0, 3.2, 9.5], target: [0, 0.2, 0] },
        parameters: [
          {
            key: 'searchKey',
            label: 'Target Key ID',
            min: 10,
            max: 95,
            step: 5,
            value: Math.min(95, Math.max(10, Number(p.searchKey ?? 65))),
            unit: '',
          },
          {
            key: 'branchFactor',
            label: 'Page Fan-Out',
            min: 2,
            max: 4,
            step: 1,
            value: Math.min(4, Math.max(2, Number(p.branchFactor ?? 3))),
            unit: 'ways',
          },
        ],
        totalSteps: 4,
        explanationSummary:
          'A B-Tree index narrows millions of rows down to 3–4 disk page reads by comparing split keys at each internal node.',
        checkpoints: [
          {
            stepIndex: 1,
            question: 'Why does the engine inspect only one child branch after reading the root page?',
            expectedInsight: 'Root separator keys partition key ranges cleanly in sorted order.',
          },
          {
            stepIndex: 3,
            question: 'What happens once the search reaches a leaf page?',
            expectedInsight: 'Leaf pages contain ordered record pointers (RIDs) pointing directly to table heap rows.',
          },
        ],
      };

    case 'physics_lab':
      return {
        presetId,
        title: '3D Ballistic Trajectory & Gravity Field',
        subtitle: 'Parametric Kinematics · v0 & Launch Angle',
        prompt: cleanPrompt,
        backgroundHex: '#070C18',
        cameraPreset: { position: [0, 3.8, 10.5], target: [0, 1.0, 0] },
        parameters: [
          {
            key: 'velocity',
            label: 'Launch Speed (v0)',
            min: 8,
            max: 30,
            step: 1,
            value: Math.min(30, Math.max(8, Number(p.velocity ?? 18))),
            unit: 'm/s',
          },
          {
            key: 'angleDeg',
            label: 'Launch Angle',
            min: 15,
            max: 75,
            step: 5,
            value: Math.min(75, Math.max(15, Number(p.angleDeg ?? 45))),
            unit: 'deg',
          },
          {
            key: 'gravity',
            label: 'Gravity (g)',
            min: 1.6,
            max: 15,
            step: 0.2,
            value: Math.min(15, Math.max(1.6, Number(p.gravity ?? 9.8))),
            unit: 'm/s²',
          },
        ],
        totalSteps: 8,
        explanationSummary:
          'Horizontal velocity remains constant under zero air drag while vertical motion decelerates at -g per second.',
        checkpoints: [
          {
            stepIndex: 4,
            question: 'What is the vertical velocity component vy at the trajectory apex?',
            expectedInsight: 'At maximum height, vy crosses 0 m/s while vx remains v0 * cos(theta).',
          },
        ],
      };

    case 'recursion_tree':
      return {
        presetId,
        title: 'Recursion Call-Stack Tree',
        subtitle: 'Fibonacci(n) Subproblem Expansion & Unwinding',
        prompt: cleanPrompt,
        backgroundHex: '#070C18',
        cameraPreset: { position: [0, 2.8, 9.2], target: [0, 0.4, 0] },
        parameters: [
          {
            key: 'nValue',
            label: 'Input n',
            min: 3,
            max: 5,
            step: 1,
            value: Math.min(5, Math.max(3, Number(p.nValue ?? 4))),
            unit: '',
          },
        ],
        totalSteps: 6,
        explanationSummary:
          'Recursive functions allocate stack frames down to base cases (n <= 1), then return partial values back up the tree.',
        checkpoints: [
          {
            stepIndex: 2,
            question: 'Why do identical branches like Fib(2) repeat without memoization?',
            expectedInsight: 'Overlapping subproblems are recomputed independently unless cached.',
          },
        ],
      };

    case 'solar_system':
      return {
        presetId,
        title: 'Interactive Solar System Mechanics',
        subtitle: 'Keplerian Orbital Velocities & Heliocentric Radii',
        prompt: cleanPrompt,
        backgroundHex: '#040814',
        cameraPreset: { position: [0, 5.8, 9.8], target: [0, 0, 0] },
        parameters: [
          {
            key: 'orbitalSpeed',
            label: 'Time Scale',
            min: 0.5,
            max: 3.0,
            step: 0.25,
            value: Math.min(3, Math.max(0.5, Number(p.orbitalSpeed ?? 1.0))),
            unit: 'x',
          },
          {
            key: 'eccentricity',
            label: 'Elliptical Stretch',
            min: 0,
            max: 0.35,
            step: 0.05,
            value: Math.min(0.35, Math.max(0, Number(p.eccentricity ?? 0.1))),
            unit: 'e',
          },
        ],
        totalSteps: 8,
        explanationSummary:
          'Inner planets sweep equal areas with shorter periods and higher tangential speeds per Kepler’s Third Law (T² proportional to a³).',
        checkpoints: [
          {
            stepIndex: 3,
            question: 'Which planet exhibits the shortest orbital period and fastest angular speed?',
            expectedInsight: 'The innermost orbit (Mercury) moves fastest because gravitational acceleration decays with r².',
          },
        ],
      };

    case 'binary_search':
    default:
      return {
        presetId: 'binary_search',
        title: 'Binary Search Space Halving',
        subtitle: 'Sorted Array Partitioning · O(log2 N)',
        prompt: cleanPrompt,
        backgroundHex: '#070C18',
        cameraPreset: { position: [0, 2.2, 8.8], target: [0, 0.4, 0] },
        parameters: [
          {
            key: 'arrayLen',
            label: 'Array Size',
            min: 7,
            max: 15,
            step: 2,
            value: Math.min(15, Math.max(7, Number(p.arrayLen ?? 9))),
            unit: 'items',
          },
          {
            key: 'targetIndex',
            label: 'Target Position',
            min: 0,
            max: 8,
            step: 1,
            value: Math.min(8, Math.max(0, Number(p.targetIndex ?? 6))),
            unit: 'idx',
          },
        ],
        totalSteps: 5,
        explanationSummary:
          'Each probe evaluates the midpoint and discards half of the remaining candidate interval.',
        checkpoints: [
          {
            stepIndex: 1,
            question: 'After comparing target against mid, how many elements remain active?',
            expectedInsight: 'At most floor(N / 2) elements stay inside [low, high].',
          },
        ],
      };
  }
}

export function evaluateHolodeckStepState(
  config: HolodeckSceneConfig,
  rawStepIndex: number,
  paramMap?: Record<string, number>,
): HolodeckEvaluatedFrame {
  const params: Record<string, number> = {};
  for (const p of config.parameters) {
    params[p.key] = paramMap && typeof paramMap[p.key] === 'number' ? paramMap[p.key] : p.value;
  }
  const stepIndex = Math.max(0, Math.min(config.totalSteps - 1, Math.floor(rawStepIndex)));
  const nodes: HolodeckNodeSpec[] = [];
  const edges: HolodeckEdgeSpec[] = [];

  if (config.presetId === 'binary_search') {
    const n = Math.max(7, Math.min(15, Math.round(params.arrayLen ?? 9)));
    const targetIdx = Math.max(0, Math.min(n - 1, Math.round(params.targetIndex ?? Math.floor(n * 0.7))));
    let low = 0;
    let high = n - 1;
    let mid = Math.floor((low + high) / 2);
    let found = false;

    for (let s = 0; s <= stepIndex; s++) {
      if (low <= high) {
        mid = Math.floor((low + high) / 2);
        if (s < stepIndex) {
          if (mid === targetIdx) {
            found = true;
            break;
          } else if (mid < targetIdx) {
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        } else if (mid === targetIdx) {
          found = true;
        }
      }
    }

    const spacing = 0.85;
    const startX = -((n - 1) * spacing) / 2;
    for (let i = 0; i < n; i++) {
      const val = (i + 1) * 8;
      const inRange = i >= low && i <= high;
      const isMid = i === mid;
      const isTarget = i === targetIdx;
      nodes.push({
        id: `bs-${i}`,
        label: String(val),
        shape: 'box',
        x: startX + i * spacing,
        y: isMid ? 0.85 : inRange ? 0.35 : -0.1,
        z: 0,
        scaleX: 0.62,
        scaleY: 0.55 + (i / n) * 1.4,
        scaleZ: 0.62,
        color: isMid && found ? '#10B981' : isMid ? '#F59E0B' : isTarget ? '#38BDF8' : inRange ? '#3B82F6' : '#334155',
        active: isMid,
        visited: !inRange,
        target: isTarget,
        metalness: 0.45,
        roughness: 0.25,
      });
    }

    return {
      stepIndex,
      stepTitle: found
        ? `Target Found at Index ${mid}`
        : `Probe Midpoint idx=${mid} inside [${low}, ${high}]`,
      stepExplanation: found
        ? `Midpoint element ${(mid + 1) * 8} matches the target index ${targetIdx}. Search terminates in ${stepIndex + 1} comparison(s).`
        : `Comparing target (${(targetIdx + 1) * 8}) vs mid (${(mid + 1) * 8}): narrowing interval to ${mid < targetIdx ? `[${mid + 1}, ${high}]` : `[${low}, ${mid - 1}]`}.`,
      nodes,
      edges,
      metrics: [
        { label: 'Active Window', value: `[${low}..${high}]` },
        { label: 'Midpoint', value: `idx ${mid} (${(mid + 1) * 8})` },
        { label: 'Target', value: `idx ${targetIdx} (${(targetIdx + 1) * 8})` },
        { label: 'Comparisons', value: String(stepIndex + 1) },
      ],
    };
  }

  if (config.presetId === 'database_index') {
    const key = Math.round(params.searchKey ?? 65);
    const branch = key < 35 ? 0 : key < 70 ? 1 : 2;
    const leafSlot = key < 20 ? 'leaf-0' : key < 35 ? 'leaf-1' : key < 55 ? 'leaf-2' : key < 70 ? 'leaf-3' : 'leaf-4';

    const treeNodes: Array<{ id: string; label: string; x: number; y: number; tier: number }> = [
      { id: 'root', label: 'Root [35 | 70]', x: 0, y: 2.1, tier: 0 },
      { id: 'int-0', label: 'Page A (<35)', x: -3.0, y: 0.5, tier: 1 },
      { id: 'int-1', label: 'Page B (35..69)', x: 0, y: 0.5, tier: 1 },
      { id: 'int-2', label: 'Page C (>=70)', x: 3.0, y: 0.5, tier: 1 },
      { id: 'leaf-0', label: '10..19', x: -3.8, y: -1.2, tier: 2 },
      { id: 'leaf-1', label: '20..34', x: -2.1, y: -1.2, tier: 2 },
      { id: 'leaf-2', label: '35..54', x: -0.6, y: -1.2, tier: 2 },
      { id: 'leaf-3', label: '55..69', x: 0.9, y: -1.2, tier: 2 },
      { id: 'leaf-4', label: '70..95', x: 3.0, y: -1.2, tier: 2 },
    ];
    const activeInt = `int-${branch}`;

    for (const tn of treeNodes) {
      const isActive =
        (stepIndex === 0 && tn.id === 'root') ||
        (stepIndex === 1 && tn.id === activeInt) ||
        (stepIndex >= 2 && tn.id === leafSlot) ||
        (stepIndex === 3 && tn.id === 'root');
      const isVisited =
        tn.id === 'root' ||
        (stepIndex >= 1 && tn.id === activeInt) ||
        (stepIndex >= 2 && tn.id === leafSlot);
      nodes.push({
        id: tn.id,
        label: tn.label,
        shape: tn.tier === 2 ? 'cylinder' : 'box',
        x: tn.x,
        y: tn.y,
        z: 0,
        scaleX: tn.tier === 0 ? 2.1 : 1.3,
        scaleY: 0.65,
        scaleZ: 0.75,
        color: tn.id === leafSlot && stepIndex >= 2 ? '#10B981' : isActive ? '#F59E0B' : isVisited ? '#3B82F6' : '#1E293B',
        active: isActive,
        visited: isVisited,
      });
    }

    const linkPairs: Array<[string, string]> = [
      ['root', 'int-0'],
      ['root', 'int-1'],
      ['root', 'int-2'],
      ['int-0', 'leaf-0'],
      ['int-0', 'leaf-1'],
      ['int-1', 'leaf-2'],
      ['int-1', 'leaf-3'],
      ['int-2', 'leaf-4'],
    ];
    for (const [f, t] of linkPairs) {
      const hot = (f === 'root' && t === activeInt && stepIndex >= 1) || (f === activeInt && t === leafSlot && stepIndex >= 2);
      edges.push({ fromId: f, toId: t, color: hot ? '#38BDF8' : '#334155' });
    }

    return {
      stepIndex,
      stepTitle:
        stepIndex === 0
          ? `1. Inspect Root Separators [35 | 70]`
          : stepIndex === 1
            ? `2. Descend to ${activeInt === 'int-0' ? 'Page A (<35)' : activeInt === 'int-1' ? 'Page B (35..69)' : 'Page C (>=70)'}`
            : stepIndex === 2
              ? `3. Locate Leaf Page (${leafSlot}) for Key ${key}`
              : `4. Fetch Heap Row via RID Pointer (3 Page Reads)`,
      stepExplanation:
        stepIndex >= 2
          ? `Key ${key} resolves to leaf ${leafSlot} in 3 balanced B-Tree hops without full table scan.`
          : `Comparing key ${key} against B-Tree separator boundaries routes traversal down one deterministic pointer.`,
      nodes,
      edges,
      metrics: [
        { label: 'Lookup Key', value: String(key) },
        { label: 'Pages Read', value: String(Math.min(3, stepIndex + 1)) },
        { label: 'Fan-Out', value: String(Math.round(params.branchFactor ?? 3)) },
        { label: 'Complexity', value: 'O(log_B N)' },
      ],
    };
  }

  if (config.presetId === 'physics_lab') {
    const v0 = Number(params.velocity ?? 18);
    const angleDeg = Number(params.angleDeg ?? 45);
    const g = Number(params.gravity ?? 9.8);
    const rad = (angleDeg * Math.PI) / 180;
    const vx = v0 * Math.cos(rad);
    const vy0 = v0 * Math.sin(rad);
    const flightTime = (2 * vy0) / g;
    const maxRange = vx * flightTime;
    const maxHeight = (vy0 * vy0) / (2 * g);
    const tCurrent = (stepIndex / Math.max(1, config.totalSteps - 1)) * flightTime;
    const scaleX = 8.0 / Math.max(1, maxRange);
    const scaleY = 4.2 / Math.max(1, maxHeight);

    for (let i = 0; i < config.totalSteps; i++) {
      const ti = (i / Math.max(1, config.totalSteps - 1)) * flightTime;
      const px = -4.0 + vx * ti * scaleX;
      const py = -1.2 + Math.max(0, vy0 * ti - 0.5 * g * ti * ti) * scaleY;
      const isCurrent = i === stepIndex;
      nodes.push({
        id: `traj-${i}`,
        label: isCurrent ? `t=${tCurrent.toFixed(2)}s` : `${i}`,
        shape: 'sphere',
        x: px,
        y: py,
        z: 0,
        scaleX: isCurrent ? 0.55 : 0.22,
        scaleY: isCurrent ? 0.55 : 0.22,
        scaleZ: isCurrent ? 0.55 : 0.22,
        color: isCurrent ? '#F59E0B' : i < stepIndex ? '#38BDF8' : '#334155',
        active: isCurrent,
        visited: i <= stepIndex,
      });
    }

    const curX = vx * tCurrent;
    const curY = Math.max(0, vy0 * tCurrent - 0.5 * g * tCurrent * tCurrent);
    return {
      stepIndex,
      stepTitle: `Projectile Frame t = ${tCurrent.toFixed(2)} s`,
      stepExplanation: `Horizontal displacement x=${curX.toFixed(1)}m, altitude y=${curY.toFixed(1)}m (vy=${(vy0 - g * tCurrent).toFixed(1)} m/s).`,
      nodes,
      edges,
      metrics: [
        { label: 'Time t', value: `${tCurrent.toFixed(2)} s` },
        { label: 'Altitude y', value: `${curY.toFixed(2)} m` },
        { label: 'Range Total', value: `${maxRange.toFixed(1)} m` },
        { label: 'Apex Height', value: `${maxHeight.toFixed(1)} m` },
      ],
    };
  }

  if (config.presetId === 'recursion_tree') {
    const nVal = Math.round(params.nValue ?? 4);
    const treeDefs: Array<{ id: string; label: string; x: number; y: number; parent?: string; order: number }> = [
      { id: 'f4', label: `fib(${nVal})`, x: 0, y: 2.2, order: 0 },
      { id: 'f3', label: `fib(${nVal - 1})`, x: -2.2, y: 0.7, parent: 'f4', order: 1 },
      { id: 'f2r', label: `fib(${nVal - 2})`, x: 2.2, y: 0.7, parent: 'f4', order: 4 },
      { id: 'f2l', label: `fib(${Math.max(1, nVal - 2)})`, x: -3.2, y: -0.9, parent: 'f3', order: 2 },
      { id: 'f1l', label: `fib(${Math.max(0, nVal - 3)})`, x: -1.2, y: -0.9, parent: 'f3', order: 3 },
      { id: 'f1r', label: `fib(1)`, x: 1.3, y: -0.9, parent: 'f2r', order: 5 },
      { id: 'f0r', label: `fib(0)`, x: 3.1, y: -0.9, parent: 'f2r', order: 5 },
    ];
    for (const td of treeDefs) {
      const visited = td.order <= stepIndex;
      const active = td.order === stepIndex;
      nodes.push({
        id: td.id,
        label: td.label,
        shape: td.order >= 3 ? 'sphere' : 'box',
        x: td.x,
        y: td.y,
        z: 0,
        scaleX: 0.95,
        scaleY: 0.55,
        scaleZ: 0.55,
        color: active ? '#F59E0B' : visited ? '#38BDF8' : '#1E293B',
        active,
        visited,
      });
      if (td.parent) {
        edges.push({ fromId: td.parent, toId: td.id, color: visited ? '#38BDF8' : '#334155' });
      }
    }
    return {
      stepIndex,
      stepTitle: `Call Stack Frame #${stepIndex + 1}`,
      stepExplanation:
        stepIndex >= 4
          ? 'Right subtree unwinds and combines returned base-case results back to root.'
          : 'Expanding left-most recursive call down toward base cases.',
      nodes,
      edges,
      metrics: [
        { label: 'Root Call', value: `fib(${nVal})` },
        { label: 'Active Depth', value: String(Math.min(3, stepIndex + 1)) },
        { label: 'Stack Frames', value: String(Math.min(7, stepIndex + 2)) },
        { label: 'State', value: stepIndex >= 5 ? 'Returning' : 'Expanding' },
      ],
    };
  }

  // Solar system orbital mechanics
  const speed = Number(params.orbitalSpeed ?? 1.0);
  const ecc = Number(params.eccentricity ?? 0.1);
  const t = stepIndex * 0.65 * speed;
  nodes.push({
    id: 'sun',
    label: 'Sol Core',
    shape: 'sphere',
    x: 0,
    y: 0,
    z: 0,
    scaleX: 1.05,
    scaleY: 1.05,
    scaleZ: 1.05,
    color: '#FBBF24',
    active: true,
    roughness: 0.25,
    metalness: 0.2,
  });

  const planets = [
    { id: 'mercury', label: 'Mercury', r: 1.6, size: 0.24, omega: 2.2, color: '#94A3B8' },
    { id: 'venus', label: 'Venus', r: 2.3, size: 0.34, omega: 1.5, color: '#F59E0B' },
    { id: 'earth', label: 'Earth', r: 3.1, size: 0.38, omega: 1.0, color: '#38BDF8' },
    { id: 'mars', label: 'Mars', r: 3.9, size: 0.31, omega: 0.72, color: '#EF4444' },
  ];
  for (const pl of planets) {
    const a = pl.omega * t;
    const x = Math.cos(a) * pl.r * (1 + ecc);
    const z = Math.sin(a) * pl.r * (1 - ecc);
    nodes.push({
      id: pl.id,
      label: pl.label,
      shape: 'sphere',
      x,
      y: 0,
      z,
      scaleX: pl.size,
      scaleY: pl.size,
      scaleZ: pl.size,
      color: pl.color,
      orbitRadius: pl.r,
      orbitSpeed: pl.omega,
      visited: true,
    });
  }

  return {
    stepIndex,
    stepTitle: `Orbital Phase t = ${t.toFixed(2)} rad`,
    stepExplanation: `Inner orbits sweep larger angular arcs per unit time under inverse-square solar gravitation (eccentricity e=${ecc.toFixed(2)}).`,
    nodes,
    edges,
    metrics: [
      { label: 'Time Scale', value: `${speed.toFixed(2)}x` },
      { label: 'Eccentricity', value: ecc.toFixed(2) },
      { label: 'Bodies', value: '5 (Sun + 4)' },
      { label: 'Earth Angle', value: `${Math.round(((t * 180) / Math.PI) % 360)}°` },
    ],
  };
}
