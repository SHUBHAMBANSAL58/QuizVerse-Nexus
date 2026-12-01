export type AiTaskType =
  | 'question_generation'
  | 'audit_verification'
  | 'study_chat'
  | 'explanation'
  | 'vision_analysis'
  | 'audio_transcription'
  | 'council_agent';

export type CostPreference = 'economy' | 'balanced' | 'quality';
export type TaskComplexity = 'low' | 'medium' | 'high';

export interface ModelCatalogEntry {
  id: string;
  label: string;
  tier: 'economy' | 'balanced' | 'specialized';
  inputCostPer1MUsd: number;
  outputCostPer1MUsd: number;
  latencyClass: 'ultra_low' | 'low' | 'standard';
  capabilities: Array<'text' | 'json_schema' | 'vision' | 'audio'>;
  description: string;
}

export const MODEL_CATALOG: Record<string, ModelCatalogEntry> = {
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    tier: 'economy',
    inputCostPer1MUsd: 0.075,
    outputCostPer1MUsd: 0.3,
    latencyClass: 'ultra_low',
    capabilities: ['text', 'json_schema'],
    description: 'Ultra-low-cost, low-latency model optimized for verification, calibration, coaching, and rapid explanations.',
  },
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tier: 'balanced',
    inputCostPer1MUsd: 0.35,
    outputCostPer1MUsd: 1.05,
    latencyClass: 'low',
    capabilities: ['text', 'json_schema', 'vision'],
    description: 'Balanced high-accuracy model for structured question authoring, curriculum planning, and multimodal vision analysis.',
  },
  'gemini-3.5-transcribe': {
    id: 'gemini-3.5-transcribe',
    label: 'Gemini 3.5 Transcribe',
    tier: 'specialized',
    inputCostPer1MUsd: 0.25,
    outputCostPer1MUsd: 0.65,
    latencyClass: 'standard',
    capabilities: ['audio'],
    description: 'Dedicated speech-to-text transcription model for recorded study notes and audio dictation.',
  },
};

const LIGHTWEIGHT_AGENTS = new Set([
  'study_coach_agent',
  'accessibility_bias_agent',
  'difficulty_calibrator_agent',
]);

export interface ModelRouteDecision {
  primaryModel: string;
  fallbackModel: string | null;
  selectedModel: string;
  switchedFromPrimary: boolean;
  costPreference: CostPreference;
  complexityTier: TaskComplexity;
  routingReason: string;
}

export function selectModelRoute(params: {
  taskType: AiTaskType;
  agentId?: string;
  costPreference?: CostPreference;
  complexityTier?: TaskComplexity;
  openCircuitModels?: Set<string>;
  defaultModel?: string;
}): ModelRouteDecision {
  const costPreference: CostPreference = params.costPreference || 'balanced';
  const complexityTier: TaskComplexity = params.complexityTier || 'medium';
  const openCircuits = params.openCircuitModels ?? new Set<string>();

  let primaryModel = params.defaultModel || 'gemini-4-hydrogen';
  let fallbackModel: string | null = 'gemini-3.1-flash-lite';
  let routingReason = 'Balanced task-based model selection.';

  if (params.taskType === 'audio_transcription') {
    primaryModel = 'gemini-3.5-transcribe';
    fallbackModel = null;
    routingReason = 'Audio transcription requires specialized speech model.';
  } else if (params.taskType === 'vision_analysis') {
    primaryModel = 'gemini-4-hydrogen';
    fallbackModel = null;
    routingReason = 'Multimodal diagram/image interpretation requires vision-capable model.';
  } else if (costPreference === 'economy') {
    primaryModel = 'gemini-3.1-flash-lite';
    fallbackModel = 'gemini-4-hydrogen';
    routingReason = 'Economy cost profile routes text/agent tasks to ultra-low-cost Flash Lite.';
  } else if (costPreference === 'quality') {
    primaryModel = 'gemini-4-hydrogen';
    fallbackModel = 'gemini-3.1-flash-lite';
    routingReason = 'Quality profile prioritizes Gemini 4 Hydrogen reasoning precision.';
  } else {
    // Balanced dynamic switching based on task + agent complexity requirements
    const isLightweightTask =
      params.taskType === 'explanation' ||
      params.taskType === 'audit_verification' ||
      (params.taskType === 'study_chat' && complexityTier === 'low');
    const isLightweightAgent = Boolean(params.agentId && LIGHTWEIGHT_AGENTS.has(params.agentId));

    if ((isLightweightTask || isLightweightAgent) && complexityTier !== 'high') {
      primaryModel = 'gemini-3.1-flash-lite';
      fallbackModel = 'gemini-4-hydrogen';
      routingReason = `Balanced router optimized ${params.agentId || params.taskType} onto Flash Lite for lower cost & latency.`;
    } else {
      primaryModel = 'gemini-4-hydrogen';
      fallbackModel = 'gemini-3.1-flash-lite';
      routingReason = `Balanced router selected Gemini 4 Hydrogen for high-precision ${params.agentId || params.taskType}.`;
    }
  }

  let selectedModel = primaryModel;
  let switchedFromPrimary = false;

  if (openCircuits.has(primaryModel) && fallbackModel && !openCircuits.has(fallbackModel)) {
    selectedModel = fallbackModel;
    switchedFromPrimary = true;
    routingReason = `Primary model ${primaryModel} circuit breaker is open; dynamically failed over to ${fallbackModel}.`;
  }

  return {
    primaryModel,
    fallbackModel,
    selectedModel,
    switchedFromPrimary,
    costPreference,
    complexityTier,
    routingReason,
  };
}

export function estimateTokenCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const entry = MODEL_CATALOG[model] ?? MODEL_CATALOG['gemini-4-hydrogen'];
  const inCost = (Math.max(0, inputTokens) / 1_000_000) * entry.inputCostPer1MUsd;
  const outCost = (Math.max(0, outputTokens) / 1_000_000) * entry.outputCostPer1MUsd;
  return Number((inCost + outCost).toFixed(7));
}
