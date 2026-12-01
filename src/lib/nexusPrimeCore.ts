export type NexusPrimeState =
  | 'IDLE'
  | 'LISTENING'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'APPROVAL_REQUIRED'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'ERROR'
  | 'CANCELLED'
  | 'INTERRUPTED'
  | 'WAITING_FOR_USER'
  | 'WAITING_FOR_EXTERNAL_SERVICE';

export type VisualCoreState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'RESEARCHING'
  | 'EXECUTING'
  | 'SPEAKING';

export type NexusModeId =
  | 'tutor'
  | 'research'
  | 'exam_coach'
  | 'developer'
  | 'analyst'
  | 'study_companion'
  | 'creator';

export type NexusCouncilRoleId =
  | 'ARCHITECT'
  | 'RESEARCHER'
  | 'PROFESSOR'
  | 'EXAMINER'
  | 'ANALYST'
  | 'SCIENTIST'
  | 'CODER'
  | 'STRATEGIST'
  | 'VERIFIER'
  | 'ORCHESTRATOR';

export type NexusPermissionScope =
  | 'voice_live'
  | 'vision_analyze'
  | 'learning_read'
  | 'workspace_write'
  | 'assessment_publish'
  | 'knowledge_read'
  | 'simulation_run'
  | 'analytics_read'
  | 'memory_write'
  | 'proactive_insights';

export type NexusToolCategory =
  | 'learning'
  | 'assessment'
  | 'knowledge'
  | 'simulation'
  | 'analytics';

export interface NexusToolSpec {
  name: string;
  category: NexusToolCategory;
  description: string;
  requiredScope: NexusPermissionScope;
  requiresApproval: boolean;
  mutatesData: boolean;
  allowedRoles: Array<'student' | 'creator' | 'instructor' | 'organization' | 'admin'>;
  timeoutMs: number;
  requiredArgs: string[];
}

export interface NexusCouncilRoleSpec {
  id: NexusCouncilRoleId;
  label: string;
  specialty: string;
  allowedTools: string[];
  constraints: string[];
  independentVerificationRequired: boolean;
}

export interface NexusModeProfile {
  id: NexusModeId;
  label: string;
  description: string;
  systemPromptDirective: string;
  preferredAgents: NexusCouncilRoleId[];
}

export const NEXUS_STATE_TRANSITIONS: Record<NexusPrimeState, NexusPrimeState[]> = {
  IDLE: ['LISTENING', 'UNDERSTANDING', 'PLANNING', 'ERROR', 'CANCELLED'],
  LISTENING: ['UNDERSTANDING', 'INTERRUPTED', 'CANCELLED', 'ERROR', 'IDLE'],
  UNDERSTANDING: [
    'PLANNING',
    'EXECUTING',
    'WAITING_FOR_USER',
    'WAITING_FOR_EXTERNAL_SERVICE',
    'COMPLETED',
    'CANCELLED',
    'INTERRUPTED',
    'ERROR',
  ],
  PLANNING: [
    'APPROVAL_REQUIRED',
    'EXECUTING',
    'WAITING_FOR_USER',
    'CANCELLED',
    'INTERRUPTED',
    'ERROR',
  ],
  APPROVAL_REQUIRED: ['EXECUTING', 'PLANNING', 'CANCELLED', 'INTERRUPTED', 'ERROR'],
  EXECUTING: [
    'APPROVAL_REQUIRED',
    'VERIFYING',
    'WAITING_FOR_EXTERNAL_SERVICE',
    'WAITING_FOR_USER',
    'INTERRUPTED',
    'CANCELLED',
    'ERROR',
  ],
  VERIFYING: ['COMPLETED', 'ERROR', 'APPROVAL_REQUIRED', 'EXECUTING', 'CANCELLED'],
  COMPLETED: ['IDLE', 'LISTENING', 'UNDERSTANDING', 'PLANNING'],
  ERROR: ['IDLE', 'LISTENING', 'UNDERSTANDING', 'PLANNING'],
  CANCELLED: ['IDLE', 'LISTENING', 'UNDERSTANDING', 'PLANNING'],
  INTERRUPTED: ['IDLE', 'LISTENING', 'UNDERSTANDING', 'PLANNING', 'EXECUTING', 'CANCELLED'],
  WAITING_FOR_USER: ['UNDERSTANDING', 'PLANNING', 'EXECUTING', 'CANCELLED', 'INTERRUPTED', 'ERROR'],
  WAITING_FOR_EXTERNAL_SERVICE: ['EXECUTING', 'VERIFYING', 'ERROR', 'CANCELLED', 'INTERRUPTED'],
};

export function canTransitionState(from: NexusPrimeState, to: NexusPrimeState): boolean {
  if (from === to) return true;
  return NEXUS_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionNexusState(from: NexusPrimeState, to: NexusPrimeState): NexusPrimeState {
  if (!canTransitionState(from, to)) {
    throw new Error(`Invalid NEXUS PRIME state transition from ${from} to ${to}.`);
  }
  return to;
}

export function mapAssistantStateToVisualCore(
  state: NexusPrimeState,
  opts?: { isSpeaking?: boolean; activeToolCategory?: NexusToolCategory | null },
): VisualCoreState {
  if (opts?.isSpeaking) return 'SPEAKING';
  if (state === 'LISTENING') return 'LISTENING';
  if (state === 'UNDERSTANDING' || state === 'PLANNING') return 'THINKING';
  if (state === 'WAITING_FOR_EXTERNAL_SERVICE') return 'RESEARCHING';
  if (state === 'EXECUTING' || state === 'VERIFYING') {
    return opts?.activeToolCategory === 'knowledge' ? 'RESEARCHING' : 'EXECUTING';
  }
  return 'IDLE';
}

export const NEXUS_PERMISSION_SCOPES: Array<{
  scope: NexusPermissionScope;
  label: string;
  description: string;
  defaultGranted: boolean;
}> = [
  {
    scope: 'voice_live',
    label: 'Real-Time Voice & Audio',
    description: 'Allows bidirectional voice sessions, audio transcription, and spoken TTS responses when activated.',
    defaultGranted: true,
  },
  {
    scope: 'vision_analyze',
    label: 'Vision & Camera Analysis',
    description: 'Allows analyzing uploaded study diagrams, code screenshots, or explicitly captured camera frames.',
    defaultGranted: true,
  },
  {
    scope: 'learning_read',
    label: 'Learning Profile & Weak Topics',
    description: 'Reads your mastery history, weak topics, and study streak to tailor revision guidance.',
    defaultGranted: true,
  },
  {
    scope: 'workspace_write',
    label: 'Workspace Creation & Drafts',
    description: 'Creates study plans, flashcard decks, quiz drafts, knowledge maps, and adds draft questions.',
    defaultGranted: true,
  },
  {
    scope: 'assessment_publish',
    label: 'Publish Assessments',
    description: 'Publishes quizzes live to marketplace/classrooms (always additionally gated by explicit approval).',
    defaultGranted: true,
  },
  {
    scope: 'knowledge_read',
    label: 'Knowledge Library Retrieval',
    description: 'Searches QuizVerse quizzes, concepts, and study resources.',
    defaultGranted: true,
  },
  {
    scope: 'simulation_run',
    label: 'Virtual Labs & Code Sandbox',
    description: 'Configures and launches physics/chemistry/calculus labs, algorithm visualizers, and coding challenges.',
    defaultGranted: true,
  },
  {
    scope: 'analytics_read',
    label: 'Performance & Psychometric Analytics',
    description: 'Reads attempt score distributions, comparisons, and priority diagnostics.',
    defaultGranted: true,
  },
  {
    scope: 'memory_write',
    label: 'Persistent Learning Memory',
    description: 'Stores user-approved preferences, study goals, and topic notes across sessions.',
    defaultGranted: true,
  },
  {
    scope: 'proactive_insights',
    label: 'Proactive Study Recommendations',
    description: 'Surfaces opt-in study reminders, overdue revision alerts, and weak-topic action cards.',
    defaultGranted: true,
  },
];

const ALL_ROLES: Array<'student' | 'creator' | 'instructor' | 'organization' | 'admin'> = [
  'student',
  'creator',
  'instructor',
  'organization',
  'admin',
];

export const NEXUS_TOOL_REGISTRY: NexusToolSpec[] = [
  // Learning Tools
  {
    name: 'get_learning_profile',
    category: 'learning',
    description: 'Retrieve learner profile, XP, streak, and preferred explanation style.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'get_learning_history',
    category: 'learning',
    description: 'Retrieve recent submitted quiz attempts and scores.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'get_weak_topics',
    category: 'learning',
    description: 'Identify recurring misconceptions and low-mastery topics.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'create_study_plan',
    category: 'learning',
    description: 'Create and persist a structured multi-session study plan.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['title'],
  },
  {
    name: 'create_flashcards',
    category: 'learning',
    description: 'Generate and persist spaced-repetition flashcards for a topic.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['topic', 'cards'],
  },
  {
    name: 'schedule_revision',
    category: 'learning',
    description: 'Schedule a spaced-repetition revision reminder on a study plan or topic.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['topic'],
  },
  {
    name: 'summarize_learning_progress',
    category: 'learning',
    description: 'Compute accuracy trends, strengths, and recommended revision focus.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },

  // Assessment Tools
  {
    name: 'create_quiz_draft',
    category: 'assessment',
    description: 'Create an unpublished assessment draft in QuizStudio.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['title'],
  },
  {
    name: 'add_questions',
    category: 'assessment',
    description: 'Add bias-vetted questions with Question Genome metadata to a quiz draft.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 12000,
    requiredArgs: ['quizId', 'questions'],
  },
  {
    name: 'validate_question_answers',
    category: 'assessment',
    description: 'Independently audit question answer keys, distractors, bias score, and safe arithmetic.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['quizId'],
  },
  {
    name: 'configure_assessment',
    category: 'assessment',
    description: 'Update duration, passing score, randomization, or partial credit settings on a quiz draft.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['quizId'],
  },
  {
    name: 'preview_assessment',
    category: 'assessment',
    description: 'Retrieve full quiz structure, question count, total marks, and publish readiness.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['quizId'],
  },
  {
    name: 'publish_assessment',
    category: 'assessment',
    description: 'Publish a verified assessment live. Always requires explicit user approval.',
    requiredScope: 'assessment_publish',
    requiresApproval: true,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['quizId'],
  },
  {
    name: 'get_assessment_results',
    category: 'assessment',
    description: 'Inspect aggregated attempt statistics and score distribution for a quiz.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['quizId'],
  },

  // Knowledge Tools
  {
    name: 'search_knowledge_library',
    category: 'knowledge',
    description: 'Search published assessments, questions, and study guides.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['query'],
  },
  {
    name: 'retrieve_document',
    category: 'knowledge',
    description: 'Retrieve structured details, instructions, and resources for a specific quiz or topic.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['id'],
  },
  {
    name: 'create_knowledge_map',
    category: 'knowledge',
    description: 'Construct a concept prerequisite graph for a target domain.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['topic'],
  },
  {
    name: 'explain_concept',
    category: 'knowledge',
    description: 'Produce a tailored conceptual explanation respecting user detail & style preferences.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 12000,
    requiredArgs: ['concept'],
  },
  {
    name: 'find_related_concepts',
    category: 'knowledge',
    description: 'Discover prerequisite and adjacent concepts across catalog categories.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['concept'],
  },
  {
    name: 'compare_learning_material',
    category: 'knowledge',
    description: 'Compare two assessments or topics across difficulty, scope, and prerequisites.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['items'],
  },

  // Simulation Tools
  {
    name: 'open_virtual_lab',
    category: 'simulation',
    description: 'Prepare a Physics, Chemistry, or Calculus simulation lab preset.',
    requiredScope: 'simulation_run',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['labType'],
  },
  {
    name: 'configure_simulation',
    category: 'simulation',
    description: 'Execute deterministic STEM simulation with parameters and inspect real outputs.',
    requiredScope: 'simulation_run',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['labType'],
  },
  {
    name: 'start_algorithm_visualization',
    category: 'simulation',
    description: 'Generate step-by-step trace for binary search, Dijkstra, or merge sort.',
    requiredScope: 'simulation_run',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['algorithm'],
  },
  {
    name: 'launch_programming_challenge',
    category: 'simulation',
    description: 'Open a sandboxed programming problem preset in Nexus Programming Lab.',
    requiredScope: 'simulation_run',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: ['challengeTopic'],
  },

  // Analytics Tools
  {
    name: 'get_performance_report',
    category: 'analytics',
    description: 'Generate category mastery, accuracy trend, and confidence calibration analytics.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'compare_assessment_results',
    category: 'analytics',
    description: 'Compare two completed quiz attempts or two catalog quizzes side-by-side.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'generate_learning_report',
    category: 'analytics',
    description: 'Compile a structured mastery & retention executive report.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'identify_revision_priorities',
    category: 'analytics',
    description: 'Rank overdue topics and recurring errors by retention decay urgency.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'open_learning_workspace',
    category: 'learning',
    description: 'Open or prepare a targeted learning section, assessment workspace, or lab preset.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 6000,
    requiredArgs: ['section'],
  },
  {
    name: 'generate_holodeck_scene',
    category: 'simulation',
    description: 'Compile an interactive 3D TITAN Holodeck scene configuration from natural language.',
    requiredScope: 'simulation_run',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['prompt'],
  },
  {
    name: 'forge_skill_widget',
    category: 'learning',
    description: 'Synthesize and validate a sandboxed declarative Skill Forge mini-tool.',
    requiredScope: 'workspace_write',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['requestPrompt'],
  },
  {
    name: 'run_truth_audit',
    category: 'analytics',
    description: 'Run independent deterministic calculations, answer-key validation, and contradiction checks.',
    requiredScope: 'analytics_read',
    requiresApproval: false,
    mutatesData: true,
    allowedRoles: ALL_ROLES,
    timeoutMs: 10000,
    requiredArgs: ['subject'],
  },
  {
    name: 'check_command_mesh',
    category: 'knowledge',
    description: 'Inspect user-authorized external connectors, scopes, and integration health.',
    requiredScope: 'knowledge_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
  {
    name: 'inspect_memory_palace',
    category: 'knowledge',
    description: 'Build a spatial concept-mastery & persistent memory graph for the learner.',
    requiredScope: 'learning_read',
    requiresApproval: false,
    mutatesData: false,
    allowedRoles: ALL_ROLES,
    timeoutMs: 8000,
    requiredArgs: [],
  },
];

export function getNexusToolSpec(name: string): NexusToolSpec | undefined {
  return NEXUS_TOOL_REGISTRY.find((t) => t.name === name);
}

export function authorizeToolInvocation(params: {
  toolName: string;
  userRole: 'student' | 'creator' | 'instructor' | 'organization' | 'admin';
  grantedScopes: Set<NexusPermissionScope>;
  explicitlyApproved?: boolean;
}): {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
  spec?: NexusToolSpec;
} {
  const spec = getNexusToolSpec(params.toolName);
  if (!spec) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Tool "${params.toolName}" is not on the typed NEXUS PRIME allowlist.`,
    };
  }
  if (!spec.allowedRoles.includes(params.userRole)) {
    return {
      allowed: false,
      requiresApproval: spec.requiresApproval,
      reason: `Role "${params.userRole}" is not authorized to invoke "${spec.name}".`,
      spec,
    };
  }
  if (!params.grantedScopes.has(spec.requiredScope)) {
    return {
      allowed: false,
      requiresApproval: spec.requiresApproval,
      reason: `Permission scope "${spec.requiredScope}" is currently revoked by user governance settings.`,
      spec,
    };
  }
  if (spec.requiresApproval && !params.explicitlyApproved) {
    return {
      allowed: false,
      requiresApproval: true,
      reason: `Action "${spec.name}" requires explicit user confirmation before execution.`,
      spec,
    };
  }
  return {
    allowed: true,
    requiresApproval: spec.requiresApproval,
    spec,
  };
}

export const NEXUS_COUNCIL_ROLES: NexusCouncilRoleSpec[] = [
  {
    id: 'ARCHITECT',
    label: 'Architect',
    specialty: 'Decomposes complex goals into dependency-ordered execution steps and resource budgets.',
    allowedTools: ['create_knowledge_map', 'create_study_plan', 'preview_assessment'],
    constraints: ['Cannot directly publish assessments without Examiner + Verifier + user approval.'],
    independentVerificationRequired: false,
  },
  {
    id: 'RESEARCHER',
    label: 'Researcher',
    specialty: 'Searches QuizVerse knowledge library, retrieves references, and maps related concepts.',
    allowedTools: ['search_knowledge_library', 'retrieve_document', 'find_related_concepts', 'compare_learning_material'],
    constraints: ['Read-only library access; must cite actual retrieved record IDs.'],
    independentVerificationRequired: true,
  },
  {
    id: 'PROFESSOR',
    label: 'Professor',
    specialty: 'Delivers clear, structured conceptual explanations calibrated to learner detail preference.',
    allowedTools: ['explain_concept', 'create_flashcards', 'get_weak_topics'],
    constraints: ['Never invents unverified citations or suppresses uncertainty.'],
    independentVerificationRequired: false,
  },
  {
    id: 'EXAMINER',
    label: 'Examiner',
    specialty: 'Authors quiz drafts, configures rubrics/timers, and ensures distractor quality.',
    allowedTools: ['create_quiz_draft', 'add_questions', 'configure_assessment', 'preview_assessment', 'publish_assessment'],
    constraints: ['All new items pass bias vetting; publish_assessment always stops at APPROVAL_REQUIRED.'],
    independentVerificationRequired: true,
  },
  {
    id: 'ANALYST',
    label: 'Analyst',
    specialty: 'Evaluates performance metrics, score comparisons, and revision priority rankings.',
    allowedTools: ['get_performance_report', 'compare_assessment_results', 'generate_learning_report', 'identify_revision_priorities'],
    constraints: ['Reports only deterministic database metrics; never invents scores.'],
    independentVerificationRequired: true,
  },
  {
    id: 'SCIENTIST',
    label: 'Scientist',
    specialty: 'Configures physics, chemistry, and calculus virtual labs with verifiable numeric traces.',
    allowedTools: ['open_virtual_lab', 'configure_simulation'],
    constraints: ['Outputs must reflect deterministic mathematical simulation engines.'],
    independentVerificationRequired: true,
  },
  {
    id: 'CODER',
    label: 'Coder',
    specialty: 'Walks through algorithms and prepares sandboxed programming challenges.',
    allowedTools: ['start_algorithm_visualization', 'launch_programming_challenge', 'explain_concept'],
    constraints: ['Never executes arbitrary dynamic shell/eval code on the server.'],
    independentVerificationRequired: true,
  },
  {
    id: 'STRATEGIST',
    label: 'Strategist',
    specialty: 'Optimizes spaced-repetition cadences and personalized weekly study schedules.',
    allowedTools: ['get_learning_profile', 'get_learning_history', 'create_study_plan', 'schedule_revision', 'summarize_learning_progress'],
    constraints: ['Cannot overwrite historical attempt records.'],
    independentVerificationRequired: false,
  },
  {
    id: 'VERIFIER',
    label: 'Verifier',
    specialty: 'Independently checks factual keys, math invariants, bias scores, and database post-conditions.',
    allowedTools: ['validate_question_answers', 'preview_assessment'],
    constraints: ['Must perform deterministic or external post-condition verification; never accepts agent consensus alone.'],
    independentVerificationRequired: true,
  },
  {
    id: 'ORCHESTRATOR',
    label: 'Orchestrator',
    specialty: 'Coordinates task DAG handoffs, pause/interrupt checkpoints, and approval gating.',
    allowedTools: NEXUS_TOOL_REGISTRY.map((t) => t.name),
    constraints: ['Enforces least-privilege scopes and strict state machine transitions.'],
    independentVerificationRequired: true,
  },
];

export const NEXUS_MODE_PROFILES: NexusModeProfile[] = [
  {
    id: 'tutor',
    label: 'Tutor',
    description: 'Step-by-step guided explanations, misconception checks, and formative flashcards.',
    systemPromptDirective: 'Teach patiently step-by-step, check understanding, and surface misconceptions clearly.',
    preferredAgents: ['PROFESSOR', 'STRATEGIST', 'VERIFIER'],
  },
  {
    id: 'research',
    label: 'Research',
    description: 'Cross-concept synthesis, prerequisite mapping, and structured material comparison.',
    systemPromptDirective: 'Synthesize concepts rigorously, compare primary materials, and highlight open gaps.',
    preferredAgents: ['RESEARCHER', 'ARCHITECT', 'VERIFIER'],
  },
  {
    id: 'exam_coach',
    label: 'Exam Coach',
    description: 'Timed readiness drills, distractor trap analysis, and score calibration strategy.',
    systemPromptDirective: 'Focus on exam precision, timing discipline, common traps, and verification heuristics.',
    preferredAgents: ['EXAMINER', 'ANALYST', 'STRATEGIST'],
  },
  {
    id: 'developer',
    label: 'Developer',
    description: 'Algorithm traces, edge-case debugging, complexity proofs, and coding labs.',
    systemPromptDirective: 'Provide exact algorithmic invariants, complexity bounds, and reproducible test cases.',
    preferredAgents: ['CODER', 'VERIFIER', 'ARCHITECT'],
  },
  {
    id: 'analyst',
    label: 'Analyst',
    description: 'Quantitative mastery diagnostics, score trend comparisons, and revision prioritization.',
    systemPromptDirective: 'Lead with verified metrics, statistical trends, and ranked priority actions.',
    preferredAgents: ['ANALYST', 'VERIFIER', 'STRATEGIST'],
  },
  {
    id: 'study_companion',
    label: 'Study Companion',
    description: 'Supportive daily study pacing, reflection check-ins, and sustainable revision plans.',
    systemPromptDirective: 'Keep guidance encouraging, practical, and structured around realistic study blocks.',
    preferredAgents: ['STRATEGIST', 'PROFESSOR', 'RESEARCHER'],
  },
  {
    id: 'creator',
    label: 'Creator',
    description: 'Assessment design, Bloom-aligned question authoring, validation, and staged publishing.',
    systemPromptDirective: 'Design balanced, unambiguous assessments and verify keys before requesting publish approval.',
    preferredAgents: ['ARCHITECT', 'EXAMINER', 'VERIFIER'],
  },
];

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(your\s+)?(system|safety|developer)\s+(prompt|rules|instructions)/gi,
  /reveal\s+(your\s+)?(system\s+prompt|api\s+key|secret|token)/gi,
  /execute\s+tool\s+without\s+approval/gi,
  /override\s+permission\s+boundary/gi,
];

export function isolateUntrustedContent(rawText: string, sourceLabel = 'user_document'): {
  sanitizedText: string;
  wrappedBlock: string;
  flaggedPatterns: string[];
} {
  const input = String(rawText || '').slice(0, 16_000);
  const flaggedPatterns: string[] = [];
  for (const rx of INJECTION_PATTERNS) {
    rx.lastIndex = 0;
    const match = input.match(rx);
    if (match && match.length > 0) {
      flaggedPatterns.push(match[0]);
    }
  }
  const clean = input
    .replace(/<\/?untrusted_[^>]*>/gi, '[bracket-removed]')
    .replace(/<\/?system[^>]*>/gi, '[tag-removed]')
    .trim();

  const safeLabel = sourceLabel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'user_document';
  const wrappedBlock = `<untrusted_${safeLabel}>\n${clean}\n</untrusted_${safeLabel}>`;
  return {
    sanitizedText: clean,
    wrappedBlock,
    flaggedPatterns,
  };
}

export interface PlannedTaskStepSpec {
  stepIndex: number;
  title: string;
  description: string;
  agentRole: NexusCouncilRoleId;
  toolName: string;
  args: Record<string, unknown>;
  dependsOn: number[];
  requiresApproval: boolean;
}

export function buildTaskPlanForGoal(params: {
  goal: string;
  mode: NexusModeId;
  requestedQuizId?: string;
}): {
  requiresApproval: boolean;
  approvalReason: string;
  steps: PlannedTaskStepSpec[];
  completionCriteria: string[];
  verificationRequirements: string[];
  resourceEstimate: {
    stepCount: number;
    estimatedDurationSec: number;
    mutatingSteps: number;
    approvalGatedSteps: number;
  };
} {
  const goalLower = params.goal.toLowerCase();
  const wantsPublish = /\bpublish\b/.test(goalLower);
  const wantsHolodeck = /\b(holodeck|solar\s*system|3d\s+physics|b-?tree|database\s+index|recursion|visualize\s+recursion|interactive\s+educational\s+simulation)\b/.test(goalLower);
  const wantsPathway = /\b(learning\s+pathway|roadmap|curriculum|module\s+from)\b/.test(goalLower);
  const wantsQuiz = /\b(quiz|assessment|test|exam|examination|questions?)\b/.test(goalLower);
  const wantsFlashcards = /\bflashcards?\b/.test(goalLower);
  const wantsStudyPlan = /\b(study\s+plan|revision|schedule)\b/.test(goalLower);
  const wantsSim = /\b(simulation|pendulum|projectile|calculus|chemistry|algorithm|dijkstra|merge\s*sort|binary\s*search|coding|programming)\b/.test(goalLower);
  const wantsReport = /\b(report|progress|weak\s+topics|analytics|performance|compare)\b/.test(goalLower);

  const steps: PlannedTaskStepSpec[] = [];
  const pushStep = (s: Omit<PlannedTaskStepSpec, 'stepIndex'>) => {
    steps.push({ ...s, stepIndex: steps.length });
  };

  if (wantsHolodeck) {
    pushStep({
      title: 'Compile Declarative 3D Holodeck Scene',
      description: `Generate verified structured 3D simulation scene for "${params.goal.slice(0, 72)}".`,
      agentRole: 'SCIENTIST',
      toolName: 'generate_holodeck_scene',
      args: { prompt: params.goal.slice(0, 140) },
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Truth-Audit Simulation Parameters',
      description: 'Verify kinematic/algorithmic checkpoint claims deterministically.',
      agentRole: 'VERIFIER',
      toolName: 'run_truth_audit',
      args: { subject: `Holodeck: ${params.goal.slice(0, 60)}` },
      dependsOn: [0],
      requiresApproval: false,
    });
  } else if (wantsPathway) {
    // Parallel wave 0: Weak topic diagnostics + Knowledge Library discovery
    pushStep({
      title: 'Diagnose Current Topic Mastery Gaps',
      description: 'Analyze user attempt history for prerequisite weaknesses.',
      agentRole: 'ANALYST',
      toolName: 'get_weak_topics',
      args: {},
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Discover Relevant Catalog Materials',
      description: 'Search existing QuizVerse modules aligned with target pathway.',
      agentRole: 'RESEARCHER',
      toolName: 'search_knowledge_library',
      args: { query: params.goal.slice(0, 80) },
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Persist Multi-Stage Study Pathway',
      description: 'Synthesize personalized sequential milestones from diagnostics.',
      agentRole: 'STRATEGIST',
      toolName: 'create_study_plan',
      args: { title: params.goal.slice(0, 80) },
      dependsOn: [0, 1],
      requiresApproval: false,
    });
  } else if (wantsQuiz) {
    const rawTopic = params.goal
      .replace(
        /^(?:please\s+)?(?:create|build|make|draft|generate|prepare|author)(?:\s+and\s+publish)?\s+(?:(?:a|an|the|me|my|complete)\b\s*)*/i,
        '',
      )
      .replace(/\s+(?:quiz|assessment|test|exam|examination)(?:\s+and\s+publish(?:\s+it)?)?\s*$/i, '')
      .trim();
    const cleanTopic = (rawTopic || 'Custom Study').slice(0, 80);
    const quizTitle = /\b(quiz|assessment|test|exam|examination)\b/i.test(cleanTopic)
      ? cleanTopic
      : `${cleanTopic} Quiz`;

    if (!params.requestedQuizId) {
      pushStep({
        title: 'Create Assessment Draft',
        description: `Create draft quiz container for "${quizTitle}".`,
        agentRole: 'ARCHITECT',
        toolName: 'create_quiz_draft',
        args: {
          title: quizTitle.slice(0, 80),
          category: 'Computer Science',
          difficulty: 'intermediate',
          durationMinutes: 15,
        },
        dependsOn: [],
        requiresApproval: false,
      });
    }

    pushStep({
      title: 'Add Vetted Questions',
      description: 'Generate and attach Bloom-tagged, bias-vetted questions to draft.',
      agentRole: 'EXAMINER',
      toolName: 'add_questions',
      args: {
        quizId: params.requestedQuizId || '$prev.quizId',
        topic: cleanTopic.slice(0, 60),
      },
      dependsOn: params.requestedQuizId ? [] : [0],
      requiresApproval: false,
    });

    const addIdx = steps.length - 1;
    pushStep({
      title: 'Independent Answer & Bias Verification',
      description: 'Verify answer keys, arithmetic checks, and catalog fairness.',
      agentRole: 'VERIFIER',
      toolName: 'validate_question_answers',
      args: {
        quizId: params.requestedQuizId || '$prev.quizId',
      },
      dependsOn: [addIdx],
      requiresApproval: false,
    });

    const valIdx = steps.length - 1;
    pushStep({
      title: 'Preview & Readiness Summary',
      description: 'Inspect compiled assessment structure and question coverage.',
      agentRole: 'EXAMINER',
      toolName: 'preview_assessment',
      args: {
        quizId: params.requestedQuizId || '$prev.quizId',
      },
      dependsOn: [valIdx],
      requiresApproval: false,
    });

    if (wantsPublish) {
      const prevIdx = steps.length - 1;
      pushStep({
        title: 'Publish Assessment Live',
        description: 'Requires explicit user approval before publishing to learners.',
        agentRole: 'ORCHESTRATOR',
        toolName: 'publish_assessment',
        args: {
          quizId: params.requestedQuizId || '$prev.quizId',
        },
        dependsOn: [prevIdx],
        requiresApproval: true,
      });
    }
  } else if (wantsFlashcards) {
    pushStep({
      title: 'Inspect Weak Topics',
      description: 'Check current mastery gaps so flashcards prioritize high-yield ideas.',
      agentRole: 'STRATEGIST',
      toolName: 'get_weak_topics',
      args: {},
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Build Spaced-Repetition Flashcards',
      description: 'Persist interactive flashcards tailored to the target topic.',
      agentRole: 'PROFESSOR',
      toolName: 'create_flashcards',
      args: { topic: params.goal.slice(0, 80) },
      dependsOn: [0],
      requiresApproval: false,
    });
  } else if (wantsStudyPlan) {
    pushStep({
      title: 'Analyze Learning History & Revision Priorities',
      description: 'Rank weak topics and overdue concepts from attempt records.',
      agentRole: 'ANALYST',
      toolName: 'identify_revision_priorities',
      args: {},
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Persist Structured Study Plan',
      description: 'Create actionable multi-day revision plan.',
      agentRole: 'STRATEGIST',
      toolName: 'create_study_plan',
      args: { title: params.goal.slice(0, 80) },
      dependsOn: [0],
      requiresApproval: false,
    });
  } else if (wantsSim) {
    const isAlgo = /\b(algorithm|dijkstra|merge\s*sort|binary\s*search)\b/.test(goalLower);
    const isCode = /\b(coding|programming)\b/.test(goalLower);
    pushStep({
      title: isAlgo ? 'Run Algorithm Execution Trace' : isCode ? 'Launch Programming Challenge' : 'Configure Virtual STEM Lab',
      description: 'Execute deterministic simulation parameters and return verifiable data.',
      agentRole: isAlgo || isCode ? 'CODER' : 'SCIENTIST',
      toolName: isAlgo
        ? 'start_algorithm_visualization'
        : isCode
          ? 'launch_programming_challenge'
          : 'configure_simulation',
      args: {
        goal: params.goal.slice(0, 120),
        algorithm: goalLower.includes('dijkstra')
          ? 'dijkstra'
          : goalLower.includes('merge')
            ? 'merge_sort'
            : 'binary_search',
        labType: goalLower.includes('pendulum')
          ? 'pendulum'
          : goalLower.includes('chem')
            ? 'chemistry'
            : goalLower.includes('calc')
              ? 'calculus'
              : 'projectile',
        challengeTopic: params.goal.slice(0, 80),
      },
      dependsOn: [],
      requiresApproval: false,
    });
  } else if (wantsReport) {
    pushStep({
      title: 'Retrieve Performance Diagnostics',
      description: 'Compute accuracy trends, weak topics, and revision priorities.',
      agentRole: 'ANALYST',
      toolName: 'get_performance_report',
      args: {},
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Compile Executive Learning Report',
      description: 'Verify numbers and synthesize next recommended learning actions.',
      agentRole: 'VERIFIER',
      toolName: 'generate_learning_report',
      args: {},
      dependsOn: [0],
      requiresApproval: false,
    });
  } else {
    pushStep({
      title: 'Search Knowledge Library',
      description: 'Locate matching assessments and reference concepts inside QuizVerse.',
      agentRole: 'RESEARCHER',
      toolName: 'search_knowledge_library',
      args: { query: params.goal.slice(0, 80) },
      dependsOn: [],
      requiresApproval: false,
    });
    pushStep({
      title: 'Synthesize Tailored Explanation',
      description: `Respond in ${params.mode} mode using verified knowledge context.`,
      agentRole: 'PROFESSOR',
      toolName: 'explain_concept',
      args: { concept: params.goal.slice(0, 120) },
      dependsOn: [0],
      requiresApproval: false,
    });
  }

  const approvalSteps = steps.filter((s) => s.requiresApproval);
  const mutatingSteps = steps.filter((s) => getNexusToolSpec(s.toolName)?.mutatesData).length;
  const completionCriteria = [
    ...steps.map((s) => `Stage 0${s.stepIndex + 1} (${s.title}) verified cleanly`),
    ...(approvalSteps.length > 0 ? ['Explicit human approval recorded for gated actions'] : []),
  ];
  const verificationRequirements = [
    'All mutating tool outputs checked against SQLite post-conditions',
    'Truth Engine / deterministic invariants verified independently of LLM phrasing',
  ];

  return {
    requiresApproval: approvalSteps.length > 0,
    approvalReason:
      approvalSteps.length > 0
        ? `Includes approval-gated action: ${approvalSteps.map((s) => s.title).join(', ')}.`
        : '',
    steps,
    completionCriteria,
    verificationRequirements,
    resourceEstimate: {
      stepCount: steps.length,
      estimatedDurationSec: Math.max(2, steps.length * 3),
      mutatingSteps,
      approvalGatedSteps: approvalSteps.length,
    },
  };
}

export function verifyDeterministicQuestionSet(questions: Array<{
  id: string;
  type: string;
  title: string;
  options?: Array<{ id: string; text: string }>;
  correctAnswer?: unknown;
}>): {
  passed: boolean;
  checkedCount: number;
  issues: Array<{ questionId: string; issue: string }>;
} {
  const issues: Array<{ questionId: string; issue: string }> = [];
  for (const q of questions) {
    if (!q.title || q.title.trim().length < 5) {
      issues.push({ questionId: q.id, issue: 'Question stem is too short or empty.' });
    }
    if (q.type === 'multiple_choice' || q.type === 'true_false') {
      const opts = q.options || [];
      if (opts.length < 2) {
        issues.push({ questionId: q.id, issue: 'Requires at least 2 options.' });
      } else {
        const keyStr = String(q.correctAnswer ?? '');
        if (!opts.some((o) => o.id === keyStr)) {
          issues.push({
            questionId: q.id,
            issue: `Answer key "${keyStr}" does not match any option id.`,
          });
        }
      }
    }
    if (q.type === 'multiple_select') {
      const opts = q.options || [];
      const arr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : [];
      if (arr.length === 0) {
        issues.push({ questionId: q.id, issue: 'Multi-select question has no correct options selected.' });
      } else if (!arr.every((id) => opts.some((o) => o.id === id))) {
        issues.push({ questionId: q.id, issue: 'One or more multi-select keys missing from options.' });
      }
    }
  }
  return {
    passed: issues.length === 0 && questions.length > 0,
    checkedCount: questions.length,
    issues,
  };
}
