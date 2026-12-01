import { verifyDeterministicQuestionSet } from './nexusPrimeCore';

export type TitanIntentClass = 'ANSWER' | 'RECOMMEND' | 'PREPARE' | 'EXECUTE';

export interface TitanIntentAnalysis {
  intentClass: TitanIntentClass;
  confidence: number;
  rationale: string;
  requiresPlan: boolean;
  mutatingCandidate: boolean;
  recommendedActionLabel?: string;
}

export type TitanModeId =
  | 'commander'
  | 'professor'
  | 'researcher'
  | 'engineer'
  | 'creator'
  | 'analyst'
  | 'sentinel'
  | 'explorer';

export interface TitanOperationModeProfile {
  id: TitanModeId;
  mappedCoreMode:
    | 'tutor'
    | 'research'
    | 'exam_coach'
    | 'developer'
    | 'analyst'
    | 'study_companion'
    | 'creator';
  label: string;
  description: string;
  systemPromptDirective: string;
  primaryAgents: TitanSwarmRoleId[];
}

export type TitanSwarmRoleId =
  | 'COMMANDER'
  | 'ARCHITECT'
  | 'RESEARCHER'
  | 'ENGINEER'
  | 'SCIENTIST'
  | 'EDUCATOR'
  | 'EXAMINER'
  | 'ANALYST'
  | 'VISUAL_DESIGNER'
  | 'VERIFIER'
  | 'GUARDIAN';

export interface TitanSwarmRoleSpec {
  id: TitanSwarmRoleId;
  label: string;
  specialty: string;
  allowedTools: string[];
  maxCostUnits: number;
  timeoutMs: number;
  retryLimit: number;
  independentVerificationRequired: boolean;
}

export const TITAN_SWARM_ROLES: TitanSwarmRoleSpec[] = [
  {
    id: 'COMMANDER',
    label: 'Commander',
    specialty: 'Orchestrates multi-agent mission DAGs, dependency waves, and human approval checkpoints.',
    allowedTools: ['get_learning_profile', 'summarize_learning_progress', 'preview_assessment', 'publish_assessment'],
    maxCostUnits: 20,
    timeoutMs: 12000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'ARCHITECT',
    label: 'Architect',
    specialty: 'Decomposes complex goals into parallelizable dependency stages and completion criteria.',
    allowedTools: ['create_knowledge_map', 'create_study_plan', 'preview_assessment', 'forge_skill_widget'],
    maxCostUnits: 15,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: false,
  },
  {
    id: 'RESEARCHER',
    label: 'Researcher',
    specialty: 'Retrieves grounded evidence from the Knowledge Library and cross-checks conceptual links.',
    allowedTools: ['search_knowledge_library', 'retrieve_document', 'find_related_concepts', 'compare_learning_material'],
    maxCostUnits: 12,
    timeoutMs: 10000,
    retryLimit: 2,
    independentVerificationRequired: true,
  },
  {
    id: 'ENGINEER',
    label: 'Engineer',
    specialty: 'Builds algorithm traces, sandboxed coding challenges, and validated Skill Forge widgets.',
    allowedTools: ['start_algorithm_visualization', 'launch_programming_challenge', 'forge_skill_widget', 'check_command_mesh'],
    maxCostUnits: 18,
    timeoutMs: 12000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'SCIENTIST',
    label: 'Scientist',
    specialty: 'Runs deterministic STEM physics, chemistry, and calculus models with exact numeric verification.',
    allowedTools: ['open_virtual_lab', 'configure_simulation', 'generate_holodeck_scene'],
    maxCostUnits: 16,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'EDUCATOR',
    label: 'Educator',
    specialty: 'Delivers clear structured lessons, flashcards, and spaced-repetition revision schedules.',
    allowedTools: ['explain_concept', 'create_flashcards', 'get_weak_topics', 'schedule_revision'],
    maxCostUnits: 12,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: false,
  },
  {
    id: 'EXAMINER',
    label: 'Examiner',
    specialty: 'Authors Bloom-tagged assessments, rubrics, and distractor sets prior to Truth verification.',
    allowedTools: ['create_quiz_draft', 'add_questions', 'configure_assessment', 'preview_assessment'],
    maxCostUnits: 18,
    timeoutMs: 12000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'ANALYST',
    label: 'Analyst',
    specialty: 'Computes score distributions, weak topic rankings, and comparison diagnostics.',
    allowedTools: ['get_performance_report', 'compare_assessment_results', 'generate_learning_report', 'identify_revision_priorities'],
    maxCostUnits: 12,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'VISUAL_DESIGNER',
    label: 'Visual Designer',
    specialty: 'Compiles declarative 3D Holodeck scenes and spatial Memory Palace layouts.',
    allowedTools: ['generate_holodeck_scene', 'inspect_memory_palace', 'create_knowledge_map'],
    maxCostUnits: 14,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: false,
  },
  {
    id: 'VERIFIER',
    label: 'Verifier',
    specialty: 'Operates the TITAN Truth Engine: checks arithmetic, answer keys, bias, and source evidence.',
    allowedTools: ['validate_question_answers', 'run_truth_audit', 'preview_assessment'],
    maxCostUnits: 20,
    timeoutMs: 10000,
    retryLimit: 1,
    independentVerificationRequired: true,
  },
  {
    id: 'GUARDIAN',
    label: 'Guardian',
    specialty: 'Monitors permission boundaries, connector health, anomalies, and emergency stop locks.',
    allowedTools: ['check_command_mesh', 'open_learning_workspace'],
    maxCostUnits: 10,
    timeoutMs: 8000,
    retryLimit: 0,
    independentVerificationRequired: true,
  },
];

export const TITAN_OPERATION_MODES: TitanOperationModeProfile[] = [
  {
    id: 'commander',
    mappedCoreMode: 'creator',
    label: 'Commander',
    description: 'Plans and coordinates multi-agent missions, DAG execution waves, and approval gates.',
    systemPromptDirective: 'Coordinate multi-step missions systematically with clear dependency stages and explicit approvals.',
    primaryAgents: ['COMMANDER', 'ARCHITECT', 'VERIFIER'],
  },
  {
    id: 'professor',
    mappedCoreMode: 'tutor',
    label: 'Professor',
    description: 'Provides personalized educational instruction calibrated to mastery history.',
    systemPromptDirective: 'Explain concepts deeply with intuition first, then formal examples and quick mastery checks.',
    primaryAgents: ['EDUCATOR', 'SCIENTIST', 'VERIFIER'],
  },
  {
    id: 'researcher',
    mappedCoreMode: 'research',
    label: 'Researcher',
    description: 'Analyzes uploaded study documents, source evidence, and conceptual prerequisites.',
    systemPromptDirective: 'Compare sources rigorously, cite record IDs, and explicitly separate facts from hypotheses.',
    primaryAgents: ['RESEARCHER', 'VERIFIER', 'ARCHITECT'],
  },
  {
    id: 'engineer',
    mappedCoreMode: 'developer',
    label: 'Engineer',
    description: 'Assists with programming pathways, algorithm traces, and Skill Forge widgets.',
    systemPromptDirective: 'Deliver exact algorithmic invariants, complexity bounds, and reproducible test assertions.',
    primaryAgents: ['ENGINEER', 'VERIFIER', 'ARCHITECT'],
  },
  {
    id: 'creator',
    mappedCoreMode: 'creator',
    label: 'Creator',
    description: 'Constructs vetted assessments, interactive visualizations, and reusable learning widgets.',
    systemPromptDirective: 'Design balanced assessments and widgets with Truth verification before publication.',
    primaryAgents: ['EXAMINER', 'VISUAL_DESIGNER', 'VERIFIER'],
  },
  {
    id: 'analyst',
    mappedCoreMode: 'analyst',
    label: 'Analyst',
    description: 'Examines assessment performance, score trends, and spaced-repetition priorities.',
    systemPromptDirective: 'Lead with verified metrics, accuracy trends, and concrete revision targets.',
    primaryAgents: ['ANALYST', 'VERIFIER', 'EDUCATOR'],
  },
  {
    id: 'sentinel',
    mappedCoreMode: 'exam_coach',
    label: 'Sentinel',
    description: 'Monitors workspace operations, connector health, permission scopes, and audit integrity.',
    systemPromptDirective: 'Prioritize operational safety, permission verification, anomaly checks, and readiness gating.',
    primaryAgents: ['GUARDIAN', 'VERIFIER', 'COMMANDER'],
  },
  {
    id: 'explorer',
    mappedCoreMode: 'study_companion',
    label: 'Explorer',
    description: 'Guides the user through 3D Holodeck environments and the spatial Memory Palace.',
    systemPromptDirective: 'Encourage interactive discovery through Holodeck scenes and spatial knowledge connections.',
    primaryAgents: ['VISUAL_DESIGNER', 'SCIENTIST', 'EDUCATOR'],
  },
];

export function classifyTitanIntent(
  prompt: string,
  opts?: { forceMission?: boolean },
): TitanIntentAnalysis {
  const text = String(prompt || '').trim();
  const lower = text.toLowerCase();

  if (opts?.forceMission) {
    return {
      intentClass: 'EXECUTE',
      confidence: 0.96,
      rationale: 'Explicit multi-step mission execution requested.',
      requiresPlan: true,
      mutatingCandidate: /\b(create|build|generate|make|publish|prepare|schedule|forge|save)\b/.test(lower),
      recommendedActionLabel: 'Execute Mission Plan',
    };
  }

  if (/\b(create|build|generate|prepare|publish|forge|schedule|open|run|launch)\b/.test(lower)) {
    const isDirectPrep = /\b(prepare|draft|design|holodeck|visualize|visualisation|visualization|widget|pathway)\b/.test(lower);
    return {
      intentClass: isDirectPrep ? 'PREPARE' : 'EXECUTE',
      confidence: 0.88,
      rationale: isDirectPrep
        ? 'Goal prepares an inspectable draft, simulation, or widget before final action.'
        : 'Command requests stateful workspace execution via typed tools.',
      requiresPlan: true,
      mutatingCandidate: true,
      recommendedActionLabel: isDirectPrep ? 'Prepare Workspace Plan' : 'Stage & Execute Mission',
    };
  }

  if (/\b(should i|recommend|suggest|next step|what to study|how do i improve|analyze my)\b/.test(lower)) {
    return {
      intentClass: 'RECOMMEND',
      confidence: 0.86,
      rationale: 'Request asks for personalized study recommendations or diagnostic next actions.',
      requiresPlan: false,
      mutatingCandidate: false,
      recommendedActionLabel: 'Create Targeted Revision Plan',
    };
  }

  return {
    intentClass: 'ANSWER',
    confidence: 0.9,
    rationale: 'Informational or conceptual inquiry without workspace mutation.',
    requiresPlan: false,
    mutatingCandidate: false,
  };
}

export interface TruthClaimResult {
  statement: string;
  status: 'verified' | 'uncertain' | 'contradicted';
  evidence: string;
  method: 'deterministic_math' | 'question_key_check' | 'source_grounding' | 'consistency_check';
}

export interface TruthAuditReport {
  subject: string;
  verdict: 'verified' | 'cautioned' | 'failed';
  confidenceScore: number;
  verifiedClaims: TruthClaimResult[];
  uncertainClaims: TruthClaimResult[];
  contradictions: string[];
  limitations: string[];
  summary: string;
}

const SAFE_ARITHMETIC_RX = /^\s*(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/;

export function evaluateSimpleArithmeticEquality(expr: string): {
  matched: boolean;
  valid: boolean;
  computed?: number;
  claimed?: number;
} {
  const m = SAFE_ARITHMETIC_RX.exec(expr);
  if (!m) return { matched: false, valid: false };
  const a = Number(m[1]);
  const op = m[2];
  const b = Number(m[3]);
  const claimed = Number(m[4]);
  let computed = 0;
  if (op === '+') computed = a + b;
  else if (op === '-') computed = a - b;
  else if (op === '*') computed = a * b;
  else if (op === '/') {
    if (b === 0) return { matched: true, valid: false, claimed };
    computed = a / b;
  }
  const valid = Math.abs(computed - claimed) <= 1e-4;
  return { matched: true, valid, computed: Number(computed.toFixed(4)), claimed };
}

export function runTruthEngineVerification(input: {
  subject: string;
  claims?: string[];
  sourceText?: string;
  questions?: Array<{
    id: string;
    type: string;
    title: string;
    options?: Array<{ id: string; text: string }>;
    correctAnswer?: unknown;
  }>;
}): TruthAuditReport {
  const claims = (input.claims || [])
    .map((c) => String(c || '').trim())
    .filter(Boolean);
  const sourceLower = String(input.sourceText || '').toLowerCase();

  const verifiedClaims: TruthClaimResult[] = [];
  const uncertainClaims: TruthClaimResult[] = [];
  const contradictions: string[] = [];
  const limitations: string[] = [];

  for (const claim of claims) {
    // 1. Check inline arithmetic equalities deterministically (e.g. "12 * 4 = 48" or "2 + 2 = 5")
    const eqMatches = claim.match(/-?\d+(?:\.\d+)?\s*[+\-*/]\s*-?\d+(?:\.\d+)?\s*=\s*-?\d+(?:\.\d+)?/g);
    if (eqMatches && eqMatches.length > 0) {
      let allMathValid = true;
      for (const eq of eqMatches) {
        const res = evaluateSimpleArithmeticEquality(eq);
        if (res.matched && !res.valid) {
          allMathValid = false;
          contradictions.push(
            `Arithmetic mismatch in "${eq}": deterministic evaluation yields ${res.computed ?? 'undefined'} instead of ${res.claimed}.`,
          );
          uncertainClaims.push({
            statement: claim,
            status: 'contradicted',
            evidence: `Computed ${res.computed} != claimed ${res.claimed}`,
            method: 'deterministic_math',
          });
        }
      }
      if (allMathValid) {
        verifiedClaims.push({
          statement: claim,
          status: 'verified',
          evidence: `Verified ${eqMatches.length} mathematical expression(s) deterministically.`,
          method: 'deterministic_math',
        });
      }
      continue;
    }

    // 2. Contradictory stance detection against prior claims in same batch
    const lowerClaim = claim.toLowerCase();
    const negatedVersion = lowerClaim.replace(/\bis\s+not\b/g, 'is');
    if (
      lowerClaim.includes('is not') &&
      claims.some((other) => other.toLowerCase() !== lowerClaim && other.toLowerCase().includes(negatedVersion.slice(0, 24)))
    ) {
      contradictions.push(`Direct negation detected around "${claim.slice(0, 72)}".`);
      uncertainClaims.push({
        statement: claim,
        status: 'contradicted',
        evidence: 'Contradicts another statement in the verified input.',
        method: 'consistency_check',
      });
      continue;
    }

    // 3. Grounding against supplied source text
    if (sourceLower.length > 20) {
      const keywords = lowerClaim
        .split(/\W+/)
        .filter((w) => w.length > 4)
        .slice(0, 6);
      const hits = keywords.filter((kw) => sourceLower.includes(kw));
      if (keywords.length > 0 && hits.length >= Math.max(1, Math.ceil(keywords.length * 0.5))) {
        verifiedClaims.push({
          statement: claim,
          status: 'verified',
          evidence: `Supported by reference evidence (${hits.join(', ')}).`,
          method: 'source_grounding',
        });
      } else {
        uncertainClaims.push({
          statement: claim,
          status: 'uncertain',
          evidence: 'Insufficient lexical overlap with supplied source evidence; requires human or external check.',
          method: 'source_grounding',
        });
      }
    } else {
      uncertainClaims.push({
        statement: claim,
        status: 'uncertain',
        evidence: 'No external source text supplied to independently corroborate prose claim.',
        method: 'source_grounding',
      });
    }
  }

  // 4. Deterministic question set invariant check if present
  if (input.questions && input.questions.length > 0) {
    const qRes = verifyDeterministicQuestionSet(input.questions);
    if (qRes.passed) {
      verifiedClaims.push({
        statement: `Validated ${qRes.checkedCount} question(s) for valid stems and answer keys.`,
        status: 'verified',
        evidence: '100% of answer keys match available option identifiers.',
        method: 'question_key_check',
      });
    } else {
      for (const iss of qRes.issues) {
        contradictions.push(`Question ${iss.questionId}: ${iss.issue}`);
      }
      uncertainClaims.push({
        statement: `Question validation flagged ${qRes.issues.length} defect(s).`,
        status: 'contradicted',
        evidence: qRes.issues.map((i) => i.issue).join('; '),
        method: 'question_key_check',
      });
    }
  }

  if (sourceLower.length <= 20 && (!input.questions || input.questions.length === 0)) {
    limitations.push('No external source excerpt or structured question payload was provided for automated cross-checking.');
  }
  if (claims.length === 0 && (!input.questions || input.questions.length === 0)) {
    limitations.push('Provide specific claims, equations, source text, or quiz items to verify.');
  }

  const totalChecked = verifiedClaims.length + uncertainClaims.length;
  const verdict: TruthAuditReport['verdict'] =
    contradictions.length > 0
      ? 'failed'
      : totalChecked > 0 && verifiedClaims.length === totalChecked
        ? 'verified'
        : 'cautioned';

  const confidenceScore =
    contradictions.length > 0
      ? Math.max(0.1, Number((0.4 - contradictions.length * 0.1).toFixed(2)))
      : totalChecked === 0
        ? 0.25
        : Number(((verifiedClaims.length * 0.95 + uncertainClaims.length * 0.45) / totalChecked).toFixed(2));

  return {
    subject: input.subject || 'General Verification Audit',
    verdict,
    confidenceScore,
    verifiedClaims,
    uncertainClaims,
    contradictions,
    limitations,
    summary:
      verdict === 'verified'
        ? `All ${verifiedClaims.length} check(s) passed deterministic or source-backed verification.`
        : verdict === 'failed'
          ? `Verification failed: ${contradictions.length} contradiction(s) or calculation error(s) detected.`
          : `${verifiedClaims.length} check(s) verified, ${uncertainClaims.length} marked uncertain and flagged for review.`,
  };
}

export interface MemoryPalaceNode {
  id: string;
  label: string;
  category: 'subject' | 'assessment' | 'memory' | 'plan';
  masteryPct: number;
  x: number;
  y: number;
  z: number;
  color: string;
  subtitle: string;
}

export interface MemoryPalaceEdge {
  fromId: string;
  toId: string;
}

export function buildMemoryPalaceGraph(input: {
  topicMastery: Record<string, number>;
  recentQuizzes: Array<{ id: string; title: string; category: string }>;
  persistentMemories: Array<{ id: string; topic: string; content: string }>;
  studyPlans: Array<{ id: string; title: string }>;
}): {
  nodes: MemoryPalaceNode[];
  edges: MemoryPalaceEdge[];
} {
  const nodes: MemoryPalaceNode[] = [];
  const edges: MemoryPalaceEdge[] = [];

  const topics = Object.entries(input.topicMastery) as Array<[string, number]>;
  const topicEntries: Array<[string, number]> = topics.length > 0 ? topics : [['Foundations', 50]];
  topicEntries.slice(0, 12).forEach(([topic, pct], idx) => {
    const angle = (idx / Math.max(1, Math.min(12, topicEntries.length))) * Math.PI * 2;
    const radius = 3.2;
    const masteryPct = Math.max(0, Math.min(100, Math.round(pct)));
    nodes.push({
      id: `topic-${idx}`,
      label: topic,
      category: 'subject',
      masteryPct,
      x: Number((Math.cos(angle) * radius).toFixed(2)),
      y: Number(((masteryPct / 100) * 1.8 - 0.3).toFixed(2)),
      z: Number((Math.sin(angle) * radius).toFixed(2)),
      color: masteryPct >= 75 ? '#10B981' : masteryPct >= 50 ? '#38BDF8' : '#F59E0B',
      subtitle: `${masteryPct}% Topic Mastery`,
    });
  });

  input.persistentMemories.slice(0, 10).forEach((mem, idx) => {
    const angle = ((idx + 0.5) / Math.max(1, Math.min(10, input.persistentMemories.length))) * Math.PI * 2;
    const radius = 5.1;
    const memId = `mem-${mem.id}`;
    nodes.push({
      id: memId,
      label: mem.topic,
      category: 'memory',
      masteryPct: 85,
      x: Number((Math.cos(angle) * radius).toFixed(2)),
      y: 0.7,
      z: Number((Math.sin(angle) * radius).toFixed(2)),
      color: '#A78BFA',
      subtitle: mem.content.slice(0, 64),
    });
    if (nodes[0]) {
      edges.push({ fromId: nodes[0].id, toId: memId });
    }
  });

  input.recentQuizzes.slice(0, 8).forEach((q, idx) => {
    const angle = (idx / Math.max(1, Math.min(8, input.recentQuizzes.length))) * Math.PI * 2 + 0.4;
    const qNodeId = `quiz-${q.id}`;
    nodes.push({
      id: qNodeId,
      label: q.title,
      category: 'assessment',
      masteryPct: 70,
      x: Number((Math.cos(angle) * 1.9).toFixed(2)),
      y: -0.7,
      z: Number((Math.sin(angle) * 1.9).toFixed(2)),
      color: '#3B82F6',
      subtitle: q.category,
    });
    const topicMatch = nodes.find((n) => n.category === 'subject');
    if (topicMatch) edges.push({ fromId: topicMatch.id, toId: qNodeId });
  });

  input.studyPlans.slice(0, 4).forEach((sp, idx) => {
    nodes.push({
      id: `plan-${sp.id}`,
      label: sp.title,
      category: 'plan',
      masteryPct: 60,
      x: (idx - 1.5) * 1.6,
      y: 1.9,
      z: 0,
      color: '#2DD4BF',
      subtitle: 'Active Study Plan',
    });
  });

  return { nodes, edges };
}

export const TITAN_DESKTOP_COMPANION_SPEC = {
  browserCapabilities: [
    'PWA installation with offline asset cache',
    'Global in-app command palette (Ctrl/Cmd+K)',
    'Opt-in WebRTC / WebSocket voice & camera frame capture',
    'User-approved screen region capture via navigator.mediaDevices.getDisplayMedia()',
    'Web Share & Clipboard study card handoff',
  ],
  requiresNativeDesktopWrapper: [
    'Global OS-wide hotkey outside browser focus',
    'Cross-application selected-text capture',
    'Background OS notification daemon & local file folder watcher',
  ],
  explicitPrivacyBoundaries: [
    'The browser client NEVER controls the host operating system or local filesystem.',
    'Zero covert microphone listening, zero silent screenshots, and zero keystroke logging.',
    'Desktop companion pairing requires explicit user opt-in and OS permission dialogs.',
  ],
};
