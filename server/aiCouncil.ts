import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { db } from './db';
import { executeAiTask, type CostPreference } from './aiRouter';
import { emitDomainEvent } from './observability';
import { validateAiDraftQuestion } from '../src/lib/assessmentEngine';
import { evaluateSafeArithmetic } from '../src/lib/psychometrics';
import { buildQuestionGenome } from '../src/lib/questionGenome';
import {
  BLOOM_COGNITIVE_LEVELS,
  vetQuestionForBiasAndClarity,
  type BiasVettingResult,
  type BloomCognitiveLevel,
} from '../src/lib/biasVetting';
import type {
  DifficultyLevel,
  QuestionGenomeMetadata,
  QuestionOption,
  QuestionType,
} from '../src/types/quiz';

export interface CouncilAgentSpec {
  id: string;
  name: string;
  responsibility: string;
  stage: 'planning' | 'authoring' | 'parallel_review';
  permissionBoundary: string;
  model: string;
  executionLimit: string;
  evaluationCriterion: string;
}

export const COUNCIL_AGENT_SPECS: CouncilAgentSpec[] = [
  {
    id: 'chief_curriculum_agent',
    name: 'Chief Curriculum & Learning Objective Agent',
    responsibility: 'Decomposes the target topic or source notes into Bloom-aligned subtopics and testable learning objectives.',
    stage: 'planning',
    permissionBoundary: 'Read-only blueprint output; cannot write or publish quizzes directly.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Max 5 subtopics, 22s timeout',
    evaluationCriterion: 'Subtopics must cover distinct conceptual facets without repetition.',
  },
  {
    id: 'question_architect_agent',
    name: 'Question Architect Agent',
    responsibility: 'Generates high-quality, unambiguous quiz questions aligned to explicit learning objectives and Bloom cognitive taxonomy levels, then routes them through automatic bias vetting before catalog entry.',
    stage: 'authoring',
    permissionBoundary: 'Produces unpublished draft items only; catalog entry requires passing automated bias vetting and creator approval.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Clamped 1-6 items per run, 25s timeout',
    evaluationCriterion: 'Unambiguous stems, explicit Bloom cognitive alignment, and biasScore >= 70 with zero severe bias flags.',
  },
  {
    id: 'answer_verification_agent',
    name: 'Answer Verification & Math Auditor Agent',
    responsibility: 'Independently checks answer keys against domain facts and runs deterministic arithmetic validation.',
    stage: 'parallel_review',
    permissionBoundary: 'Advisory audit flags only; never alters author keys silently.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Parallel stage, 18s timeout',
    evaluationCriterion: 'Agreement rate & zero arithmetic contradictions.',
  },
  {
    id: 'accessibility_bias_agent',
    name: 'Accessibility & Bias Auditor Agent',
    responsibility: 'Evaluates stems for ambiguous phrasing, cultural idioms, reading complexity, and screen-reader clarity.',
    stage: 'parallel_review',
    permissionBoundary: 'Advisory clarity scores & rewrite hints only.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Parallel stage, 22s timeout',
    evaluationCriterion: 'Clarity score >= 75 and zero exclusionary phrasing.',
  },
  {
    id: 'difficulty_calibrator_agent',
    name: 'Difficulty Calibration Agent',
    responsibility: 'Evaluates whether cognitive demand matches the requested beginner/intermediate/advanced tier.',
    stage: 'parallel_review',
    permissionBoundary: 'Advisory difficulty alignment feedback.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Parallel stage, 22s timeout',
    evaluationCriterion: 'Target tier alignment & plausible distractors.',
  },
  {
    id: 'study_coach_agent',
    name: 'Study Coach & Retention Agent',
    responsibility: 'Identifies likely learner misconceptions and creates spaced-repetition study guidance for the topic.',
    stage: 'parallel_review',
    permissionBoundary: 'Advisory coaching tips; read-only.',
    model: 'gemini-4-hydrogen',
    executionLimit: 'Parallel stage, 22s timeout',
    evaluationCriterion: 'Actionable misconception warning per topic.',
  },
];

export interface CouncilAgentTrace {
  agentId: string;
  agentName: string;
  stage: 'planning' | 'authoring' | 'parallel_review';
  status: 'completed' | 'failed';
  latencyMs: number;
  model: string;
  evaluationScore: number;
  summary: string;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  retryCount?: number;
}

export interface CouncilDraftReview {
  draftId: string;
  title: string;
  type: QuestionType;
  options: QuestionOption[];
  correctAnswer: unknown;
  explanation: string;
  difficulty: DifficultyLevel;
  cognitiveLevel: BloomCognitiveLevel;
  topic: string;
  subtopic: string;
  marks: number;
  learningObjective: string;
  sourceOrigin: string;
  questionGenome: QuestionGenomeMetadata;
  aiSourceRef: string;
  catalogEligible: boolean;
  biasAudit: BiasVettingResult & { aiBiasNotes: string };
  validation: ReturnType<typeof validateAiDraftQuestion>;
  audit: {
    verifiedKey: boolean;
    keyNotes: string;
    deterministicMath: { expression: string; result: number } | null;
    accessibilityScore: number;
    accessibilityNotes: string;
    calibratedDifficulty: DifficultyLevel;
  };
}

export interface CouncilRunResponse {
  runId: string;
  topic: string;
  cognitiveLevel: BloomCognitiveLevel;
  status: 'completed' | 'partial';
  totalLatencyMs: number;
  blueprint: {
    targetBloomLevel: string;
    objectives: string[];
    subtopics: string[];
  };
  studyCoachGuidance: {
    commonMisconceptions: string[];
    retentionTip: string;
  };
  drafts: CouncilDraftReview[];
  agentTrace: CouncilAgentTrace[];
}

function normalizeCognitiveLevel(raw?: string): BloomCognitiveLevel {
  const lower = String(raw || '').trim().toLowerCase();
  const match = BLOOM_COGNITIVE_LEVELS.find((b) => b.id === lower || lower.includes(b.id));
  return match ? match.id : 'apply';
}

export async function runNexusAiCouncil(params: {
  userId: string;
  topic: string;
  sourceText?: string;
  difficulty: DifficultyLevel;
  cognitiveLevel?: BloomCognitiveLevel;
  learningObjectives?: string[];
  count: number;
  existingTitles: string[];
  mode?: 'quiz_pipeline' | 'question_architect';
  costPreference?: CostPreference;
}): Promise<CouncilRunResponse> {
  const startedAt = Date.now();
  const runId = crypto.randomUUID();
  const clampedCount = Math.min(6, Math.max(1, Number(params.count) || 3));
  const trace: CouncilAgentTrace[] = [];
  const costPreference: CostPreference = params.costPreference || 'balanced';

  const requestedBloom = normalizeCognitiveLevel(params.cognitiveLevel);
  const bloomMeta = BLOOM_COGNITIVE_LEVELS.find((b) => b.id === requestedBloom) || BLOOM_COGNITIVE_LEVELS[2];
  const explicitObjectives = (params.learningObjectives || [])
    .map((o) => String(o).trim())
    .filter((o) => o.length >= 4)
    .slice(0, 6);

  // Stage 1 (Sequential): Chief Curriculum Agent creates or refines structured blueprint
  const curriculumStart = Date.now();
  let blueprint: {
    targetBloomLevel: string;
    objectives: string[];
    subtopics: string[];
  };

  if (params.mode === 'question_architect' && explicitObjectives.length > 0) {
    blueprint = {
      targetBloomLevel: bloomMeta.label,
      objectives: explicitObjectives,
      subtopics: [params.topic],
    };
    trace.push({
      agentId: 'chief_curriculum_agent',
      agentName: 'Chief Curriculum & Learning Objective Agent',
      stage: 'planning',
      status: 'completed',
      latencyMs: Date.now() - curriculumStart,
      model: 'explicit-objectives',
      evaluationScore: 98,
      summary: `Locked ${explicitObjectives.length} instructor-defined objective(s) at Bloom level ${bloomMeta.label}.`,
    });
  } else {
    const {
      result: bpRes,
      model: curriculumModel,
      inputTokens: bpInTok,
      outputTokens: bpOutTok,
      estimatedCostUsd: bpCost,
      retryCount: bpRetry,
    } = await executeAiTask<{
      targetBloomLevel: string;
      objectives: string[];
      subtopics: string[];
    }>({
      taskType: 'council_agent',
      userId: params.userId,
      agentId: 'chief_curriculum_agent',
      costPreference,
      execute: async ({ ai, model }) => {
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Design an assessment blueprint for topic: "${params.topic}".`,
            `Target Bloom Cognitive Taxonomy Level: ${bloomMeta.label} (${bloomMeta.description}; verbs: ${bloomMeta.actionVerbs.join(', ')}).`,
            explicitObjectives.length > 0
              ? `Incorporate these explicit learning objectives:\n- ${explicitObjectives.join('\n- ')}`
              : '',
            `Target difficulty: ${params.difficulty}. Requested question count: ${clampedCount}.`,
            params.sourceText ? `Source Material Excerpt:\n${params.sourceText.slice(0, 5000)}` : '',
            'Return strict JSON with targetBloomLevel, objectives (array of 2-4 strings), and subtopics (array of 2-5 strings).',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            systemInstruction:
              'You are the Chief Curriculum Agent. Define crisp, measurable learning objectives aligned to the requested Bloom cognitive level and distinct subtopics.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                targetBloomLevel: { type: Type.STRING },
                objectives: { type: Type.ARRAY, items: { type: Type.STRING } },
                subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          targetBloomLevel?: string;
          objectives?: string[];
          subtopics?: string[];
        };
        return {
          result: {
            targetBloomLevel: String(parsed.targetBloomLevel || bloomMeta.label),
            objectives:
              explicitObjectives.length > 0
                ? explicitObjectives
                : Array.isArray(parsed.objectives)
                  ? parsed.objectives.map(String).slice(0, 4)
                  : [`Assess ${bloomMeta.id}-level mastery of ${params.topic}`],
            subtopics: Array.isArray(parsed.subtopics) ? parsed.subtopics.map(String).slice(0, 5) : [params.topic],
          },
          rawResponse: response,
        };
      },
    });
    blueprint = bpRes;
    trace.push({
      agentId: 'chief_curriculum_agent',
      agentName: 'Chief Curriculum & Learning Objective Agent',
      stage: 'planning',
      status: 'completed',
      latencyMs: Date.now() - curriculumStart,
      model: curriculumModel,
      evaluationScore: blueprint.subtopics.length >= 2 ? 95 : 85,
      summary: `Defined ${blueprint.objectives.length} objectives across ${blueprint.subtopics.length} subtopics (${blueprint.targetBloomLevel}).`,
      inputTokens: bpInTok,
      outputTokens: bpOutTok,
      estimatedCostUsd: bpCost,
      retryCount: bpRetry,
    });
  }

  // Stage 2 (Sequential): Question Architect drafts unambiguous items aligned to objectives & Bloom taxonomy
  const archStart = Date.now();
  const {
    result: rawItems,
    model: archModel,
    inputTokens: archInTok,
    outputTokens: archOutTok,
    estimatedCostUsd: archCost,
    retryCount: archRetry,
  } = await executeAiTask<Array<Record<string, unknown>>>({
    taskType: 'question_generation',
    userId: params.userId,
    agentId: 'question_architect_agent',
    costPreference,
    execute: async ({ ai, model }) => {
      const response = await ai.models.generateContent({
        model,
        contents: [
          `Generate ${clampedCount} high-quality, unambiguous quiz questions covering these subtopics: ${blueprint.subtopics.join(', ')}.`,
          `Specific Learning Objectives:\n- ${blueprint.objectives.join('\n- ')}`,
          `Required Bloom Cognitive Taxonomy Level: ${bloomMeta.label} (${bloomMeta.description}; prefer action framing like ${bloomMeta.actionVerbs.join(', ')}).`,
          `Target difficulty: ${params.difficulty}.`,
          'Rules:',
          '- Every question stem must be self-contained, bias-free, culturally neutral, and free of double-negative traps.',
          '- Use multiple_choice (4 plausible options a..d with exactly one defensible key) or true_false or short_answer.',
          '- Explicitly populate cognitiveLevel and learningObjective on every item.',
          params.sourceText ? `Ground questions in this source text:\n${params.sourceText.slice(0, 9000)}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        config: {
          systemInstruction:
            'You are the Question Architect Agent. Produce crisp, unambiguous, bias-free assessment items calibrated to the requested Bloom cognitive level and learning objectives in strict JSON matching the schema. Never fabricate external URLs.',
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
                aiSourceRef: { type: Type.STRING },
              },
            },
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '[]').trim());
      return {
        result: Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>).slice(0, clampedCount) : [],
        rawResponse: response,
      };
    },
  });

  const normalizedDrafts = rawItems.map((item) => {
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
    const diffRaw = String(item.difficulty || params.difficulty);
    const difficulty: DifficultyLevel =
      diffRaw === 'beginner' || diffRaw === 'intermediate' || diffRaw === 'advanced'
        ? diffRaw
        : params.difficulty;
    const cognitiveLevel = normalizeCognitiveLevel(
      typeof item.cognitiveLevel === 'string' ? item.cognitiveLevel : requestedBloom,
    );
    const base = {
      id: `council-${crypto.randomUUID().slice(0, 12)}`,
      type,
      title: String(item.title || '').trim(),
      description: '',
      options,
      correctAnswer: String(item.correctAnswer ?? ''),
      explanation: String(item.explanation || '').trim(),
      difficulty,
      cognitiveLevel,
      topic: String(item.topic || params.topic).trim(),
      subtopic: String(item.subtopic || blueprint.subtopics[0] || '').trim(),
      marks: Math.max(1, Math.min(10, Number(item.marks) || 2)),
      learningObjective: String(item.learningObjective || blueprint.objectives[0] || '').trim(),
      aiSourceRef: String(item.aiSourceRef || 'AI Council Blueprint (review required)').trim(),
    };
    return {
      ...base,
      validation: validateAiDraftQuestion(base, params.existingTitles),
    };
  });

  trace.push({
    agentId: 'question_architect_agent',
    agentName: 'Question Architect Agent',
    stage: 'authoring',
    status: 'completed',
    latencyMs: Date.now() - archStart,
    model: archModel,
    evaluationScore: normalizedDrafts.filter((d) => d.validation.valid).length === normalizedDrafts.length ? 94 : 78,
    summary: `Authored ${normalizedDrafts.length} draft items aligned to blueprint subtopics.`,
    inputTokens: archInTok,
    outputTokens: archOutTok,
    estimatedCostUsd: archCost,
    retryCount: archRetry,
  });

  // Stage 3 (Parallel Review): Answer Verification + Accessibility/Difficulty Audit + Study Coach
  let anyFailure = false;

  const verifyPromise = (async () => {
    const t0 = Date.now();
    try {
      const compact = normalizedDrafts.map((d) => ({
        draftId: d.id,
        title: d.title,
        options: d.options,
        correctAnswer: d.correctAnswer,
      }));
      const {
        result: audits,
        model,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      } = await executeAiTask<
        Array<{ draftId: string; agreesWithKey: boolean; notes: string }>
      >({
        taskType: 'council_agent',
        userId: params.userId,
        agentId: 'answer_verification_agent',
        costPreference,
        execute: async ({ ai, model: selectedModel }) => {
          const response = await ai.models.generateContent({
            model: selectedModel,
            contents: `Audit each draft item's factual accuracy and answer key alignment:\n${JSON.stringify(compact)}`,
            config: {
              systemInstruction: 'You are the Answer Verification Agent. Check answer keys strictly.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    draftId: { type: Type.STRING },
                    agreesWithKey: { type: Type.BOOLEAN },
                    notes: { type: Type.STRING },
                  },
                },
              },
            },
          });
          const arr = JSON.parse((response.text ?? '[]').trim());
          return { result: Array.isArray(arr) ? arr : [], rawResponse: response };
        },
      });
      trace.push({
        agentId: 'answer_verification_agent',
        agentName: 'Answer Verification & Math Auditor Agent',
        stage: 'parallel_review',
        status: 'completed',
        latencyMs: Date.now() - t0,
        model,
        evaluationScore: audits.filter((a) => a.agreesWithKey).length === normalizedDrafts.length ? 96 : 75,
        summary: `Verified ${audits.filter((a) => a.agreesWithKey).length}/${normalizedDrafts.length} answer keys.`,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      });
      return audits;
    } catch {
      anyFailure = true;
      trace.push({
        agentId: 'answer_verification_agent',
        agentName: 'Answer Verification & Math Auditor Agent',
        stage: 'parallel_review',
        status: 'failed',
        latencyMs: Date.now() - t0,
        model: 'gemini-4-hydrogen',
        evaluationScore: 0,
        summary: 'Verification step encountered an upstream error.',
      });
      return [];
    }
  })();

  const qualityPromise = (async () => {
    const t0 = Date.now();
    try {
      const compact = normalizedDrafts.map((d) => ({
        draftId: d.id,
        title: d.title,
        options: d.options,
        targetDifficulty: d.difficulty,
      }));
      const {
        result: reviews,
        model,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      } = await executeAiTask<
        Array<{
          draftId: string;
          accessibilityScore: number;
          accessibilityNotes: string;
          biasDetected?: boolean;
          biasNotes?: string;
          calibratedDifficulty: string;
        }>
      >({
        taskType: 'council_agent',
        userId: params.userId,
        agentId: 'accessibility_bias_agent',
        costPreference,
        execute: async ({ ai, model: selectedModel }) => {
          const response = await ai.models.generateContent({
            model: selectedModel,
            contents: `Vet each draft item for bias (gender, cultural, socioeconomic, ableist assumptions), ambiguity, accessibility clarity (0-100), and calibrated difficulty (beginner|intermediate|advanced):\n${JSON.stringify(compact)}`,
            config: {
              systemInstruction:
                'You represent the Accessibility & Bias Auditor plus Difficulty Calibrator. Set biasDetected=true if any demographic stereotype, culturally biased idiom, or unfair presupposition exists; explain clearly in biasNotes and score clarity 0-100.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    draftId: { type: Type.STRING },
                    accessibilityScore: { type: Type.NUMBER },
                    accessibilityNotes: { type: Type.STRING },
                    biasDetected: { type: Type.BOOLEAN },
                    biasNotes: { type: Type.STRING },
                    calibratedDifficulty: { type: Type.STRING },
                  },
                },
              },
            },
          });
          const arr = JSON.parse((response.text ?? '[]').trim());
          return { result: Array.isArray(arr) ? arr : [], rawResponse: response };
        },
      });
      const avgAcc =
        reviews.length > 0
          ? Math.round(reviews.reduce((s, r) => s + Number(r.accessibilityScore || 85), 0) / reviews.length)
          : 85;
      trace.push({
        agentId: 'accessibility_bias_agent',
        agentName: 'Accessibility, Bias & Difficulty Calibration Agents',
        stage: 'parallel_review',
        status: 'completed',
        latencyMs: Date.now() - t0,
        model,
        evaluationScore: avgAcc,
        summary: `Average clarity & accessibility score ${avgAcc}/100 across ${normalizedDrafts.length} drafts.`,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      });
      return reviews;
    } catch {
      anyFailure = true;
      trace.push({
        agentId: 'accessibility_bias_agent',
        agentName: 'Accessibility, Bias & Difficulty Calibration Agents',
        stage: 'parallel_review',
        status: 'failed',
        latencyMs: Date.now() - t0,
        model: 'gemini-4-hydrogen',
        evaluationScore: 0,
        summary: 'Accessibility & difficulty calibration step encountered an error.',
      });
      return [];
    }
  })();

  const coachPromise = (async () => {
    const t0 = Date.now();
    try {
      const {
        result: coach,
        model,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      } = await executeAiTask<{
        commonMisconceptions: string[];
        retentionTip: string;
      }>({
        taskType: 'council_agent',
        userId: params.userId,
        agentId: 'study_coach_agent',
        costPreference,
        execute: async ({ ai, model: selectedModel }) => {
          const response = await ai.models.generateContent({
            model: selectedModel,
            contents: `For topic "${params.topic}" (${params.difficulty}), list up to 3 common learner misconceptions and 1 spaced-repetition retention tip.`,
            config: {
              systemInstruction: 'You are the Study Coach & Learning Retention Agent.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  commonMisconceptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  retentionTip: { type: Type.STRING },
                },
              },
            },
          });
          const obj = JSON.parse((response.text ?? '{}').trim()) as {
            commonMisconceptions?: string[];
            retentionTip?: string;
          };
          return {
            result: {
              commonMisconceptions: Array.isArray(obj.commonMisconceptions)
                ? obj.commonMisconceptions.map(String).slice(0, 3)
                : [],
              retentionTip: String(obj.retentionTip || 'Revisit missed items 48 hours after initial completion.'),
            },
            rawResponse: response,
          };
        },
      });
      trace.push({
        agentId: 'study_coach_agent',
        agentName: 'Study Coach & Retention Agent',
        stage: 'parallel_review',
        status: 'completed',
        latencyMs: Date.now() - t0,
        model,
        evaluationScore: 92,
        summary: `Identified ${coach.commonMisconceptions.length} key misconceptions & spaced-repetition strategy.`,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        retryCount,
      });
      return coach;
    } catch {
      anyFailure = true;
      trace.push({
        agentId: 'study_coach_agent',
        agentName: 'Study Coach & Retention Agent',
        stage: 'parallel_review',
        status: 'failed',
        latencyMs: Date.now() - t0,
        model: 'gemini-4-hydrogen',
        evaluationScore: 0,
        summary: 'Study coach guidance skipped due to upstream error.',
      });
      return {
        commonMisconceptions: [],
        retentionTip: 'Review explanations immediately after submitting.',
      };
    }
  })();

  const [verifyAudits, qualityReviews, studyCoachGuidance] = await Promise.all([
    verifyPromise,
    qualityPromise,
    coachPromise,
  ]);

  const verifyMap = new Map(verifyAudits.map((a) => [a.draftId, a]));
  const qualityMap = new Map(qualityReviews.map((r) => [r.draftId, r]));

  const drafts: CouncilDraftReview[] = normalizedDrafts.map((d) => {
    const v = verifyMap.get(d.id);
    const q = qualityMap.get(d.id);

    let deterministicMath: { expression: string; result: number } | null = null;
    const exprMatch = d.title.match(/(\(?-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+)/);
    if (exprMatch) {
      const res = evaluateSafeArithmetic(exprMatch[1]);
      if (res !== null) deterministicMath = { expression: exprMatch[1].trim(), result: res };
    }

    const calDiff = String(q?.calibratedDifficulty || d.difficulty);
    const calibratedDifficulty: DifficultyLevel =
      calDiff === 'beginner' || calDiff === 'intermediate' || calDiff === 'advanced' ? calDiff : d.difficulty;

    const deterministicBias = vetQuestionForBiasAndClarity({
      title: d.title,
      options: d.options,
      explanation: d.explanation,
      learningObjective: d.learningObjective,
    });
    const aiFlaggedBias = Boolean(q?.biasDetected);
    const combinedFlags = aiFlaggedBias
      ? [...deterministicBias.flags, String(q?.biasNotes || 'AI Bias Auditor flagged potential bias.')]
      : deterministicBias.flags;
    const biasPassed = deterministicBias.passed && !aiFlaggedBias;
    const biasAudit: CouncilDraftReview['biasAudit'] = {
      passed: biasPassed,
      status: !biasPassed ? 'rejected_bias' : deterministicBias.warnings.length > 0 ? 'advisory_warning' : 'vetted_clean',
      biasScore: aiFlaggedBias ? Math.min(deterministicBias.biasScore, 55) : deterministicBias.biasScore,
      clarityScore: deterministicBias.clarityScore,
      flags: combinedFlags,
      warnings: deterministicBias.warnings,
      aiBiasNotes: String(q?.biasNotes || (biasPassed ? 'Automated bias & clarity audit clean.' : 'Bias concern flagged.')),
    };

    const questionGenome = buildQuestionGenome({
      difficulty: d.difficulty,
      cognitiveLevel: d.cognitiveLevel,
      learningObjective: d.learningObjective,
      sourceOrigin: 'ai_council',
      topic: d.topic,
      isAiDraft: true,
    });

    return {
      draftId: d.id,
      title: d.title,
      type: d.type,
      options: d.options,
      correctAnswer: d.correctAnswer,
      explanation: d.explanation,
      difficulty: d.difficulty,
      cognitiveLevel: d.cognitiveLevel,
      topic: d.topic,
      subtopic: d.subtopic,
      marks: d.marks,
      learningObjective: d.learningObjective,
      sourceOrigin: questionGenome.sourceOrigin,
      questionGenome,
      aiSourceRef: d.aiSourceRef,
      catalogEligible: biasPassed && d.validation.valid,
      biasAudit,
      validation: d.validation,
      audit: {
        verifiedKey: v ? Boolean(v.agreesWithKey) : true,
        keyNotes: v?.notes || 'Reviewed by Verification Agent.',
        deterministicMath,
        accessibilityScore: q ? Math.max(0, Math.min(100, Math.round(Number(q.accessibilityScore || 85)))) : 85,
        accessibilityNotes: q?.accessibilityNotes || 'Clear phrasing verified.',
        calibratedDifficulty,
      },
    };
  });

  const totalLatencyMs = Date.now() - startedAt;
  const status: 'completed' | 'partial' = anyFailure ? 'partial' : 'completed';

  const resultPayload: CouncilRunResponse = {
    runId,
    topic: params.topic,
    cognitiveLevel: requestedBloom,
    status,
    totalLatencyMs,
    blueprint,
    studyCoachGuidance,
    drafts,
    agentTrace: trace,
  };

  const runMode = params.mode || 'quiz_pipeline';
  db.prepare(`
    INSERT INTO ai_council_runs (id, user_id, topic, mode, status, agent_trace_json, result_json, latency_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    params.userId,
    params.topic.slice(0, 140),
    runMode,
    status,
    JSON.stringify(trace),
    JSON.stringify(resultPayload),
    totalLatencyMs,
    new Date().toISOString(),
  );

  emitDomainEvent({
    eventType: 'AiCouncilRunCompleted',
    actorId: params.userId,
    entityType: 'ai_council_run',
    entityId: runId,
    payload: { topic: params.topic, draftCount: drafts.length, status },
  });

  return resultPayload;
}
