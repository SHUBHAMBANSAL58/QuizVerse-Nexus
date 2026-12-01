import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { db } from './db';
import {
  executeAiTask,
  type AiTaskType,
  type CostPreference,
  type TaskComplexity,
} from './aiRouter';
import { emitDomainEvent, isFeatureEnabled } from './observability';
import { validateAiDraftQuestion } from '../src/lib/assessmentEngine';
import { computeClassicalTestTheory, evaluateSafeArithmetic } from '../src/lib/psychometrics';
import { buildQuestionGenome, summarizeAssessmentGenomeReport } from '../src/lib/questionGenome';
import {
  BLOOM_COGNITIVE_LEVELS,
  vetQuestionForBiasAndClarity,
  type BloomCognitiveLevel,
} from '../src/lib/biasVetting';
import type {
  DifficultyLevel,
  QuestionOption,
  QuestionRecord,
  QuestionType,
  UserRole,
} from '../src/types/quiz';

export type OrchestratorAgentId =
  | 'chief_curriculum_agent'
  | 'question_architect_agent'
  | 'difficulty_calibrator_agent'
  | 'answer_verification_agent'
  | 'accessibility_bias_agent'
  | 'assessment_auditor_agent'
  | 'study_coach_agent';

export type OrchestratorLifecycleState =
  | 'queued'
  | 'validating_input'
  | 'checking_permissions'
  | 'routing_model'
  | 'executing'
  | 'validating_schema'
  | 'completed'
  | 'rejected'
  | 'failed';

export interface OrchestratorAgentDescriptor {
  id: OrchestratorAgentId;
  name: string;
  stage: 'planning' | 'authoring' | 'review' | 'coaching';
  taskType: AiTaskType;
  defaultModel: string;
  costTier: 'economy' | 'balanced';
  responsibility: string;
  allowedRoles: UserRole[];
  permissionBoundary: string;
  inputSchemaSummary: string;
  outputSchemaSummary: string;
  executionLimit: string;
  evaluationCriterion: string;
}

const AUTHORING_ROLES: UserRole[] = ['creator', 'instructor', 'organization', 'admin'];
const ALL_AUTHENTICATED_ROLES: UserRole[] = ['student', 'creator', 'instructor', 'organization', 'admin'];

export const NEXUS_ORCHESTRATED_AGENTS: OrchestratorAgentDescriptor[] = [
  {
    id: 'question_architect_agent',
    name: 'Question Architect Agent',
    stage: 'authoring',
    taskType: 'question_generation',
    defaultModel: 'gemini-4-hydrogen',
    costTier: 'balanced',
    responsibility:
      'Generates unambiguous, Bloom-calibrated assessment items aligned to explicit learning objectives and routes every draft through automatic bias vetting.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Draft-only authoring boundary; cannot publish quizzes directly and blocks bias-flagged items from catalog entry.',
    inputSchemaSummary: '{ topic, difficulty, cognitiveLevel, learningObjectives[], count (1-6), sourceText? }',
    outputSchemaSummary: '{ drafts: Array<{ draftId, title, type, options[], correctAnswer, cognitiveLevel, learningObjective, biasAudit }> }',
    executionLimit: 'Clamped 1-6 items per run, 25s timeout',
    evaluationCriterion: '100% schema conformance, Bloom alignment, and biasScore >= 70.',
  },
  {
    id: 'difficulty_calibrator_agent',
    name: 'Difficulty Calibration Agent',
    stage: 'review',
    taskType: 'audit_verification',
    defaultModel: 'gemini-3.1-flash-lite',
    costTier: 'economy',
    responsibility:
      'Evaluates cognitive load, distractor plausibility, and Bloom demand to calibrate beginner/intermediate/advanced difficulty placement.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Advisory calibration output only; never mutates live quiz metadata or published items directly.',
    inputSchemaSummary: '{ questionTitle, options[], targetDifficulty, cognitiveLevel? }',
    outputSchemaSummary: '{ calibratedDifficulty, cognitiveLoadScore (0-100), distractorPlausibility (0-100), rationale, recommendations[] }',
    executionLimit: 'Single-item calibration, 18s timeout',
    evaluationCriterion: 'Explicit calibratedDifficulty enum + quantitative cognitiveLoadScore.',
  },
  {
    id: 'chief_curriculum_agent',
    name: 'Chief Curriculum & Learning Objective Agent',
    stage: 'planning',
    taskType: 'council_agent',
    defaultModel: 'gemini-4-hydrogen',
    costTier: 'balanced',
    responsibility:
      'Decomposes broad subjects or source material into measurable Bloom-aligned learning objectives and non-overlapping subtopics.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Read-only blueprint planner; cannot alter Question Bank or published assessments.',
    inputSchemaSummary: '{ topic, difficulty, cognitiveLevel, learningObjectives[]?, count (1-6), sourceText? }',
    outputSchemaSummary: '{ targetBloomLevel, objectives[], subtopics[], sequencingRationale }',
    executionLimit: 'Max 5 subtopics, 22s timeout',
    evaluationCriterion: 'Distinct subtopics with measurable action verbs.',
  },
  {
    id: 'answer_verification_agent',
    name: 'Answer Verification & Math Auditor Agent',
    stage: 'review',
    taskType: 'audit_verification',
    defaultModel: 'gemini-4-hydrogen',
    costTier: 'balanced',
    responsibility:
      'Independently checks candidate answer keys against domain truth and runs deterministic safe arithmetic checks.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Read-only verification flags; never alters answer keys silently.',
    inputSchemaSummary: '{ questionTitle, options[], correctAnswer, explanation? }',
    outputSchemaSummary: '{ agreesWithKey, confidence (0-100), keyNotes, deterministicMath? }',
    executionLimit: 'Single-item audit, 18s timeout',
    evaluationCriterion: 'Zero arithmetic contradictions and explicit agreement verdict.',
  },
  {
    id: 'accessibility_bias_agent',
    name: 'Accessibility & Bias Auditor Agent',
    stage: 'review',
    taskType: 'council_agent',
    defaultModel: 'gemini-3.1-flash-lite',
    costTier: 'economy',
    responsibility:
      'Combines deterministic fairness rules with AI linguistic screening for bias, idioms, double-negatives, and readability clarity.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Advisory bias & accessibility audit; surfaces deterministic flags cleanly.',
    inputSchemaSummary: '{ questionTitle, options[], explanation?, learningObjective? }',
    outputSchemaSummary: '{ passed, biasScore (0-100), clarityScore (0-100), deterministicAudit, aiNotes, rewriteHints[] }',
    executionLimit: 'Single-item screening, 22s timeout',
    evaluationCriterion: 'Zero severe demographic/ableist bias and clarityScore >= 75.',
  },
  {
    id: 'assessment_auditor_agent',
    name: 'Assessment Auditor Agent',
    stage: 'review',
    taskType: 'audit_verification',
    defaultModel: 'gemini-3.1-flash-lite',
    costTier: 'economy',
    responsibility:
      'Audits full quizzes or draft batches before marketplace publishing for statistical validity, distractor plausibility, discrimination strength, answer-key balance, and Question Genome coverage.',
    allowedRoles: AUTHORING_ROLES,
    permissionBoundary:
      'Pre-publish diagnostic auditor; inspects creator-owned quizzes and never mutates quiz visibility or keys autonomously.',
    inputSchemaSummary: '{ quizId?, questions[]?, questionTitle?, options[]? }',
    outputSchemaSummary: '{ publishReady, statisticalValidityScore, distractorQualityScore, estimatedDiscrimination, sampleSizeAttempts, itemFindings[], recommendations[], genomeSummary? }',
    executionLimit: 'Quiz-level statistical & distractor audit, 20s timeout',
    evaluationCriterion: 'Validates distractor structure, key distribution, and CTT/structural discrimination before publishing.',
  },
  {
    id: 'study_coach_agent',
    name: 'Study Coach & Retention Agent',
    stage: 'coaching',
    taskType: 'study_chat',
    defaultModel: 'gemini-3.1-flash-lite',
    costTier: 'economy',
    responsibility:
      'Identifies common conceptual pitfalls for a topic and builds an actionable spaced-repetition study plan.',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    permissionBoundary:
      'Advisory learner coaching only; never accesses other learners data or answers.',
    inputSchemaSummary: '{ topic, difficulty, sourceText? }',
    outputSchemaSummary: '{ commonMisconceptions[], retentionTip, spacedReviewPlan[] }',
    executionLimit: 'Max 4 misconceptions, 22s timeout',
    evaluationCriterion: 'Concrete misconceptions paired with spaced-repetition intervals.',
  },
];

const ALLOWED_BLOOM_SET = new Set<BloomCognitiveLevel>(BLOOM_COGNITIVE_LEVELS.map((b) => b.id));

export function getOrchestratorAgentDescriptor(agentId: string): OrchestratorAgentDescriptor | undefined {
  return NEXUS_ORCHESTRATED_AGENTS.find((a) => a.id === agentId);
}

export function checkAgentPermissionBoundary(
  agentId: OrchestratorAgentId,
  userRole: UserRole,
): { allowed: boolean; boundary: string; reason?: string } {
  const spec = getOrchestratorAgentDescriptor(agentId);
  if (!spec) {
    return {
      allowed: false,
      boundary: 'Unknown agent identifier.',
      reason: `Agent "${agentId}" is not registered in Nexus Agent Orchestrator.`,
    };
  }
  if (!spec.allowedRoles.includes(userRole)) {
    return {
      allowed: false,
      boundary: spec.permissionBoundary,
      reason: `Role "${userRole}" is outside permission boundary for ${spec.name} (requires: ${spec.allowedRoles.join(', ')}).`,
    };
  }
  return { allowed: true, boundary: spec.permissionBoundary };
}

export interface NormalizedOrchestratorInput {
  topic: string;
  sourceText: string;
  difficulty: DifficultyLevel;
  cognitiveLevel: BloomCognitiveLevel;
  learningObjectives: string[];
  count: number;
  questionTitle: string;
  options: QuestionOption[];
  correctAnswer: string;
  explanation: string;
  quizId: string;
  questions: Array<Record<string, unknown>>;
}

export function validateOrchestratorInput(
  agentId: OrchestratorAgentId,
  raw: Record<string, unknown> | undefined,
): { valid: boolean; errors: string[]; normalized: NormalizedOrchestratorInput } {
  const body = raw || {};
  const errors: string[] = [];

  const topic = String(body.topic || '').trim().slice(0, 160);
  const sourceText = String(body.sourceText || '').trim().slice(0, 12_000);
  const rawDiff = String(body.difficulty || 'intermediate').toLowerCase();
  const difficulty: DifficultyLevel =
    rawDiff === 'beginner' || rawDiff === 'intermediate' || rawDiff === 'advanced'
      ? rawDiff
      : 'intermediate';

  const rawBloom = String(body.cognitiveLevel || 'analyze').toLowerCase() as BloomCognitiveLevel;
  const cognitiveLevel: BloomCognitiveLevel = ALLOWED_BLOOM_SET.has(rawBloom) ? rawBloom : 'analyze';

  const learningObjectives = Array.isArray(body.learningObjectives)
    ? body.learningObjectives.map((o) => String(o).trim()).filter(Boolean).slice(0, 6)
    : typeof body.learningObjectives === 'string'
      ? body.learningObjectives
          .split(/[\n;]+/)
          .map((o) => o.trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];

  const count = Math.min(6, Math.max(1, Number(body.count) || 3));
  const questionTitle = String(body.questionTitle || '').trim().slice(0, 1200);
  const correctAnswer = String(body.correctAnswer || '').trim().slice(0, 300);
  const explanation = String(body.explanation || '').trim().slice(0, 2000);
  const quizId = String(body.quizId || '').trim().slice(0, 120);
  const questions = Array.isArray(body.questions)
    ? (body.questions.filter((q) => q && typeof q === 'object') as Array<Record<string, unknown>>).slice(0, 60)
    : [];

  const options: QuestionOption[] = Array.isArray(body.options)
    ? body.options
        .slice(0, 8)
        .map((o: unknown, idx: number) => {
          if (typeof o === 'string') {
            return { id: String.fromCharCode(97 + idx), text: o.trim() };
          }
          const rec = (o || {}) as Record<string, unknown>;
          return {
            id: String(rec.id || String.fromCharCode(97 + idx)),
            text: String(rec.text || '').trim(),
          };
        })
        .filter((o) => o.text.length > 0)
    : typeof body.optionsText === 'string'
      ? body.optionsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 8)
          .map((text, idx) => ({ id: String.fromCharCode(97 + idx), text }))
      : [];

  if (
    agentId === 'question_architect_agent' ||
    agentId === 'chief_curriculum_agent' ||
    agentId === 'study_coach_agent'
  ) {
    if (!topic && !sourceText && learningObjectives.length === 0) {
      errors.push('Provide a topic (min 3 chars), learning objectives, or source notes.');
    }
    if (topic && topic.length < 3 && learningObjectives.length === 0 && !sourceText) {
      errors.push('Topic must be at least 3 characters.');
    }
  }

  if (
    agentId === 'difficulty_calibrator_agent' ||
    agentId === 'answer_verification_agent' ||
    agentId === 'accessibility_bias_agent'
  ) {
    if (questionTitle.length < 8) {
      errors.push('Provide a questionTitle (at least 8 characters) for review or calibration.');
    }
    if (agentId === 'answer_verification_agent' && !correctAnswer) {
      errors.push('Provide a candidate correctAnswer to verify.');
    }
  }

  if (agentId === 'assessment_auditor_agent') {
    if (!quizId && questions.length === 0 && questionTitle.length < 8) {
      errors.push('Provide a quizId, draft questions array, or questionTitle to audit.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      topic: topic || learningObjectives[0] || 'Provided Study Material',
      sourceText,
      difficulty,
      cognitiveLevel,
      learningObjectives,
      count,
      questionTitle,
      options,
      correctAnswer,
      explanation,
      quizId,
      questions,
    },
  };
}

export function validateAgentOutputSchema(
  agentId: OrchestratorAgentId,
  output: Record<string, unknown>,
): { valid: boolean; schemaName: string; issues: string[] } {
  const issues: string[] = [];
  switch (agentId) {
    case 'question_architect_agent': {
      const drafts = Array.isArray(output.drafts) ? output.drafts : [];
      if (drafts.length === 0) issues.push('Expected at least 1 generated question draft.');
      for (const d of drafts) {
        const rec = d as Record<string, unknown>;
        if (!rec.title || String(rec.title).length < 5) issues.push('Draft missing valid stem.');
        if (!rec.cognitiveLevel || !ALLOWED_BLOOM_SET.has(String(rec.cognitiveLevel) as BloomCognitiveLevel)) {
          issues.push('Draft missing valid Bloom cognitiveLevel.');
        }
      }
      return { valid: issues.length === 0, schemaName: 'QuestionArchitectOutputV1', issues };
    }
    case 'difficulty_calibrator_agent': {
      if (!['beginner', 'intermediate', 'advanced'].includes(String(output.calibratedDifficulty))) {
        issues.push('Missing calibratedDifficulty enum.');
      }
      if (typeof output.cognitiveLoadScore !== 'number') {
        issues.push('Missing numeric cognitiveLoadScore.');
      }
      if (!output.rationale) issues.push('Missing calibration rationale.');
      return { valid: issues.length === 0, schemaName: 'DifficultyCalibrationOutputV1', issues };
    }
    case 'chief_curriculum_agent': {
      if (!Array.isArray(output.objectives) || output.objectives.length === 0) {
        issues.push('Expected non-empty learning objectives array.');
      }
      if (!Array.isArray(output.subtopics) || output.subtopics.length === 0) {
        issues.push('Expected non-empty subtopics array.');
      }
      return { valid: issues.length === 0, schemaName: 'CurriculumBlueprintOutputV1', issues };
    }
    case 'answer_verification_agent': {
      if (typeof output.agreesWithKey !== 'boolean') issues.push('Expected boolean agreesWithKey.');
      if (typeof output.confidence !== 'number') issues.push('Expected numeric confidence.');
      if (!output.keyNotes) issues.push('Expected verification keyNotes.');
      return { valid: issues.length === 0, schemaName: 'AnswerVerificationOutputV1', issues };
    }
    case 'accessibility_bias_agent': {
      if (typeof output.passed !== 'boolean') issues.push('Expected boolean passed.');
      if (typeof output.biasScore !== 'number' || typeof output.clarityScore !== 'number') {
        issues.push('Expected numeric biasScore and clarityScore.');
      }
      return { valid: issues.length === 0, schemaName: 'AccessibilityBiasAuditOutputV1', issues };
    }
    case 'assessment_auditor_agent': {
      if (typeof output.publishReady !== 'boolean') issues.push('Expected boolean publishReady.');
      if (typeof output.statisticalValidityScore !== 'number') {
        issues.push('Expected numeric statisticalValidityScore.');
      }
      if (typeof output.distractorQualityScore !== 'number') {
        issues.push('Expected numeric distractorQualityScore.');
      }
      if (!Array.isArray(output.itemFindings)) issues.push('Expected itemFindings array.');
      if (!Array.isArray(output.recommendations)) issues.push('Expected recommendations array.');
      return { valid: issues.length === 0, schemaName: 'AssessmentAuditOutputV1', issues };
    }
    case 'study_coach_agent': {
      if (!Array.isArray(output.commonMisconceptions)) issues.push('Expected commonMisconceptions array.');
      if (!output.retentionTip) issues.push('Expected retentionTip string.');
      return { valid: issues.length === 0, schemaName: 'StudyCoachRetentionOutputV1', issues };
    }
  }
}

export interface OrchestratorLifecycleStep {
  step: OrchestratorLifecycleState;
  status: 'completed' | 'failed' | 'skipped';
  detail: string;
  atIso: string;
}

export interface OrchestratorExecutionResult {
  orchestrationId: string;
  agentId: OrchestratorAgentId;
  agentName: string;
  lifecycleState: OrchestratorLifecycleState;
  lifecycleSteps: OrchestratorLifecycleStep[];
  permissionCheck: {
    allowed: boolean;
    boundary: string;
    actorRole: UserRole;
  };
  routing: {
    costPreference: CostPreference;
    selectedModel: string;
    primaryModel: string;
    fallbackUsed: boolean;
    retryCount: number;
    routingReason: string;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
  schemaValidation: {
    valid: boolean;
    schemaName: string;
    issues: string[];
  };
  output: Record<string, unknown>;
}

export class OrchestratorError extends Error {
  statusCode: number;
  details?: unknown;
  constructor(message: string, statusCode: number, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export async function executeNexusAgent(params: {
  userId: string;
  userRole: UserRole;
  agentId: OrchestratorAgentId;
  input: Record<string, unknown> | undefined;
  costPreference?: CostPreference;
  complexityTier?: TaskComplexity;
}): Promise<OrchestratorExecutionResult> {
  if (!isFeatureEnabled('ai_council_enabled')) {
    throw new OrchestratorError('Nexus Agent Orchestrator is currently disabled by administrator.', 403);
  }

  const orchestrationId = crypto.randomUUID();
  const steps: OrchestratorLifecycleStep[] = [
    {
      step: 'queued',
      status: 'completed',
      detail: `Queued execution for ${params.agentId}.`,
      atIso: new Date().toISOString(),
    },
  ];

  // 1. Permission boundary check
  const perm = checkAgentPermissionBoundary(params.agentId, params.userRole);
  steps.push({
    step: 'checking_permissions',
    status: perm.allowed ? 'completed' : 'failed',
    detail: perm.allowed ? `Verified boundary: ${perm.boundary}` : perm.reason || 'Permission denied.',
    atIso: new Date().toISOString(),
  });
  if (!perm.allowed) {
    throw new OrchestratorError(perm.reason || 'Permission boundary violation.', 403, {
      lifecycleSteps: steps,
      boundary: perm.boundary,
    });
  }

  // 2. Input validation
  const validation = validateOrchestratorInput(params.agentId, params.input);
  steps.push({
    step: 'validating_input',
    status: validation.valid ? 'completed' : 'failed',
    detail: validation.valid
      ? 'Input payload passed schema validation.'
      : validation.errors.join(' '),
    atIso: new Date().toISOString(),
  });
  if (!validation.valid) {
    throw new OrchestratorError(validation.errors.join(' '), 400, {
      lifecycleSteps: steps,
      errors: validation.errors,
    });
  }

  const spec = getOrchestratorAgentDescriptor(params.agentId)!;
  const costPreference: CostPreference = params.costPreference || 'balanced';
  const complexityTier: TaskComplexity =
    params.complexityTier ||
    (validation.normalized.difficulty === 'advanced'
      ? 'high'
      : validation.normalized.difficulty === 'beginner'
        ? 'low'
        : 'medium');

  steps.push({
    step: 'routing_model',
    status: 'completed',
    detail: `Routing via Multi-Model Intelligence Router (${costPreference} profile, complexity=${complexityTier}).`,
    atIso: new Date().toISOString(),
  });

  const n = validation.normalized;
  const bloomMeta =
    BLOOM_COGNITIVE_LEVELS.find((b) => b.id === n.cognitiveLevel) || BLOOM_COGNITIVE_LEVELS[3];

  const existingTitles = (
    db.prepare('SELECT title FROM questions ORDER BY created_at DESC LIMIT 120').all() as Array<{ title: string }>
  ).map((r) => r.title);

  // 3. Execute specialized agent through Multi-Model Intelligence Router
  let routerResult: Awaited<ReturnType<typeof executeAiTask<Record<string, unknown>>>>;

  if (params.agentId === 'question_architect_agent') {
    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Generate ${n.count} high-quality, unambiguous quiz questions for topic "${n.topic}".`,
            n.learningObjectives.length > 0
              ? `Specific Learning Objectives:\n- ${n.learningObjectives.join('\n- ')}`
              : '',
            `Target Bloom Cognitive Level: ${bloomMeta.label} (${bloomMeta.description}; verbs: ${bloomMeta.actionVerbs.join(', ')}).`,
            `Target Difficulty: ${n.difficulty}.`,
            'Rules: Self-contained, culturally neutral, bias-free stems; 4 plausible options a..d for multiple_choice; include cognitiveLevel and learningObjective.',
            n.sourceText ? `Source Notes:\n${n.sourceText.slice(0, 8000)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction:
              'You are the Question Architect Agent. Produce crisp, unambiguous, bias-free assessment items calibrated to the requested Bloom taxonomy level in strict JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  title: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: { id: { type: Type.STRING }, text: { type: Type.STRING } },
                    },
                  },
                  correctAnswer: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                  cognitiveLevel: { type: Type.STRING },
                  topic: { type: Type.STRING },
                  subtopic: { type: Type.STRING },
                  marks: { type: Type.NUMBER },
                  learningObjective: { type: Type.STRING },
                },
              },
            },
          },
        });
        const rawArr = JSON.parse((response.text ?? '[]').trim());
        const items = Array.isArray(rawArr) ? (rawArr as Array<Record<string, unknown>>).slice(0, n.count) : [];
        const drafts = items.map((item) => {
          const rawType = String(item.type || 'multiple_choice') as QuestionType;
          const type: QuestionType =
            rawType === 'true_false' || rawType === 'short_answer' || rawType === 'multiple_choice'
              ? rawType
              : 'multiple_choice';
          const options: QuestionOption[] = Array.isArray(item.options)
            ? item.options.map((o: Record<string, unknown>, idx: number) => ({
                id: String(o.id || String.fromCharCode(97 + idx)),
                text: String(o.text || '').trim(),
              }))
            : [];
          const rawD = String(item.difficulty || n.difficulty);
          const diff: DifficultyLevel =
            rawD === 'beginner' || rawD === 'intermediate' || rawD === 'advanced' ? rawD : n.difficulty;
          const rawB = String(item.cognitiveLevel || n.cognitiveLevel).toLowerCase() as BloomCognitiveLevel;
          const cogLevel = ALLOWED_BLOOM_SET.has(rawB) ? rawB : n.cognitiveLevel;
          const base = {
            id: `orch-${crypto.randomUUID().slice(0, 10)}`,
            type,
            title: String(item.title || '').trim(),
            description: '',
            options,
            correctAnswer: String(item.correctAnswer ?? ''),
            explanation: String(item.explanation || '').trim(),
            difficulty: diff,
            topic: String(item.topic || n.topic).trim(),
            subtopic: String(item.subtopic || '').trim(),
            marks: Math.max(1, Math.min(10, Number(item.marks) || 2)),
            learningObjective: String(item.learningObjective || n.learningObjectives[0] || '').trim(),
          };
          const biasAudit = vetQuestionForBiasAndClarity({
            title: base.title,
            options: base.options,
            explanation: base.explanation,
            learningObjective: base.learningObjective,
          });
          const val = validateAiDraftQuestion(base, existingTitles);
          const questionGenome = buildQuestionGenome({
            difficulty: base.difficulty,
            cognitiveLevel: cogLevel,
            learningObjective: base.learningObjective,
            sourceOrigin: 'question_architect_agent',
            topic: base.topic,
            isAiDraft: true,
          });
          return {
            ...base,
            draftId: base.id,
            cognitiveLevel: cogLevel,
            sourceOrigin: questionGenome.sourceOrigin,
            questionGenome,
            biasAudit,
            validation: val,
            catalogEligible: biasAudit.passed && val.valid,
          };
        });
        return { result: { drafts }, rawResponse: response };
      },
    });
  } else if (params.agentId === 'difficulty_calibrator_agent') {
    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Calibrate this assessment question:`,
            `Stem: ${n.questionTitle}`,
            n.options.length > 0 ? `Options: ${JSON.stringify(n.options)}` : '',
            `Author Target Difficulty: ${n.difficulty}`,
            `Target Bloom Level: ${n.cognitiveLevel}`,
            'Return calibratedDifficulty (beginner|intermediate|advanced), cognitiveLoadScore (0-100), distractorPlausibility (0-100), rationale, and up to 3 recommendations.',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction:
              'You are the Difficulty Calibration Agent. Assess cognitive load, reasoning depth, and distractor plausibility objectively.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                calibratedDifficulty: { type: Type.STRING },
                cognitiveLoadScore: { type: Type.NUMBER },
                distractorPlausibility: { type: Type.NUMBER },
                rationale: { type: Type.STRING },
                recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        const rawD = String(parsed.calibratedDifficulty || n.difficulty).toLowerCase();
        const calibratedDifficulty: DifficultyLevel =
          rawD === 'beginner' || rawD === 'intermediate' || rawD === 'advanced' ? rawD : n.difficulty;
        return {
          result: {
            calibratedDifficulty,
            cognitiveLoadScore: Math.max(0, Math.min(100, Math.round(Number(parsed.cognitiveLoadScore ?? 65)))),
            distractorPlausibility: Math.max(0, Math.min(100, Math.round(Number(parsed.distractorPlausibility ?? 75)))),
            rationale: String(parsed.rationale || 'Evaluated cognitive demand and distractor balance.'),
            recommendations: Array.isArray(parsed.recommendations)
              ? parsed.recommendations.map(String).slice(0, 3)
              : [],
          },
          rawResponse: response,
        };
      },
    });
  } else if (params.agentId === 'chief_curriculum_agent') {
    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Build a Bloom-aligned curriculum blueprint for "${n.topic}" (${n.difficulty}, target Bloom=${bloomMeta.label}).`,
            n.learningObjectives.length > 0 ? `Seed Objectives: ${n.learningObjectives.join('; ')}` : '',
            n.sourceText ? `Source Excerpt:\n${n.sourceText.slice(0, 5000)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction:
              'You are the Chief Curriculum Agent. Produce crisp measurable objectives and distinct subtopics.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                targetBloomLevel: { type: Type.STRING },
                objectives: { type: Type.ARRAY, items: { type: Type.STRING } },
                subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                sequencingRationale: { type: Type.STRING },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        return {
          result: {
            targetBloomLevel: String(parsed.targetBloomLevel || bloomMeta.label),
            objectives: Array.isArray(parsed.objectives) && parsed.objectives.length > 0
              ? parsed.objectives.map(String).slice(0, 5)
              : n.learningObjectives.length > 0
                ? n.learningObjectives
                : [`Demonstrate ${bloomMeta.id}-level mastery of ${n.topic}`],
            subtopics: Array.isArray(parsed.subtopics) && parsed.subtopics.length > 0
              ? parsed.subtopics.map(String).slice(0, 5)
              : [n.topic],
            sequencingRationale: String(parsed.sequencingRationale || 'Ordered from foundational invariants to applied analysis.'),
          },
          rawResponse: response,
        };
      },
    });
  } else if (params.agentId === 'answer_verification_agent') {
    let deterministicMath: { expression: string; result: number } | null = null;
    const exprMatch = n.questionTitle.match(/(\(?-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+)/);
    if (exprMatch) {
      const val = evaluateSafeArithmetic(exprMatch[1]);
      if (val !== null) deterministicMath = { expression: exprMatch[1].trim(), result: val };
    }

    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Verify candidate answer key for correctness:`,
            `Stem: ${n.questionTitle}`,
            n.options.length > 0 ? `Options: ${JSON.stringify(n.options)}` : '',
            `Proposed Answer Key: ${n.correctAnswer}`,
            n.explanation ? `Author Explanation: ${n.explanation}` : '',
            deterministicMath ? `Deterministic Arithmetic Check: ${deterministicMath.expression} = ${deterministicMath.result}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction: 'You are the Answer Verification Agent. Audit factual and logical key correctness.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                agreesWithKey: { type: Type.BOOLEAN },
                confidence: { type: Type.NUMBER },
                keyNotes: { type: Type.STRING },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        return {
          result: {
            agreesWithKey: Boolean(parsed.agreesWithKey),
            confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence ?? 85)))),
            keyNotes: String(parsed.keyNotes || 'Answer key reviewed.'),
            deterministicMath,
          },
          rawResponse: response,
        };
      },
    });
  } else if (params.agentId === 'accessibility_bias_agent') {
    const deterministicAudit = vetQuestionForBiasAndClarity({
      title: n.questionTitle,
      options: n.options,
      explanation: n.explanation,
      learningObjective: n.learningObjectives[0],
    });
    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Audit this question for subtle cultural, gender, socioeconomic, or ableist bias, plus readability & clarity (0-100):`,
            `Stem: ${n.questionTitle}`,
            n.options.length > 0 ? `Options: ${JSON.stringify(n.options)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction:
              'You are the Accessibility & Bias Auditor Agent. Flag any bias or confusing phrasing and return up to 3 concrete rewrite hints.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                biasDetected: { type: Type.BOOLEAN },
                clarityScore: { type: Type.NUMBER },
                aiNotes: { type: Type.STRING },
                rewriteHints: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        const aiBias = Boolean(parsed.biasDetected);
        const passed = deterministicAudit.passed && !aiBias;
        const aiClarity = Math.max(0, Math.min(100, Math.round(Number(parsed.clarityScore ?? deterministicAudit.clarityScore))));
        return {
          result: {
            passed,
            biasScore: aiBias ? Math.min(deterministicAudit.biasScore, 55) : deterministicAudit.biasScore,
            clarityScore: Math.round((deterministicAudit.clarityScore + aiClarity) / 2),
            deterministicAudit,
            aiNotes: String(parsed.aiNotes || 'Accessibility and bias review completed.'),
            rewriteHints: Array.isArray(parsed.rewriteHints) ? parsed.rewriteHints.map(String).slice(0, 3) : [],
          },
          rawResponse: response,
        };
      },
    });
  } else if (params.agentId === 'assessment_auditor_agent') {
    const tAuditStart = Date.now();
    let auditedTitle = n.topic || 'Draft Assessment';
    let parsedAttempts: Array<{
      percentage: number;
      answers: Record<string, unknown>;
      evaluations: Array<{ questionId: string; isCorrect: boolean }>;
    }> = [];
    let auditQuestions: QuestionRecord[] = [];

    if (n.quizId) {
      const quizRow = db
        .prepare('SELECT id, creator_id, title FROM quizzes WHERE id = ?')
        .get(n.quizId) as { id: string; creator_id: string; title: string } | undefined;
      if (!quizRow) {
        throw new OrchestratorError('Quiz not found for pre-publish audit.', 404);
      }
      if (quizRow.creator_id !== params.userId && params.userRole !== 'admin') {
        throw new OrchestratorError('Permission denied: you may only audit quizzes you own.', 403);
      }
      auditedTitle = quizRow.title;

      const qRows = db
        .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
        .all(n.quizId) as Array<Record<string, unknown>>;

      auditQuestions = qRows.map((r) => {
        const parsedOptions = (() => {
          try {
            return JSON.parse(String(r.options_json || '[]')) as QuestionOption[];
          } catch {
            return [];
          }
        })();
        const parsedCorrect = (() => {
          try {
            return JSON.parse(String(r.correct_answer_json || '""'));
          } catch {
            return String(r.correct_answer_json || '');
          }
        })();
        const difficulty = (String(r.difficulty || 'intermediate') as DifficultyLevel);
        const cognitiveLevel = String(r.cognitive_level || 'apply') as BloomCognitiveLevel;
        const sourceOrigin = String(r.source_origin || (r.is_ai_draft ? 'ai_draft' : 'manual'));
        const learningObjective = String(r.learning_objective || '');
        const topic = String(r.topic || 'General');
        return {
          id: String(r.id),
          quizId: String(r.quiz_id || ''),
          creatorId: String(r.creator_id),
          type: String(r.type || 'multiple_choice') as QuestionType,
          title: String(r.title || ''),
          description: String(r.description || ''),
          options: parsedOptions,
          correctAnswer: parsedCorrect,
          explanation: String(r.explanation || ''),
          difficulty,
          topic,
          subtopic: String(r.subtopic || ''),
          marks: Number(r.marks) || 1,
          negativeMarks: Number(r.negative_marks) || 0,
          partialCredit: Boolean(r.partial_credit),
          timeLimitSec: r.time_limit_sec ? Number(r.time_limit_sec) : null,
          mediaUrl: String(r.media_url || ''),
          mediaType: '',
          tags: [],
          learningObjective,
          cognitiveLevel,
          sourceOrigin,
          questionGenome: buildQuestionGenome({
            difficulty,
            cognitiveLevel,
            learningObjective,
            sourceOrigin,
            topic,
            isAiDraft: Boolean(r.is_ai_draft),
          }),
          inQuestionBank: Boolean(r.in_question_bank),
          isAiDraft: Boolean(r.is_ai_draft),
          aiSourceRef: String(r.ai_source_ref || ''),
          version: Number(r.version) || 1,
          position: Number(r.position) || 0,
        };
      });

      const attemptRows = db
        .prepare("SELECT percentage, answers_json, analysis_json FROM attempts WHERE quiz_id = ? AND status IN ('submitted', 'expired') LIMIT 100")
        .all(n.quizId) as Array<{ percentage: number; answers_json: string; analysis_json: string }>;

      parsedAttempts = attemptRows.map((a) => {
        const analysis = (() => {
          try {
            return JSON.parse(String(a.analysis_json || '{}')) as {
              evaluations?: Array<{ questionId: string; isCorrect: boolean }>;
            };
          } catch {
            return {};
          }
        })();
        const answers = (() => {
          try {
            return JSON.parse(String(a.answers_json || '{}')) as Record<string, unknown>;
          } catch {
            return {};
          }
        })();
        return {
          percentage: Number(a.percentage) || 0,
          answers,
          evaluations: analysis.evaluations || [],
        };
      });
    } else if (n.questions.length > 0) {
      auditQuestions = n.questions.map((rawQ, idx) => {
        const opts = Array.isArray(rawQ.options)
          ? rawQ.options.map((o: unknown, oIdx: number) =>
              typeof o === 'string'
                ? { id: String.fromCharCode(97 + oIdx), text: o }
                : {
                    id: String((o as Record<string, unknown>).id || String.fromCharCode(97 + oIdx)),
                    text: String((o as Record<string, unknown>).text || ''),
                  },
            )
          : [];
        const difficulty = (String(rawQ.difficulty || n.difficulty) as DifficultyLevel);
        const cognitiveLevel = String(rawQ.cognitiveLevel || n.cognitiveLevel) as BloomCognitiveLevel;
        const topic = String(rawQ.topic || n.topic || 'General');
        return {
          id: String(rawQ.id || `draft-${idx + 1}`),
          quizId: null,
          creatorId: params.userId,
          type: String(rawQ.type || 'multiple_choice') as QuestionType,
          title: String(rawQ.title || ''),
          description: '',
          options: opts,
          correctAnswer: rawQ.correctAnswer ?? '',
          explanation: String(rawQ.explanation || ''),
          difficulty,
          topic,
          subtopic: '',
          marks: Number(rawQ.marks) || 1,
          negativeMarks: 0,
          partialCredit: false,
          timeLimitSec: null,
          mediaUrl: '',
          mediaType: '',
          tags: [],
          learningObjective: String(rawQ.learningObjective || ''),
          cognitiveLevel,
          sourceOrigin: String(rawQ.sourceOrigin || 'manual'),
          questionGenome: buildQuestionGenome({
            difficulty,
            cognitiveLevel,
            learningObjective: String(rawQ.learningObjective || ''),
            sourceOrigin: String(rawQ.sourceOrigin || 'manual'),
            topic,
          }),
          inQuestionBank: false,
          isAiDraft: false,
          aiSourceRef: '',
          version: 1,
          position: idx,
        };
      });
    } else {
      auditQuestions = [
        {
          id: 'single-item-audit',
          quizId: null,
          creatorId: params.userId,
          type: n.options.length > 0 ? 'multiple_choice' : 'short_answer',
          title: n.questionTitle,
          description: '',
          options: n.options,
          correctAnswer: n.correctAnswer || (n.options[0]?.id ?? ''),
          explanation: n.explanation,
          difficulty: n.difficulty,
          topic: n.topic,
          subtopic: '',
          marks: 2,
          negativeMarks: 0,
          partialCredit: false,
          timeLimitSec: null,
          mediaUrl: '',
          mediaType: '',
          tags: [],
          learningObjective: n.learningObjectives[0] || '',
          cognitiveLevel: n.cognitiveLevel,
          sourceOrigin: 'manual',
          inQuestionBank: false,
          isAiDraft: false,
          aiSourceRef: '',
          version: 1,
          position: 0,
        },
      ];
    }

    const ctt = computeClassicalTestTheory(n.quizId || 'draft-audit', auditQuestions, parsedAttempts);
    const genomeSummary = summarizeAssessmentGenomeReport(auditQuestions);
    const cttById = new Map(ctt.items.map((s) => [s.questionId, s]));

    // Answer key balance check across multiple-choice questions
    const keyCounts: Record<string, number> = {};
    let mcTotal = 0;
    let distractorScoreSum = 0;
    let distractorItemCount = 0;

    const itemFindings = auditQuestions.map((q) => {
      const issues: string[] = [];
      const biasAudit = vetQuestionForBiasAndClarity({
        title: q.title,
        options: q.options,
        explanation: q.explanation,
        learningObjective: q.learningObjective,
      });
      if (!biasAudit.passed) {
        issues.push(`Bias/fairness gate flagged: ${biasAudit.flags.join('; ')}`);
      }

      let itemDistractorScore = 88;
      if (q.type === 'multiple_choice' || q.type === 'multiple_select') {
        mcTotal += 1;
        const keyStr = Array.isArray(q.correctAnswer)
          ? q.correctAnswer.join(',')
          : String(q.correctAnswer || '');
        if (keyStr) keyCounts[keyStr] = (keyCounts[keyStr] || 0) + 1;

        const texts = q.options.map((o) => o.text.trim()).filter(Boolean);
        if (texts.length < 3) {
          issues.push(`Only ${texts.length} options provided; add 3-4 plausible distractors.`);
          itemDistractorScore -= 35;
        }
        const uniqueTexts = new Set(texts.map((t) => t.toLowerCase()));
        if (uniqueTexts.size < texts.length) {
          issues.push('Duplicate distractor wording detected.');
          itemDistractorScore -= 28;
        }
        const lengths = texts.map((t) => t.length);
        const minLen = lengths.length > 0 ? Math.min(...lengths) : 0;
        const maxLen = lengths.length > 0 ? Math.max(...lengths) : 0;
        if (texts.length >= 3 && maxLen > Math.max(24, minLen * 3.2)) {
          issues.push('Option length imbalance may cue test-wise guessing.');
          itemDistractorScore -= 14;
        }
        distractorScoreSum += Math.max(20, itemDistractorScore);
        distractorItemCount += 1;
      }

      if (!q.explanation || q.explanation.trim().length < 10) {
        issues.push('Missing detailed rationale/explanation for post-attempt feedback.');
      }

      const cttStat = cttById.get(q.id);
      const hasObservedDiscrimination = parsedAttempts.length >= 2 && cttStat;
      const estimatedDiscrimination = hasObservedDiscrimination
        ? cttStat!.discriminationIndex
        : Number(
            Math.max(
              0.12,
              Math.min(0.65, 0.42 - issues.length * 0.09 + (q.learningObjective.length >= 8 ? 0.08 : 0)),
            ).toFixed(2),
          );

      if (hasObservedDiscrimination && cttStat!.discriminationIndex < 0.15) {
        issues.push(
          `Low observed discrimination (D=${cttStat!.discriminationIndex}); item does not separate high vs low scorers well.`,
        );
      }

      const status: 'healthy' | 'warning' | 'critical' =
        !biasAudit.passed || itemDistractorScore < 60
          ? 'critical'
          : issues.length > 0
            ? 'warning'
            : 'healthy';

      return {
        questionId: q.id,
        title: q.title.slice(0, 110),
        cognitiveLevel: q.questionGenome?.cognitiveLevel || q.cognitiveLevel || 'apply',
        distractorScore: Math.max(20, itemDistractorScore),
        estimatedDiscrimination,
        status,
        issues,
      };
    });

    const distractorQualityScore =
      distractorItemCount > 0 ? Math.round(distractorScoreSum / distractorItemCount) : 85;
    const avgDiscrimination =
      itemFindings.length > 0
        ? Number(
            (
              itemFindings.reduce((sum, item) => sum + item.estimatedDiscrimination, 0) /
              itemFindings.length
            ).toFixed(2),
          )
        : 0;

    // Statistical validity score blends item count sufficiency, key balance, KR-20 reliability (when attempts exist), and low critical issues
    let statisticalValidityScore = 86;
    const recommendations: string[] = [];

    if (auditQuestions.length < 3) {
      statisticalValidityScore -= 24;
      recommendations.push(
        `Quiz currently has ${auditQuestions.length} item(s); add at least ${3 - auditQuestions.length} more item(s) for stable score reliability.`,
      );
    }
    if (mcTotal >= 3) {
      const maxKeyFreq = Math.max(...Object.values(keyCounts), 0);
      if (maxKeyFreq / mcTotal >= 0.75) {
        statisticalValidityScore -= 14;
        recommendations.push('Answer-key imbalance detected: diversify which option IDs hold the correct key.');
      }
    }
    if (parsedAttempts.length >= 2 && ctt.kr20Reliability !== null) {
      if (ctt.kr20Reliability < 0.5) {
        statisticalValidityScore -= 16;
        recommendations.push(
          `Observed KR-20 internal consistency is ${ctt.kr20Reliability}; revise low-discrimination items before wider rollout.`,
        );
      }
    } else {
      recommendations.push(
        'No multi-learner attempt telemetry yet — using structural distractor & cognitive balance estimation until learners complete the quiz.',
      );
    }

    const criticalCount = itemFindings.filter((f) => f.status === 'critical').length;
    if (criticalCount > 0) {
      statisticalValidityScore -= criticalCount * 15;
      recommendations.push(`Resolve ${criticalCount} critical item issue(s) flagged in per-item findings.`);
    }
    if (genomeSummary.objectiveAlignmentPct < 60) {
      recommendations.push('Add explicit learning objectives to strengthen Question Genome curriculum traceability.');
    }

    statisticalValidityScore = Math.max(15, Math.min(99, Math.round(statisticalValidityScore)));
    const publishReady =
      auditQuestions.length >= 3 &&
      criticalCount === 0 &&
      statisticalValidityScore >= 65 &&
      distractorQualityScore >= 65;

    if (publishReady && criticalCount === 0) {
      recommendations.unshift(
        `"${auditedTitle}" satisfies pre-publish structural validity (${statisticalValidityScore}%) and distractor quality (${distractorQualityScore}%).`,
      );
    }

    const baseAuditOutput = {
      quizTitle: auditedTitle,
      publishReady,
      questionCount: auditQuestions.length,
      sampleSizeAttempts: parsedAttempts.length,
      statisticalValidityScore,
      distractorQualityScore,
      estimatedDiscrimination: avgDiscrimination,
      kr20Reliability: ctt.kr20Reliability,
      itemFindings,
      recommendations: recommendations.slice(0, 6),
      genomeSummary,
    };

    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
    );
    if (hasGeminiKey) {
      try {
        routerResult = await executeAiTask<Record<string, unknown>>({
          taskType: spec.taskType,
          userId: params.userId,
          agentId: spec.id,
          costPreference,
          complexityTier,
          execute: async ({ ai, model }) => {
            const response = await ai.models.generateContent({
              model,
              contents: [
                `Provide 1 concise psychometric advisory summary sentence for quiz "${auditedTitle}" with validity=${statisticalValidityScore}%, distractorScore=${distractorQualityScore}%, avgDiscrimination=${avgDiscrimination}, questions=${auditQuestions.length}.`,
              ].join('\n'),
              config: {
                systemInstruction: 'You are the Assessment Auditor Agent. Return one crisp psychometric insight.',
              },
            });
            const note = (response.text ?? '').trim();
            return {
              result: {
                ...baseAuditOutput,
                recommendations: note ? [note, ...baseAuditOutput.recommendations].slice(0, 6) : baseAuditOutput.recommendations,
              },
              rawResponse: response,
            };
          },
        });
      } catch {
        routerResult = {
          result: baseAuditOutput,
          model: 'deterministic-psychometric-auditor',
          primaryModel: 'deterministic-psychometric-auditor',
          fallbackUsed: true,
          retryCount: 0,
          routingReason: 'Deterministic statistical & distractor auditor fallback.',
          latencyMs: Math.max(1, Date.now() - tAuditStart),
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostUsd: 0,
          cacheHit: false,
        };
      }
    } else {
      routerResult = {
        result: baseAuditOutput,
        model: 'deterministic-psychometric-auditor',
        primaryModel: 'deterministic-psychometric-auditor',
        fallbackUsed: false,
        retryCount: 0,
        routingReason: 'Deterministic statistical, distractor & discrimination auditor (zero-cost local scan).',
        latencyMs: Math.max(1, Date.now() - tAuditStart),
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        cacheHit: false,
      };
    }
  } else {
    // study_coach_agent
    routerResult = await executeAiTask<Record<string, unknown>>({
      taskType: spec.taskType,
      userId: params.userId,
      agentId: spec.id,
      costPreference,
      complexityTier,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Create study coaching for topic "${n.topic}" at ${n.difficulty} difficulty.`,
            n.sourceText ? `Study Context:\n${n.sourceText.slice(0, 4000)}` : '',
            'Return up to 4 commonMisconceptions, a concise retentionTip, and 3 spacedReviewPlan steps.',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction: 'You are the Study Coach & Retention Agent.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                commonMisconceptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                retentionTip: { type: Type.STRING },
                spacedReviewPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        return {
          result: {
            commonMisconceptions: Array.isArray(parsed.commonMisconceptions)
              ? parsed.commonMisconceptions.map(String).slice(0, 4)
              : [],
            retentionTip: String(parsed.retentionTip || 'Review explanations 24 hours and 7 days after practice.'),
            spacedReviewPlan: Array.isArray(parsed.spacedReviewPlan)
              ? parsed.spacedReviewPlan.map(String).slice(0, 3)
              : ['Day 1: Active recall sprint', 'Day 3: Mistake-only review', 'Day 7: Timed mixed assessment'],
          },
          rawResponse: response,
        };
      },
    });
  }

  steps.push({
    step: 'executing',
    status: 'completed',
    detail: `Executed via ${routerResult.model} (${routerResult.inputTokens} in / ${routerResult.outputTokens} out tokens, ${routerResult.retryCount} retries).`,
    atIso: new Date().toISOString(),
  });

  // 4. Structured output schema validation
  const schemaValidation = validateAgentOutputSchema(params.agentId, routerResult.result);
  steps.push({
    step: 'validating_schema',
    status: schemaValidation.valid ? 'completed' : 'failed',
    detail: schemaValidation.valid
      ? `Output conformed to ${schemaValidation.schemaName}.`
      : `Schema mismatch (${schemaValidation.schemaName}): ${schemaValidation.issues.join(' ')}`,
    atIso: new Date().toISOString(),
  });

  const finalState: OrchestratorLifecycleState = schemaValidation.valid ? 'completed' : 'failed';
  steps.push({
    step: finalState,
    status: schemaValidation.valid ? 'completed' : 'failed',
    detail: schemaValidation.valid ? 'Orchestration completed cleanly.' : 'Output failed schema validation.',
    atIso: new Date().toISOString(),
  });

  const payload: OrchestratorExecutionResult = {
    orchestrationId,
    agentId: spec.id,
    agentName: spec.name,
    lifecycleState: finalState,
    lifecycleSteps: steps,
    permissionCheck: {
      allowed: true,
      boundary: perm.boundary,
      actorRole: params.userRole,
    },
    routing: {
      costPreference,
      selectedModel: routerResult.model,
      primaryModel: routerResult.primaryModel,
      fallbackUsed: routerResult.fallbackUsed,
      retryCount: routerResult.retryCount,
      routingReason: routerResult.routingReason,
      latencyMs: routerResult.latencyMs,
      inputTokens: routerResult.inputTokens,
      outputTokens: routerResult.outputTokens,
      estimatedCostUsd: routerResult.estimatedCostUsd,
    },
    schemaValidation,
    output: routerResult.result,
  };

  try {
    db.prepare(`
      INSERT INTO ai_council_runs (id, user_id, topic, mode, status, agent_trace_json, result_json, latency_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orchestrationId,
      params.userId,
      (n.topic || n.questionTitle || spec.name).slice(0, 140),
      `agent:${spec.id}`,
      finalState,
      JSON.stringify(steps),
      JSON.stringify(payload),
      routerResult.latencyMs,
      new Date().toISOString(),
    );
  } catch {
    // Non-blocking audit log
  }

  emitDomainEvent({
    eventType: 'NexusAgentExecuted',
    actorId: params.userId,
    entityType: 'nexus_orchestrator',
    entityId: orchestrationId,
    payload: {
      agentId: spec.id,
      model: routerResult.model,
      costPreference,
      inputTokens: routerResult.inputTokens,
      outputTokens: routerResult.outputTokens,
      schemaValid: schemaValidation.valid,
    },
  });

  return payload;
}
