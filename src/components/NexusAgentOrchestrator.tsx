import {
  Activity,
  CheckCircle2,
  Cpu,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../utils/api';
import { BLOOM_COGNITIVE_LEVELS, type BloomCognitiveLevel } from '../lib/biasVetting';
import {
  MODEL_CATALOG,
  selectModelRoute,
  type AiTaskType,
  type CostPreference,
} from '../lib/modelRouterPolicy';
import type { DifficultyLevel, QuestionOption, QuestionType, UserRole } from '../types/quiz';

interface OrchestratorAgentSpec {
  id:
    | 'question_architect_agent'
    | 'difficulty_calibrator_agent'
    | 'chief_curriculum_agent'
    | 'answer_verification_agent'
    | 'accessibility_bias_agent'
    | 'assessment_auditor_agent'
    | 'study_coach_agent';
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

interface RouterTelemetryPayload {
  keyConfigured: boolean;
  cacheSize: number;
  cacheEnabled: boolean;
  routingStrategies: CostPreference[];
  circuitBreakers: Array<{
    model: string;
    state: 'closed' | 'open' | 'half_open';
    consecutiveFailures: number;
    lastError: string | null;
  }>;
  last24h: {
    totalCalls: number;
    cacheHits: number;
    failures: number;
    avgLatencyMs: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalRetries: number;
    fallbackCalls: number;
    totalEstimatedCostUsd: number;
  };
  byAgent: Array<{
    agentId: string;
    model: string;
    calls: number;
    errors: number;
    retries: number;
    fallbacks: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    avgLatencyMs: number;
  }>;
}

interface OrchestratorExecutionPayload {
  orchestrationId: string;
  agentId: OrchestratorAgentSpec['id'];
  agentName: string;
  lifecycleState: string;
  lifecycleSteps: Array<{
    step: string;
    status: 'completed' | 'failed' | 'skipped';
    detail: string;
    atIso: string;
  }>;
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

interface NexusAgentOrchestratorProps {
  defaultTopic: string;
  defaultDifficulty: DifficultyLevel;
  defaultSourceText: string;
  selectedQuizId: string | null;
  onDraftImported: () => Promise<void>;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

export function NexusAgentOrchestrator({
  defaultTopic,
  defaultDifficulty,
  defaultSourceText,
  selectedQuizId,
  onDraftImported,
  onStatus,
  onError,
}: NexusAgentOrchestratorProps) {
  const [agents, setAgents] = useState<OrchestratorAgentSpec[]>([]);
  const [telemetry, setTelemetry] = useState<RouterTelemetryPayload | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<OrchestratorAgentSpec['id']>(
    'difficulty_calibrator_agent',
  );
  const [costPreference, setCostPreference] = useState<CostPreference>('balanced');

  // Agent inputs
  const [topicInput, setTopicInput] = useState(defaultTopic || 'Distributed Systems Consensus');
  const [difficultyInput, setDifficultyInput] = useState<DifficultyLevel>(defaultDifficulty);
  const [cognitiveLevel, setCognitiveLevel] = useState<BloomCognitiveLevel>('evaluate');
  const [objectivesInput, setObjectivesInput] = useState('');
  const [countInput, setCountInput] = useState(2);

  // Item-review inputs (for Difficulty Calibrator, Answer Verifier, Accessibility & Bias Auditor)
  const [questionTitle, setQuestionTitle] = useState(
    'In a 5-node Raft cluster, what happens when a minority partition of 2 nodes loses contact with the leader?',
  );
  const [optionsText, setOptionsText] = useState(
    'The minority continues committing writes independently\nThe minority cannot reach quorum and rejects client commits\nBoth partitions elect permanent leaders simultaneously\nAll committed logs are immediately truncated',
  );
  const [correctAnswer, setCorrectAnswer] = useState('b');

  const [loadingTelemetry, setLoadingTelemetry] = useState(false);
  const [running, setRunning] = useState(false);
  const [executionResult, setExecutionResult] = useState<OrchestratorExecutionPayload | null>(null);

  useEffect(() => {
    if (defaultTopic.trim()) {
      setTopicInput(defaultTopic);
    }
  }, [defaultTopic]);

  useEffect(() => {
    setDifficultyInput(defaultDifficulty);
  }, [defaultDifficulty]);

  const loadOrchestratorState = useCallback(async () => {
    setLoadingTelemetry(true);
    try {
      const [agentsRes, telemetryRes] = await Promise.all([
        apiFetch<{ agents: OrchestratorAgentSpec[] }>('/api/ai/orchestrator/agents'),
        apiFetch<{ telemetry: RouterTelemetryPayload }>('/api/ai/router/telemetry'),
      ]);
      setAgents(agentsRes.agents);
      setTelemetry(telemetryRes.telemetry);
    } catch {
      // Non-fatal if user lacks access or server restarting
    } finally {
      setLoadingTelemetry(false);
    }
  }, []);

  useEffect(() => {
    void loadOrchestratorState();
  }, [loadOrchestratorState]);

  const activeAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null,
    [agents, selectedAgentId],
  );

  const openCircuits = useMemo(() => {
    const set = new Set<string>();
    for (const cb of telemetry?.circuitBreakers || []) {
      if (cb.state === 'open') set.add(cb.model);
    }
    return set;
  }, [telemetry]);

  const predictedRoute = useMemo(() => {
    if (!activeAgent) return null;
    const complexity =
      difficultyInput === 'advanced' ? 'high' : difficultyInput === 'beginner' ? 'low' : 'medium';
    return selectModelRoute({
      taskType: activeAgent.taskType,
      agentId: activeAgent.id,
      costPreference,
      complexityTier: complexity,
      openCircuitModels: openCircuits,
      defaultModel: activeAgent.defaultModel,
    });
  }, [activeAgent, costPreference, difficultyInput, openCircuits]);

  const isAuditAgent = selectedAgentId === 'assessment_auditor_agent';
  const isReviewAgent =
    selectedAgentId === 'difficulty_calibrator_agent' ||
    selectedAgentId === 'answer_verification_agent' ||
    selectedAgentId === 'accessibility_bias_agent';

  const handleExecuteAgent = async () => {
    setRunning(true);
    onError('');
    try {
      const inputPayload: Record<string, unknown> = isAuditAgent
        ? selectedQuizId
          ? {
              quizId: selectedQuizId,
              topic: topicInput.trim(),
              difficulty: difficultyInput,
              cognitiveLevel,
            }
          : {
              questionTitle: questionTitle.trim(),
              optionsText,
              difficulty: difficultyInput,
              cognitiveLevel,
              correctAnswer: correctAnswer.trim(),
              learningObjectives: objectivesInput,
            }
        : isReviewAgent
          ? {
              questionTitle: questionTitle.trim(),
              optionsText,
              difficulty: difficultyInput,
              cognitiveLevel,
              correctAnswer: correctAnswer.trim(),
              learningObjectives: objectivesInput,
            }
          : {
              topic: topicInput.trim(),
              difficulty: difficultyInput,
              cognitiveLevel,
              learningObjectives: objectivesInput,
              count: countInput,
              sourceText: defaultSourceText.trim(),
            };

      const res = await apiFetch<{ execution: OrchestratorExecutionPayload }>(
        '/api/ai/orchestrator/execute',
        {
          method: 'POST',
          body: JSON.stringify({
            agentId: selectedAgentId,
            costPreference,
            input: inputPayload,
          }),
        },
      );
      setExecutionResult(res.execution);
      onStatus(
        `${res.execution.agentName} completed via ${res.execution.routing.selectedModel} (${res.execution.routing.inputTokens + res.execution.routing.outputTokens} tokens).`,
      );
      await loadOrchestratorState();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Agent execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleImportDraft = async (draft: Record<string, unknown>) => {
    if (!selectedQuizId) {
      onError('Select or create a quiz in the left sidebar before importing drafts.');
      return;
    }
    onError('');
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          type: (draft.type as QuestionType) || 'multiple_choice',
          title: String(draft.title || ''),
          description: '',
          options: (draft.options as QuestionOption[]) || [],
          correctAnswer: draft.correctAnswer ?? 'a',
          explanation: String(draft.explanation || ''),
          difficulty: (draft.difficulty as DifficultyLevel) || difficultyInput,
          cognitiveLevel: String(draft.cognitiveLevel || cognitiveLevel || 'apply'),
          sourceOrigin: String(draft.sourceOrigin || 'question_architect_agent'),
          topic: String(draft.topic || topicInput),
          subtopic: String(draft.subtopic || ''),
          marks: Number(draft.marks || 2),
          learningObjective: String(draft.learningObjective || ''),
          aiSourceRef: 'Nexus Agent Orchestrator (reviewed)',
          isAiDraft: false,
          inQuestionBank: true,
        }),
      });
      onStatus(`Imported orchestrated draft "${String(draft.title || '').slice(0, 40)}..." into quiz.`);
      await onDraftImported();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to import orchestrated draft.');
    }
  };

  return (
    <section
      aria-labelledby="nexus-orchestrator-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-5"
    >
      {/* Header & Router Profile Selector */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <h3
            id="nexus-orchestrator-heading"
            className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
          >
            <Workflow className="w-4 h-4 text-blue-500" />
            Nexus Agent Orchestrator &amp; Multi-Model Router
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Manages specialized agent lifecycles, permission boundaries, input/output schema validation, dynamic cost-aware model routing, and token usage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="router-cost-profile" className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Router Profile:
          </label>
          <select
            id="router-cost-profile"
            aria-label="Multi-Model Router Cost Profile"
            value={costPreference}
            onChange={(e) => setCostPreference(e.target.value as CostPreference)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
          >
            <option value="economy">Economy (Flash Lite Priority)</option>
            <option value="balanced">Balanced (Task &amp; Cost Optimized)</option>
            <option value="quality">Quality (Gemini 4 Hydrogen Priority)</option>
          </select>

          <button
            type="button"
            onClick={() => void loadOrchestratorState()}
            disabled={loadingTelemetry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTelemetry ? 'animate-spin' : ''}`} />
            Refresh Router
          </button>
        </div>
      </div>

      {/* Live Multi-Model Router Metrics Strip */}
      {telemetry && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5 text-blue-500" />
              24h Routed Calls
            </p>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              {telemetry.last24h.totalCalls} calls
            </p>
            <p className="text-[11px] font-mono-tabular text-slate-500">
              {telemetry.last24h.cacheHits} cached · {telemetry.last24h.totalRetries} retries · {telemetry.last24h.fallbackCalls} failovers
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-sky-500" />
              Token Usage (24h)
            </p>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              {(telemetry.last24h.totalInputTokens + telemetry.last24h.totalOutputTokens).toLocaleString()} tok
            </p>
            <p className="text-[11px] font-mono-tabular text-slate-500">
              {telemetry.last24h.totalInputTokens.toLocaleString()} in · {telemetry.last24h.totalOutputTokens.toLocaleString()} out
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-emerald-500" />
              Estimated Cost (24h)
            </p>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              ${telemetry.last24h.totalEstimatedCostUsd.toFixed(5)}
            </p>
            <p className="text-[11px] font-mono-tabular text-slate-500">
              Avg latency {telemetry.last24h.avgLatencyMs}ms
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
              Model Breakers
            </p>
            <div className="space-y-0.5">
              {telemetry.circuitBreakers.map((cb) => (
                <div key={cb.model} className="flex items-center justify-between font-mono-tabular text-[11px]">
                  <span className="truncate pr-2 text-slate-700 dark:text-slate-300">{cb.model}</span>
                  <span
                    className={
                      cb.state === 'closed'
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : cb.state === 'open'
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-amber-600 dark:text-amber-400 font-semibold'
                    }
                  >
                    {cb.state.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Agent Selection & Boundary Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-3">
          <div>
            <label htmlFor="orchestrator-agent-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Select Specialized AI Agent
            </label>
            <select
              id="orchestrator-agent-select"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value as OrchestratorAgentSpec['id'])}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            >
              {agents.length === 0 ? (
                <>
                  <option value="difficulty_calibrator_agent">Difficulty Calibration Agent</option>
                  <option value="question_architect_agent">Question Architect Agent</option>
                  <option value="chief_curriculum_agent">Chief Curriculum &amp; Learning Objective Agent</option>
                  <option value="answer_verification_agent">Answer Verification &amp; Math Auditor Agent</option>
                  <option value="accessibility_bias_agent">Accessibility &amp; Bias Auditor Agent</option>
                  <option value="assessment_auditor_agent">Assessment Auditor Agent</option>
                  <option value="study_coach_agent">Study Coach &amp; Retention Agent</option>
                </>
              ) : (
                agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.stage})
                  </option>
                ))
              )}
            </select>
          </div>

          {activeAgent && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{activeAgent.name}</span>
                {predictedRoute && (
                  <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400 font-semibold">
                    Route: {predictedRoute.selectedModel}
                  </span>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-300">{activeAgent.responsibility}</p>
              <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                <p>
                  <strong className="text-slate-700 dark:text-slate-200">Permission Boundary:</strong>{' '}
                  <span className="text-slate-600 dark:text-slate-400">{activeAgent.permissionBoundary}</span>
                </p>
                <p>
                  <strong className="text-slate-700 dark:text-slate-200">Allowed Roles:</strong>{' '}
                  <span className="font-mono-tabular text-slate-600 dark:text-slate-400">
                    {activeAgent.allowedRoles.join(', ')}
                  </span>
                </p>
                <p>
                  <strong className="text-slate-700 dark:text-slate-200">Input Schema:</strong>{' '}
                  <span className="font-mono-tabular text-slate-500">{activeAgent.inputSchemaSummary}</span>
                </p>
                <p>
                  <strong className="text-slate-700 dark:text-slate-200">Output Schema:</strong>{' '}
                  <span className="font-mono-tabular text-slate-500">{activeAgent.outputSchemaSummary}</span>
                </p>
                {predictedRoute && (
                  <p className="text-blue-600 dark:text-sky-300">
                    <strong>Router Decision:</strong> {predictedRoute.routingReason} (
                    {MODEL_CATALOG[predictedRoute.selectedModel]?.tier || 'balanced'} tier)
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Validated Input Form */}
        <div className="lg:col-span-7 space-y-3 text-xs">
          {isAuditAgent && (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-800 dark:text-sky-200">
              {selectedQuizId
                ? `Ready to audit active Studio quiz (${selectedQuizId}) for statistical validity, distractor quality, and item discrimination.`
                : 'No quiz selected in sidebar — will audit the candidate question stem & distractors below.'}
            </div>
          )}
          {isReviewAgent || (isAuditAgent && !selectedQuizId) ? (
            <>
              <div>
                <label htmlFor="orch-q-title" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Question Stem to Audit / Calibrate
                </label>
                <textarea
                  id="orch-q-title"
                  rows={2}
                  value={questionTitle}
                  onChange={(e) => setQuestionTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label htmlFor="orch-q-options" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Candidate Options (one per line)
                </label>
                <textarea
                  id="orch-q-options"
                  rows={3}
                  value={optionsText}
                  onChange={(e) => setOptionsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="orch-target-diff" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Author Target Difficulty
                  </label>
                  <select
                    id="orch-target-diff"
                    value={difficultyInput}
                    onChange={(e) => setDifficultyInput(e.target.value as DifficultyLevel)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </div>

                {selectedAgentId === 'answer_verification_agent' && (
                  <div>
                    <label htmlFor="orch-correct-key" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Proposed Answer Key
                    </label>
                    <input
                      id="orch-correct-key"
                      type="text"
                      value={correctAnswer}
                      onChange={(e) => setCorrectAnswer(e.target.value)}
                      placeholder="e.g. b"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="orch-topic" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Target Topic
                  </label>
                  <input
                    id="orch-topic"
                    type="text"
                    value={topicInput}
                    onChange={(e) => setTopicInput(e.target.value)}
                    placeholder="e.g. Raft Consensus Quorum Safety"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="orch-diff" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Difficulty
                  </label>
                  <select
                    id="orch-diff"
                    value={difficultyInput}
                    onChange={(e) => setDifficultyInput(e.target.value as DifficultyLevel)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </div>
              </div>

              {(selectedAgentId === 'question_architect_agent' ||
                selectedAgentId === 'chief_curriculum_agent') && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="orch-bloom" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Bloom Cognitive Level
                    </label>
                    <select
                      id="orch-bloom"
                      value={cognitiveLevel}
                      onChange={(e) => setCognitiveLevel(e.target.value as BloomCognitiveLevel)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    >
                      {BLOOM_COGNITIVE_LEVELS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="orch-count" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Item Count (1-6)
                    </label>
                    <input
                      id="orch-count"
                      type="number"
                      min={1}
                      max={6}
                      value={countInput}
                      onChange={(e) => setCountInput(Math.min(6, Math.max(1, Number(e.target.value) || 2)))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono-tabular"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="orch-objectives" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Learning Objectives (optional, one per line)
                </label>
                <textarea
                  id="orch-objectives"
                  rows={2}
                  value={objectivesInput}
                  onChange={(e) => setObjectivesInput(e.target.value)}
                  placeholder="e.g. Justify why 2f+1 replicas are required to tolerate f crash faults."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500">
              Enforces schema validation, role boundary checks, and router fallback retries automatically.
            </span>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleExecuteAgent()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Executing Orchestrator...' : 'Execute Selected Agent'}
            </button>
          </div>
        </div>
      </div>

      {/* Execution Lifecycle & Output Inspector */}
      {executionResult && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              {executionResult.schemaValidation.valid ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <XCircle className="w-4 h-4 text-red-500" />
              )}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {executionResult.agentName} · State: {executionResult.lifecycleState.toUpperCase()}
              </span>
            </div>
            <span className="font-mono-tabular text-[11px] text-slate-500">
              {executionResult.routing.selectedModel} · {executionResult.routing.latencyMs}ms ·{' '}
              {executionResult.routing.inputTokens} in / {executionResult.routing.outputTokens} out · $
              {executionResult.routing.estimatedCostUsd.toFixed(6)}
              {executionResult.routing.retryCount > 0 ? ` · ${executionResult.routing.retryCount} retry` : ''}
              {executionResult.routing.fallbackUsed ? ' · FAILOVER' : ''}
            </span>
          </div>

          {/* Lifecycle Stages */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {executionResult.lifecycleSteps.map((st) => (
              <div
                key={st.step}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-2 space-y-0.5"
              >
                <p className="font-mono-tabular text-[10px] uppercase font-semibold text-blue-600 dark:text-sky-400">
                  {st.step.replace(/_/g, ' ')}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">{st.detail}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              Schema: {executionResult.schemaValidation.schemaName} (
              {executionResult.schemaValidation.valid ? 'Verified' : 'Failed'})
            </span>
            <span>
              <strong>Routing:</strong> {executionResult.routing.routingReason}
            </span>
          </div>

          {/* Structured Output Renderer */}
          {executionResult.agentId === 'question_architect_agent' &&
          Array.isArray(executionResult.output.drafts) ? (
            <div className="space-y-2">
              {(executionResult.output.drafts as Array<Record<string, unknown>>).map((d, idx) => {
                const biasAudit = d.biasAudit as { passed?: boolean; biasScore?: number; flags?: string[] } | undefined;
                const passed = biasAudit?.passed !== false;
                return (
                  <div
                    key={String(d.draftId || idx)}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 max-w-2xl">
                      <p className="font-mono-tabular text-[11px] text-slate-500">
                        Genome: Bloom={String(d.cognitiveLevel || 'analyze')} · Origin={String(d.sourceOrigin || 'question_architect_agent')} · Bias={biasAudit?.biasScore ?? 100}/100
                      </p>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{String(d.title || '')}</p>
                      {!passed && biasAudit?.flags && (
                        <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          {biasAudit.flags.join(' ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!passed}
                      onClick={() => void handleImportDraft(d)}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-red-600/60 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      {passed ? 'Approve & Add to Catalog' : 'Blocked by Bias Gate'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : executionResult.agentId === 'assessment_auditor_agent' ? (
            <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Pre-Publish Statistical &amp; Distractor Audit — {String(executionResult.output.quizTitle || 'Quiz')}
                </span>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                    executionResult.output.publishReady
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {executionResult.output.publishReady ? 'Publish Ready' : 'Needs Review'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded border border-slate-200 dark:border-slate-800 p-2">
                  <p className="text-[11px] text-slate-500">Statistical Validity</p>
                  <p className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {Number(executionResult.output.statisticalValidityScore || 0)}%
                  </p>
                </div>
                <div className="rounded border border-slate-200 dark:border-slate-800 p-2">
                  <p className="text-[11px] text-slate-500">Distractor Quality</p>
                  <p className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {Number(executionResult.output.distractorQualityScore || 0)}%
                  </p>
                </div>
                <div className="rounded border border-slate-200 dark:border-slate-800 p-2">
                  <p className="text-[11px] text-slate-500">Avg Discrimination</p>
                  <p className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {Number(executionResult.output.estimatedDiscrimination || 0)}
                  </p>
                </div>
                <div className="rounded border border-slate-200 dark:border-slate-800 p-2">
                  <p className="text-[11px] text-slate-500">Items / Attempts</p>
                  <p className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {Number(executionResult.output.questionCount || 0)} /{' '}
                    {Number(executionResult.output.sampleSizeAttempts || 0)}
                  </p>
                </div>
              </div>
              {Array.isArray(executionResult.output.recommendations) && (
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {(executionResult.output.recommendations as string[]).map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 overflow-x-auto font-mono-tabular text-[11px] text-slate-700 dark:text-slate-200">
              {JSON.stringify(executionResult.output, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* Per-Agent Token Usage Ledger */}
      {telemetry && telemetry.byAgent.length > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <p className="font-semibold text-slate-700 dark:text-slate-300">
            24h Agent Token Usage &amp; Cost Attribution
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {telemetry.byAgent.slice(0, 6).map((row) => (
              <div
                key={`${row.agentId}-${row.model}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 font-mono-tabular text-[11px]"
              >
                <span className="truncate text-slate-700 dark:text-slate-200">
                  {row.agentId} · <span className="text-blue-600 dark:text-sky-400">{row.model}</span>
                </span>
                <span className="shrink-0 text-slate-500">
                  {row.calls}x · {(row.inputTokens + row.outputTokens).toLocaleString()} tok · $
                  {Number(row.estimatedCostUsd || 0).toFixed(5)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
