import type { OmniverseWorldSchema } from './omniverseWorldEngine';

export type CharacterInteractionStyle =
  | 'explain'
  | 'challenge'
  | 'mock_interview'
  | 'oral_exam'
  | 'structured_debate';

export type AvatarExpression = 'neutral' | 'explaining' | 'challenging' | 'impressed';

export interface OmniverseCharacterSpec {
  id: string;
  name: string;
  title: string;
  personality: string;
  specialization: string;
  knowledgeBoundaries: string[];
  voiceName: 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
  allowedActions: string[];
  accentHex: string;
  learningObjectives: string[];
  rubricCriteria: Array<{ criterion: string; weightPct: number; keywords: string[] }>;
}

export const OMNIVERSE_CHARACTERS: OmniverseCharacterSpec[] = [
  {
    id: 'char-ada-kernel',
    name: 'Dr. Ada Mercer',
    title: 'Kernel & Systems Architect',
    personality: 'Methodical, curious, sharp on systems invariants and hardware/OS boundaries.',
    specialization: 'Operating Systems, Virtual Memory, Concurrency & CPU Pipelines',
    knowledgeBoundaries: [
      'Responds strictly from supplied scene object states and verified systems fundamentals.',
      'Never fabricates telemetry for external hardware not present in the active scene.',
    ],
    voiceName: 'Kore',
    allowedActions: ['explain_object', 'ask_question', 'oral_exam', 'mock_interview', 'handoff_character'],
    accentHex: '#38BDF8',
    learningObjectives: [
      'Distinguish kernel mode vs user mode execution.',
      'Explain virtual memory paging and scheduler fairness.',
    ],
    rubricCriteria: [
      { criterion: 'Isolation & Privilege Boundaries', weightPct: 40, keywords: ['ring', 'kernel', 'syscall', 'trap', 'isolation'] },
      { criterion: 'Resource Scheduling & Memory', weightPct: 35, keywords: ['scheduler', 'page', 'tlb', 'thread', 'process', 'context'] },
      { criterion: 'Causal Clarity', weightPct: 25, keywords: ['because', 'therefore', 'when', 'prevents', 'ensures'] },
    ],
  },
  {
    id: 'char-kaelen-proof',
    name: 'Prof. Kaelen Voss',
    title: 'Distributed Systems & Formal Proof Mentor',
    personality: 'Socratic, rigorous, challenges vague claims and insists on counterexamples or invariants.',
    specialization: 'Consensus Protocols, Formal Proofs & Algorithm Complexity',
    knowledgeBoundaries: [
      'Separates formally verified checks from informal intuition.',
      'Refuses to mark consensus agreement as proof without deterministic verification.',
    ],
    voiceName: 'Charon',
    allowedActions: ['challenge_claim', 'structured_debate', 'oral_exam', 'handoff_character'],
    accentHex: '#A855F7',
    learningObjectives: [
      'Reason about network partitions, quorums, and algorithmic lower bounds.',
    ],
    rubricCriteria: [
      { criterion: 'Formal Invariant Precision', weightPct: 45, keywords: ['quorum', 'invariant', 'consensus', 'complexity', 'bound', 'proof'] },
      { criterion: 'Failure Mode Analysis', weightPct: 35, keywords: ['partition', 'latency', 'fault', 'counterexample', 'edge'] },
      { criterion: 'Reasoning Structure', weightPct: 20, keywords: ['if', 'then', 'implies', 'therefore'] },
    ],
  },
  {
    id: 'char-aria-robotics',
    name: 'Aria Lin',
    title: 'Physical AI & Kinematics Coach',
    personality: 'Hands-on, encouraging, thinks in coordinate frames, torques, and safety envelopes.',
    specialization: 'Robotics Kinematics, Sensor Simulation & Control Loops',
    knowledgeBoundaries: [
      'Simulation kinematics remain educational approximations isolated from physical actuators.',
    ],
    voiceName: 'Zephyr',
    allowedActions: ['explain_object', 'challenge_claim', 'mock_interview', 'handoff_character'],
    accentHex: '#10B981',
    learningObjectives: [
      'Compute forward kinematics end-effector positions and collision clearance.',
    ],
    rubricCriteria: [
      { criterion: 'Kinematics & Coordinate Frames', weightPct: 45, keywords: ['angle', 'joint', 'torque', 'trajectory', 'effector', 'frame'] },
      { criterion: 'Safety & Sensor Grounding', weightPct: 35, keywords: ['collision', 'sensor', 'lidar', 'obstacle', 'limit'] },
      { criterion: 'Quantitative Justification', weightPct: 20, keywords: ['cos', 'sin', 'distance', 'radian', 'degree'] },
    ],
  },
  {
    id: 'char-soren-cyber',
    name: 'Commander Soren',
    title: 'Cybersecurity Incident Lead',
    personality: 'Calm under pressure, concise, focused on attack surface minimization and telemetry proof.',
    specialization: 'Zero-Trust Defense, SSRF Mitigation & Incident Triage',
    knowledgeBoundaries: [
      'Assesses only declared topology nodes and sandboxed logs; never probes real external networks.',
    ],
    voiceName: 'Fenrir',
    allowedActions: ['structured_debate', 'mock_interview', 'oral_exam', 'handoff_character'],
    accentHex: '#EF4444',
    learningObjectives: [
      'Detect lateral movement risk and validate least-privilege defense controls.',
    ],
    rubricCriteria: [
      { criterion: 'Threat & Boundary Identification', weightPct: 45, keywords: ['ssrf', 'auth', 'token', 'boundary', 'perimeter', 'privilege'] },
      { criterion: 'Containment & Verification', weightPct: 35, keywords: ['revoke', 'audit', 'log', 'isolate', 'validate'] },
      { criterion: 'Operational Conciseness', weightPct: 20, keywords: ['first', 'block', 'verify', 'mitigate'] },
    ],
  },
];

export const AVATAR_PROVIDER_COMPARISON = [
  {
    provider: 'Local Three.js Holographic Rig (Built-in Default)',
    latencyMs: '< 16 ms',
    operatingCost: '$0 / session (client GPU/CPU)',
    privacy: '100% local rendering; zero biometric stream leaves browser',
    tradeoff: 'Stylized geometric rig rather than photorealistic human video.',
  },
  {
    provider: 'Remote Streaming Avatar-Video Gateway (Optional External)',
    latencyMs: '180–650 ms (WebRTC roundtrip)',
    operatingCost: '$0.04–$0.15 / active minute',
    privacy: 'Requires external media relay and user audio forwarding consent.',
    tradeoff: 'Higher operational cost & network dependency; not bundled without API credentials.',
  },
];

export function buildSceneContextForCharacter(
  world: OmniverseWorldSchema | null,
  selectedObjectId: string | null,
): {
  sceneTitle: string;
  selectedObjectName: string | null;
  availableObjectNames: string[];
  stateSummary: string;
} {
  if (!world) {
    return {
      sceneTitle: 'Standalone Study Session',
      selectedObjectName: null,
      availableObjectNames: [],
      stateSummary: 'No active 3D scene loaded; character relies strictly on declared curriculum objectives.',
    };
  }
  const selected = world.objects.find((o) => o.id === selectedObjectId) || world.objects[0] || null;
  return {
    sceneTitle: world.title,
    selectedObjectName: selected ? selected.name : null,
    availableObjectNames: world.objects.map((o) => o.name),
    stateSummary: selected
      ? `Active object "${selected.name}" (${selected.type}): ${JSON.stringify(selected.state)}`
      : `Scene "${world.title}" contains ${world.objects.length} interactive components.`,
  };
}

export function evaluateCharacterInteractionTurn(params: {
  characterId: string;
  style: CharacterInteractionStyle;
  learnerResponse: string;
  world: OmniverseWorldSchema | null;
  selectedObjectId: string | null;
}): {
  character: OmniverseCharacterSpec;
  expression: AvatarExpression;
  reply: string;
  rubricScore: number;
  breakdown: Array<{ criterion: string; scorePct: number; matchedKeywords: string[] }>;
  suggestedHandoffId: string | null;
  sceneContextUsed: string;
} {
  const character = OMNIVERSE_CHARACTERS.find((c) => c.id === params.characterId) || OMNIVERSE_CHARACTERS[0];
  const sceneCtx = buildSceneContextForCharacter(params.world, params.selectedObjectId);
  const lower = String(params.learnerResponse || '').toLowerCase();

  const breakdown = character.rubricCriteria.map((rc) => {
    const matched = rc.keywords.filter((kw) => lower.includes(kw));
    const ratio = rc.keywords.length > 0 ? Math.min(1, matched.length / Math.max(2, Math.ceil(rc.keywords.length * 0.5))) : 0;
    return {
      criterion: rc.criterion,
      scorePct: Math.round(ratio * 100),
      matchedKeywords: matched,
    };
  });

  const weighted = Math.round(
    character.rubricCriteria.reduce((acc, rc, idx) => acc + (breakdown[idx].scorePct * rc.weightPct) / 100, 0),
  );
  const lengthBonus = lower.trim().split(/\s+/).length >= 12 ? 10 : 0;
  const rubricScore = Math.min(100, weighted + lengthBonus);

  const expression: AvatarExpression =
    rubricScore >= 75 ? 'impressed' : params.style === 'challenge' || params.style === 'structured_debate' ? 'challenging' : 'explaining';

  const selectedObj = params.world?.objects.find((o) => o.id === params.selectedObjectId) || params.world?.objects[0];
  const conceptAnchor = selectedObj
    ? `Focused on "${selectedObj.name}": ${selectedObj.educationalExplanation}`
    : `Core focus (${character.specialization})`;

  let reply = '';
  if (!lower.trim()) {
    reply = `${character.name} [${params.style.replace('_', ' ')}]: ${conceptAnchor} State your hypothesis or explain the mechanism in your own words.`;
  } else if (params.style === 'oral_exam' || params.style === 'mock_interview') {
    reply = `Rubric evaluation ${rubricScore}/100. ${
      rubricScore >= 70
        ? 'Solid causal grounding! Follow-up probe: what single failure condition invalidates your design assumption?'
        : 'Partial coverage detected. Strengthen your answer by explicitly addressing privilege boundaries, invariants, or failure recovery.'
    } (${conceptAnchor})`;
  } else if (params.style === 'structured_debate' || params.style === 'challenge') {
    reply = `Counter-position: Suppose traffic or contention spikes 10x on ${sceneCtx.selectedObjectName || 'this subsystem'}. Explain why your claim holds under saturation (Current score: ${rubricScore}/100).`;
  } else {
    reply = `${conceptAnchor} Notice how ${
      selectedObj?.relatedConcepts?.slice(0, 2).join(' and ') || character.learningObjectives[0]
    } connect directly to your observation (Alignment: ${rubricScore}/100).`;
  }

  let suggestedHandoffId: string | null = null;
  if (/\b(proof|quorum|complexity|big-o|consensus)\b/.test(lower) && character.id !== 'char-kaelen-proof') {
    suggestedHandoffId = 'char-kaelen-proof';
  } else if (/\b(firewall|ssrf|token|breach|attack)\b/.test(lower) && character.id !== 'char-soren-cyber') {
    suggestedHandoffId = 'char-soren-cyber';
  } else if (/\b(joint|robot|kinematic|torque|lidar)\b/.test(lower) && character.id !== 'char-aria-robotics') {
    suggestedHandoffId = 'char-aria-robotics';
  }

  return {
    character,
    expression,
    reply,
    rubricScore,
    breakdown,
    suggestedHandoffId,
    sceneContextUsed: sceneCtx.stateSummary,
  };
}

// =========================================================================
// NEXUS VISUAL PROGRAMMING (Node Graph Validator & Step-Through Debugger)
// =========================================================================

export type VisualNodeType =
  | 'input'
  | 'math'
  | 'logic'
  | 'condition'
  | 'data_transform'
  | 'simulation'
  | 'ai_action'
  | 'output';

export type PortDataType = 'number' | 'boolean' | 'string' | 'dataset';

export interface VisualProgramNode {
  id: string;
  type: VisualNodeType;
  label: string;
  x: number;
  y: number;
  inputType: PortDataType | 'none';
  outputType: PortDataType;
  config: Record<string, string | number | boolean>;
}

export interface VisualProgramEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
}

export interface VisualProgramGraph {
  id: string;
  name: string;
  version: number;
  nodes: VisualProgramNode[];
  edges: VisualProgramEdge[];
}

export function createSampleVisualWorkflow(): VisualProgramGraph {
  return {
    id: 'wf-default-newton',
    name: 'Kinetic Energy & Pass Gate Pipeline',
    version: 1,
    nodes: [
      { id: 'n-in', type: 'input', label: 'Velocity Input (v)', x: 40, y: 80, inputType: 'none', outputType: 'number', config: { value: 12 } },
      { id: 'n-math', type: 'math', label: 'Scale 0.5 * m * v^2', x: 260, y: 80, inputType: 'number', outputType: 'number', config: { massKg: 2, op: 'kinetic_energy' } },
      { id: 'n-cond', type: 'condition', label: 'Threshold >= 100 J', x: 480, y: 80, inputType: 'number', outputType: 'boolean', config: { threshold: 100 } },
      { id: 'n-out', type: 'output', label: 'Safety Alert Output', x: 700, y: 80, inputType: 'boolean', outputType: 'boolean', config: {} },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n-in', toNodeId: 'n-math' },
      { id: 'e2', fromNodeId: 'n-math', toNodeId: 'n-cond' },
      { id: 'e3', fromNodeId: 'n-cond', toNodeId: 'n-out' },
    ],
  };
}

export function validateVisualWorkflowGraph(graph: VisualProgramGraph): {
  valid: boolean;
  errors: string[];
  topologicalOrder: string[];
} {
  const errors: string[] = [];
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const n of graph.nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of graph.edges) {
    const src = nodeMap.get(e.fromNodeId);
    const dst = nodeMap.get(e.toNodeId);
    if (!src || !dst) {
      errors.push(`Edge ${e.id} references missing node.`);
      continue;
    }
    if (src.id === dst.id) {
      errors.push(`Self-loop detected on ${src.label}.`);
      continue;
    }
    if (dst.inputType !== 'none' && src.outputType !== dst.inputType) {
      errors.push(`Type mismatch: ${src.label} emits ${src.outputType}, but ${dst.label} expects ${dst.inputType}.`);
    }
    adj.get(src.id)!.push(dst.id);
    inDegree.set(dst.id, (inDegree.get(dst.id) || 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    for (const nxt of adj.get(cur) || []) {
      const nextDeg = (inDegree.get(nxt) || 0) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  if (order.length !== graph.nodes.length) {
    errors.push('Cycle detected in workflow graph; DAG required for deterministic step debugging.');
  }

  return { valid: errors.length === 0, errors, topologicalOrder: order };
}

export function executeVisualWorkflowStepwise(graph: VisualProgramGraph): {
  valid: boolean;
  errors: string[];
  trace: Array<{ step: number; nodeId: string; label: string; nodeType: VisualNodeType; value: unknown }>;
  finalOutputs: Record<string, unknown>;
} {
  const check = validateVisualWorkflowGraph(graph);
  if (!check.valid) {
    return { valid: false, errors: check.errors, trace: [], finalOutputs: {} };
  }
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const incomingEdge = new Map<string, string>();
  for (const e of graph.edges) {
    incomingEdge.set(e.toNodeId, e.fromNodeId);
  }
  const outputs = new Map<string, unknown>();
  const trace: Array<{ step: number; nodeId: string; label: string; nodeType: VisualNodeType; value: unknown }> = [];

  check.topologicalOrder.forEach((nodeId, idx) => {
    const node = nodeMap.get(nodeId)!;
    const parentId = incomingEdge.get(nodeId);
    const parentVal = parentId ? outputs.get(parentId) : undefined;
    let out: unknown = parentVal;

    switch (node.type) {
      case 'input':
        out = Number(node.config.value ?? 10);
        break;
      case 'math': {
        const v = Number(parentVal ?? 0);
        const m = Number(node.config.massKg ?? 2);
        out = node.config.op === 'kinetic_energy' ? Number((0.5 * m * v * v).toFixed(2)) : Number((v * m).toFixed(2));
        break;
      }
      case 'logic':
        out = !Boolean(parentVal);
        break;
      case 'condition': {
        const num = Number(parentVal ?? 0);
        const threshold = Number(node.config.threshold ?? 100);
        out = num >= threshold;
        break;
      }
      case 'data_transform':
        out = typeof parentVal === 'number' ? Number((parentVal * 1.1).toFixed(2)) : String(parentVal ?? '');
        break;
      case 'simulation':
        out = Number(parentVal ?? 0) * 0.98;
        break;
      case 'ai_action':
        out = `Checked(${String(parentVal)})`;
        break;
      case 'output':
        out = parentVal;
        break;
    }

    outputs.set(nodeId, out);
    trace.push({ step: idx + 1, nodeId, label: node.label, nodeType: node.type, value: out });
  });

  const finalOutputs: Record<string, unknown> = {};
  for (const n of graph.nodes) {
    if (n.type === 'output') finalOutputs[n.label] = outputs.get(n.id);
  }

  return { valid: true, errors: [], trace, finalOutputs };
}

// =========================================================================
// CODE UNIVERSE (Deterministic Execution Tracer & Call-Stack Inspector)
// =========================================================================

export interface CodeTraceFrame {
  step: number;
  lineDescription: string;
  callStack: string[];
  variables: Record<string, string | number>;
  memoryNote: string;
}

export function traceAlgorithmExecution(
  algorithm: 'binary_search' | 'fibonacci_recursive' | 'quicksort_partition',
  inputParam = 5,
): {
  algorithm: string;
  complexity: string;
  frames: CodeTraceFrame[];
} {
  if (algorithm === 'fibonacci_recursive') {
    const n = Math.max(2, Math.min(6, Math.round(inputParam)));
    const frames: CodeTraceFrame[] = [];
    const stack: string[] = [];
    let step = 0;

    function fib(k: number): number {
      stack.push(`fib(${k})`);
      step += 1;
      frames.push({
        step,
        lineDescription: `Enter fib(${k})`,
        callStack: [...stack],
        variables: { k, stackDepth: stack.length },
        memoryNote: `Allocated frame fib(${k}) on call stack`,
      });
      if (k <= 1) {
        step += 1;
        frames.push({
          step,
          lineDescription: `Base case return ${k}`,
          callStack: [...stack],
          variables: { k, returned: k },
          memoryNote: `Popping base frame fib(${k})`,
        });
        stack.pop();
        return k;
      }
      const res = fib(k - 1) + fib(k - 2);
      step += 1;
      frames.push({
        step,
        lineDescription: `Return fib(${k}) = ${res}`,
        callStack: [...stack],
        variables: { k, result: res },
        memoryNote: `Popping resolved frame fib(${k})`,
      });
      stack.pop();
      return res;
    }

    fib(n);
    return { algorithm: `Recursive Fibonacci (n=${n})`, complexity: 'Time O(2^n) · Space O(n) stack', frames: frames.slice(0, 40) };
  }

  if (algorithm === 'quicksort_partition') {
    const arr = [19, 7, 24, 11, 14];
    const pivot = arr[arr.length - 1];
    let i = -1;
    const frames: CodeTraceFrame[] = [
      {
        step: 1,
        lineDescription: `Initialize Lomuto partition pivot=${pivot}`,
        callStack: ['quicksort(0, 4)', 'partition(0, 4)'],
        variables: { i, j: 0, pivot, array: `[${arr.join(', ')}]` },
        memoryNote: 'In-place array buffer mutated directly without heap copy',
      },
    ];
    for (let j = 0; j < arr.length - 1; j++) {
      if (arr[j] <= pivot) {
        i += 1;
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      frames.push({
        step: frames.length + 1,
        lineDescription: `Compare arr[${j}] against pivot ${pivot}`,
        callStack: ['quicksort(0, 4)', 'partition(0, 4)'],
        variables: { i, j, pivot, array: `[${arr.join(', ')}]` },
        memoryNote: `Swap index pointer i=${i}`,
      });
    }
    const tmp = arr[i + 1];
    arr[i + 1] = arr[arr.length - 1];
    arr[arr.length - 1] = tmp;
    frames.push({
      step: frames.length + 1,
      lineDescription: `Place pivot ${pivot} at final sorted index ${i + 1}`,
      callStack: ['quicksort(0, 4)'],
      variables: { pivotIndex: i + 1, array: `[${arr.join(', ')}]` },
      memoryNote: 'Partition invariant satisfied: left <= pivot < right',
    });
    return { algorithm: 'Quicksort Lomuto Partition', complexity: 'Avg Time O(n log n) · In-place Space O(log n)', frames };
  }

  // binary_search default
  const target = Math.max(4, Math.min(42, Math.round(inputParam * 5)));
  const arr = [4, 9, 15, 21, 25, 32, 40];
  let lo = 0;
  let hi = arr.length - 1;
  const frames: CodeTraceFrame[] = [];
  let step = 0;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    step += 1;
    frames.push({
      step,
      lineDescription: `Probe mid=${mid} (arr[mid]=${arr[mid]}) for target=${target}`,
      callStack: [`binarySearch(lo=${lo}, hi=${hi})`],
      variables: { lo, mid, hi, probeVal: arr[mid], target },
      memoryNote: 'O(1) stack memory using iterative pointers',
    });
    if (arr[mid] === target) break;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return { algorithm: `Iterative Binary Search (target=${target})`, complexity: 'Time O(log n) · Space O(1)', frames };
}
