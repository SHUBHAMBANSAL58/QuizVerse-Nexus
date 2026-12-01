import crypto from 'node:crypto';
import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import { db } from './db';
import {
  MODEL_CATALOG,
  estimateTokenCostUsd,
  selectModelRoute,
  type AiTaskType,
  type CostPreference,
  type TaskComplexity,
} from '../src/lib/modelRouterPolicy';

export type { AiTaskType, CostPreference, TaskComplexity };
export { MODEL_CATALOG };

export interface AiTaskPolicy {
  model: string;
  fallbackModel: string | null;
  costTier: 'economy' | 'balanced' | 'specialized';
  timeoutMs: number;
  maxRetries: number;
  cacheable: boolean;
  cacheTtlMs: number;
  promptVersion: string;
}

export const AI_TASK_POLICIES: Record<AiTaskType, AiTaskPolicy> = {
  question_generation: {
    model: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.1-flash-lite',
    costTier: 'balanced',
    timeoutMs: 25_000,
    maxRetries: 2,
    cacheable: false,
    cacheTtlMs: 0,
    promptVersion: 'qgen-v3',
  },
  audit_verification: {
    model: 'gemini-3.1-flash-lite',
    fallbackModel: 'gemini-4-hydrogen',
    costTier: 'economy',
    timeoutMs: 18_000,
    maxRetries: 2,
    cacheable: true,
    cacheTtlMs: 15 * 60_000,
    promptVersion: 'audit-v3',
  },
  study_chat: {
    model: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.1-flash-lite',
    costTier: 'balanced',
    timeoutMs: 22_000,
    maxRetries: 1,
    cacheable: false,
    cacheTtlMs: 0,
    promptVersion: 'chat-v2',
  },
  explanation: {
    model: 'gemini-3.1-flash-lite',
    fallbackModel: 'gemini-4-hydrogen',
    costTier: 'economy',
    timeoutMs: 18_000,
    maxRetries: 2,
    cacheable: true,
    cacheTtlMs: 20 * 60_000,
    promptVersion: 'explain-v3',
  },
  vision_analysis: {
    model: 'gemini-4-hydrogen',
    fallbackModel: null,
    costTier: 'balanced',
    timeoutMs: 25_000,
    maxRetries: 1,
    cacheable: false,
    cacheTtlMs: 0,
    promptVersion: 'vision-v2',
  },
  audio_transcription: {
    model: 'gemini-3.5-transcribe',
    fallbackModel: null,
    costTier: 'specialized',
    timeoutMs: 30_000,
    maxRetries: 1,
    cacheable: false,
    cacheTtlMs: 0,
    promptVersion: 'transcribe-v1',
  },
  council_agent: {
    model: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.1-flash-lite',
    costTier: 'balanced',
    timeoutMs: 22_000,
    maxRetries: 1,
    cacheable: false,
    cacheTtlMs: 0,
    promptVersion: 'council-v3',
  },
};

export type CircuitState = 'closed' | 'open' | 'half_open';

interface BreakerRecord {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number;
  lastError: string;
}

interface CacheEntry<T = unknown> {
  value: T;
  model: string;
  expiresAt: number;
}

const CIRCUIT_FAILURE_THRESHOLD = 4;
const CIRCUIT_COOLDOWN_MS = 30_000;
const MAX_CACHE_ENTRIES = 150;

const breakers = new Map<string, BreakerRecord>();
const responseCache = new Map<string, CacheEntry>();

function getOrCreateBreaker(model: string): BreakerRecord {
  let rec = breakers.get(model);
  if (!rec) {
    rec = { state: 'closed', consecutiveFailures: 0, openedAt: 0, lastError: '' };
    breakers.set(model, rec);
  }
  if (rec.state === 'open' && Date.now() - rec.openedAt >= CIRCUIT_COOLDOWN_MS) {
    rec.state = 'half_open';
  }
  return rec;
}

function getOpenCircuitSet(): Set<string> {
  const open = new Set<string>();
  for (const model of Object.keys(MODEL_CATALOG)) {
    if (getOrCreateBreaker(model).state === 'open') {
      open.add(model);
    }
  }
  return open;
}

function isCacheEnabledByFlag(): boolean {
  try {
    const row = db
      .prepare('SELECT enabled FROM feature_flags WHERE key = ?')
      .get('response_cache_enabled') as { enabled: number } | undefined;
    return row ? Boolean(row.enabled) : true;
  } catch {
    return true;
  }
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientUpstreamError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (msg.includes('gemini_api_key_not_configured')) return false;
  if (msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('invalid argument')) {
    return false;
  }
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('timeout') ||
    msg.includes('resource_exhausted') ||
    msg.includes('econnreset') ||
    msg.includes('unavailable') ||
    msg.includes('fetch failed')
  );
}

function classifyErrorCode(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') return 'KEY_NOT_CONFIGURED';
  if (msg === 'AI_CIRCUIT_OPEN') return 'CIRCUIT_OPEN';
  if (msg.toLowerCase().includes('timeout')) return 'TIMEOUT';
  if (msg.includes('429') || msg.toLowerCase().includes('resource_exhausted')) return 'RATE_LIMIT_429';
  if (msg.includes('403') || msg.toLowerCase().includes('permission_denied')) return 'FORBIDDEN_403';
  if (msg.includes('404') || msg.toLowerCase().includes('not_found')) return 'MODEL_NOT_FOUND_404';
  return 'UPSTREAM_ERROR';
}

function recordAiCallLog(params: {
  userId?: string | null;
  taskType: AiTaskType;
  agentId: string;
  model: string;
  promptVersion: string;
  cacheHit: boolean;
  status: 'success' | 'cached' | 'error' | 'circuit_open';
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  retryCount?: number;
  fallbackUsed?: boolean;
  estimatedCostUsd?: number;
  errorCode?: string;
}) {
  try {
    db.prepare(`
      INSERT INTO ai_call_logs (
        id, user_id, task_type, agent_id, model, prompt_version, cache_hit, status,
        latency_ms, input_tokens, output_tokens, retry_count, fallback_used, estimated_cost_usd, error_code, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.userId ?? null,
      params.taskType,
      params.agentId,
      params.model,
      params.promptVersion,
      params.cacheHit ? 1 : 0,
      params.status,
      Math.max(0, Math.round(params.latencyMs)),
      params.inputTokens ?? 0,
      params.outputTokens ?? 0,
      params.retryCount ?? 0,
      params.fallbackUsed ? 1 : 0,
      params.estimatedCostUsd ?? 0,
      params.errorCode ?? '',
      new Date().toISOString(),
    );
  } catch {
    // Telemetry logging never blocks request execution
  }
}

function setCachedEntry<T>(key: string, value: T, model: string, ttlMs: number) {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    value,
    model,
    expiresAt: Date.now() + ttlMs,
  });
}

function getCachedEntry<T>(key: string): CacheEntry<T> | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry as CacheEntry<T>;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`AI request timeout after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ExecuteAiTaskOptions<T> {
  taskType: AiTaskType;
  userId?: string | null;
  agentId?: string;
  costPreference?: CostPreference;
  complexityTier?: TaskComplexity;
  allowFallback?: boolean;
  cacheKey?: string;
  bypassCache?: boolean;
  clientFactory?: () => GoogleGenAI;
  sleepFn?: (ms: number) => Promise<void>;
  execute: (ctx: { ai: GoogleGenAI; model: string; promptVersion: string }) => Promise<{
    result: T;
    rawResponse?: GenerateContentResponse;
  }>;
}

export interface ExecuteAiTaskResult<T> {
  result: T;
  model: string;
  primaryModel: string;
  fallbackUsed: boolean;
  retryCount: number;
  routingReason: string;
  cacheHit: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export async function executeAiTask<T>(opts: ExecuteAiTaskOptions<T>): Promise<ExecuteAiTaskResult<T>> {
  const policy = AI_TASK_POLICIES[opts.taskType];
  const agentId = opts.agentId || 'router';
  const startedAt = Date.now();

  const route = selectModelRoute({
    taskType: opts.taskType,
    agentId,
    costPreference: opts.costPreference || 'balanced',
    complexityTier: opts.complexityTier || 'medium',
    openCircuitModels: getOpenCircuitSet(),
    defaultModel: policy.model,
  });

  const canUseCache =
    policy.cacheable &&
    !opts.bypassCache &&
    Boolean(opts.cacheKey) &&
    isCacheEnabledByFlag();

  if (canUseCache && opts.cacheKey) {
    const fullKey = `${opts.taskType}:${policy.promptVersion}:${route.costPreference}:${opts.cacheKey}`;
    const cached = getCachedEntry<T>(fullKey);
    if (cached !== null) {
      const latencyMs = Date.now() - startedAt;
      recordAiCallLog({
        userId: opts.userId,
        taskType: opts.taskType,
        agentId,
        model: cached.model,
        promptVersion: policy.promptVersion,
        cacheHit: true,
        status: 'cached',
        latencyMs,
      });
      return {
        result: cached.value,
        model: cached.model,
        primaryModel: route.primaryModel,
        fallbackUsed: false,
        retryCount: 0,
        routingReason: `${route.routingReason} (Served from TTL cache)`,
        cacheHit: true,
        latencyMs,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
    }
  }

  // Validate key availability before touching circuit breakers
  const ai = opts.clientFactory ? opts.clientFactory() : getGeminiClient();

  const candidateModels: string[] = [route.selectedModel];
  if (
    opts.allowFallback !== false &&
    route.fallbackModel &&
    route.fallbackModel !== route.selectedModel &&
    getOrCreateBreaker(route.fallbackModel).state !== 'open'
  ) {
    candidateModels.push(route.fallbackModel);
  }

  const sleep = opts.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let totalRetries = 0;
  let lastError: unknown;
  let circuitBlockedAll = true;

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const targetModel = candidateModels[mIdx];
    const isFallbackAttempt = mIdx > 0 || route.switchedFromPrimary;
    const breaker = getOrCreateBreaker(targetModel);

    if (breaker.state === 'open') {
      continue;
    }
    circuitBlockedAll = false;

    const maxAttempts = mIdx === 0 ? policy.maxRetries + 1 : 1;
    let modelFailed = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const { result, rawResponse } = await withTimeout(
          opts.execute({ ai, model: targetModel, promptVersion: policy.promptVersion }),
          policy.timeoutMs,
        );

        breaker.state = 'closed';
        breaker.consecutiveFailures = 0;
        breaker.lastError = '';

        const latencyMs = Date.now() - startedAt;
        const usage = rawResponse?.usageMetadata;
        const inputTokens = Number(usage?.promptTokenCount ?? 0);
        const outputTokens = Number(usage?.candidatesTokenCount ?? 0);
        const estimatedCostUsd = estimateTokenCostUsd(targetModel, inputTokens, outputTokens);

        if (canUseCache && opts.cacheKey) {
          const fullKey = `${opts.taskType}:${policy.promptVersion}:${route.costPreference}:${opts.cacheKey}`;
          setCachedEntry(fullKey, result, targetModel, policy.cacheTtlMs);
        }

        recordAiCallLog({
          userId: opts.userId,
          taskType: opts.taskType,
          agentId,
          model: targetModel,
          promptVersion: policy.promptVersion,
          cacheHit: false,
          status: 'success',
          latencyMs,
          inputTokens,
          outputTokens,
          retryCount: totalRetries,
          fallbackUsed: isFallbackAttempt,
          estimatedCostUsd,
        });

        return {
          result,
          model: targetModel,
          primaryModel: route.primaryModel,
          fallbackUsed: isFallbackAttempt,
          retryCount: totalRetries,
          routingReason: isFallbackAttempt
            ? `${route.routingReason} Failover executed via ${targetModel}.`
            : route.routingReason,
          cacheHit: false,
          latencyMs,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
        };
      } catch (err) {
        lastError = err;
        if (attempt + 1 < maxAttempts && isTransientUpstreamError(err)) {
          totalRetries += 1;
          const backoffMs = 250 * Math.pow(2, attempt);
          await sleep(backoffMs);
          continue;
        }
        modelFailed = true;
        break;
      }
    }

    if (modelFailed) {
      const msg = lastError instanceof Error ? lastError.message : String(lastError);
      if (msg !== 'GEMINI_API_KEY_NOT_CONFIGURED') {
        breaker.consecutiveFailures += 1;
        breaker.lastError = msg.slice(0, 240);
        if (breaker.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD || breaker.state === 'half_open') {
          breaker.state = 'open';
          breaker.openedAt = Date.now();
        }
      }
      if (!isTransientUpstreamError(lastError)) {
        break;
      }
    }
  }

  if (circuitBlockedAll) {
    const latencyMs = Date.now() - startedAt;
    recordAiCallLog({
      userId: opts.userId,
      taskType: opts.taskType,
      agentId,
      model: route.selectedModel,
      promptVersion: policy.promptVersion,
      cacheHit: false,
      status: 'circuit_open',
      latencyMs,
      retryCount: totalRetries,
      errorCode: 'CIRCUIT_OPEN',
    });
    throw new Error('AI gateway circuit breaker is temporarily open due to repeated upstream failures. Please retry shortly.');
  }

  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  const latencyMs = Date.now() - startedAt;
  recordAiCallLog({
    userId: opts.userId,
    taskType: opts.taskType,
    agentId,
    model: candidateModels[candidateModels.length - 1] || route.selectedModel,
    promptVersion: policy.promptVersion,
    cacheHit: false,
    status: 'error',
    latencyMs,
    retryCount: totalRetries,
    fallbackUsed: candidateModels.length > 1,
    errorCode: classifyErrorCode(lastError),
  });

  throw lastError instanceof Error ? lastError : new Error(msg);
}

export function getRouterHealthSnapshot() {
  const models = Array.from(
    new Set([
      ...Object.keys(MODEL_CATALOG),
      ...Object.values(AI_TASK_POLICIES).map((p) => p.model),
    ]),
  );
  return {
    keyConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    cacheSize: responseCache.size,
    cacheEnabled: isCacheEnabledByFlag(),
    routingStrategies: ['economy', 'balanced', 'quality'] as CostPreference[],
    modelCatalog: Object.values(MODEL_CATALOG),
    circuitBreakers: models.map((model) => {
      const rec = getOrCreateBreaker(model);
      return {
        model,
        state: rec.state,
        consecutiveFailures: rec.consecutiveFailures,
        lastError: rec.lastError || null,
      };
    }),
    policies: AI_TASK_POLICIES,
  };
}

export function resetAiRouterForTests() {
  breakers.clear();
  responseCache.clear();
}
