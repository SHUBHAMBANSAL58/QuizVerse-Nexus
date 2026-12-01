import crypto from 'node:crypto';
import { db } from './db';
import { getRouterHealthSnapshot } from './aiRouter';
import { getArenaTelemetry } from './arenaWs';
import { getLiveTutorActiveCount } from './liveTutorWs';

const MAX_LATENCY_SAMPLES = 250;

interface HttpTelemetryState {
  startedAt: string;
  totalRequests: number;
  error4xxCount: number;
  error5xxCount: number;
  rateLimitedCount: number;
  latenciesMs: number[];
}

const httpState: HttpTelemetryState = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  error4xxCount: 0,
  error5xxCount: 0,
  rateLimitedCount: 0,
  latenciesMs: [],
};

export function recordHttpRequestMetric(statusCode: number, durationMs: number) {
  httpState.totalRequests += 1;
  if (statusCode === 429) httpState.rateLimitedCount += 1;
  if (statusCode >= 400 && statusCode < 500) httpState.error4xxCount += 1;
  if (statusCode >= 500) httpState.error5xxCount += 1;
  httpState.latenciesMs.push(Math.max(0, Math.round(durationMs)));
  if (httpState.latenciesMs.length > MAX_LATENCY_SAMPLES) {
    httpState.latenciesMs.shift();
  }
}

function percentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function emitDomainEvent(params: {
  eventType: string;
  actorId?: string | null;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
}): string {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO domain_events (
        id, event_type, actor_id, entity_type, entity_id, payload_json, status, retry_count, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'processed', 0, ?, ?)
    `).run(
      id,
      params.eventType,
      params.actorId ?? null,
      params.entityType,
      params.entityId,
      JSON.stringify(params.payload ?? {}),
      now,
      now,
    );
  } catch {
    // Domain event persistence should not break main flow if called outside initialized test DB
  }
  return id;
}

export interface FeatureFlagRecord {
  key: string;
  enabled: boolean;
  rolloutPct: number;
  description: string;
  updatedBy: string | null;
  updatedAt: string;
}

export function getFeatureFlags(): FeatureFlagRecord[] {
  const rows = db
    .prepare('SELECT key, enabled, rollout_pct, description, updated_by, updated_at FROM feature_flags ORDER BY key ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    key: String(r.key),
    enabled: Boolean(r.enabled),
    rolloutPct: Number(r.rollout_pct ?? 100),
    description: String(r.description || ''),
    updatedBy: r.updated_by ? String(r.updated_by) : null,
    updatedAt: String(r.updated_at),
  }));
}

export function isFeatureEnabled(key: string): boolean {
  const row = db
    .prepare('SELECT enabled FROM feature_flags WHERE key = ?')
    .get(key) as { enabled: number } | undefined;
  return row ? Boolean(row.enabled) : true;
}

export function setFeatureFlag(key: string, enabled: boolean, actorId: string): FeatureFlagRecord | null {
  const existing = db.prepare('SELECT key FROM feature_flags WHERE key = ?').get(key);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare('UPDATE feature_flags SET enabled = ?, updated_by = ?, updated_at = ? WHERE key = ?').run(
    enabled ? 1 : 0,
    actorId,
    now,
    key,
  );
  const updated = db
    .prepare('SELECT key, enabled, rollout_pct, description, updated_by, updated_at FROM feature_flags WHERE key = ?')
    .get(key) as Record<string, unknown>;
  return {
    key: String(updated.key),
    enabled: Boolean(updated.enabled),
    rolloutPct: Number(updated.rollout_pct ?? 100),
    description: String(updated.description || ''),
    updatedBy: updated.updated_by ? String(updated.updated_by) : null,
    updatedAt: String(updated.updated_at),
  };
}

export function getAiRouterTelemetrySnapshot() {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const aiAgg = db
    .prepare(`
      SELECT
        COUNT(*) as totalCalls,
        SUM(CASE WHEN status = 'cached' OR cache_hit = 1 THEN 1 ELSE 0 END) as cacheHits,
        SUM(CASE WHEN status = 'error' OR status = 'circuit_open' THEN 1 ELSE 0 END) as failures,
        COALESCE(AVG(latency_ms), 0) as avgLatencyMs,
        COALESCE(SUM(input_tokens), 0) as totalInputTokens,
        COALESCE(SUM(output_tokens), 0) as totalOutputTokens,
        COALESCE(SUM(retry_count), 0) as totalRetries,
        COALESCE(SUM(fallback_used), 0) as fallbackCalls,
        COALESCE(SUM(estimated_cost_usd), 0) as totalEstimatedCostUsd
      FROM ai_call_logs
      WHERE created_at >= ?
    `)
    .get(sinceIso) as {
      totalCalls: number;
      cacheHits: number | null;
      failures: number | null;
      avgLatencyMs: number | null;
      totalInputTokens: number | null;
      totalOutputTokens: number | null;
      totalRetries: number | null;
      fallbackCalls: number | null;
      totalEstimatedCostUsd: number | null;
    };

  const aiByTask = db
    .prepare(`
      SELECT
        task_type as taskType,
        model,
        COUNT(*) as calls,
        SUM(CASE WHEN status = 'error' OR status = 'circuit_open' THEN 1 ELSE 0 END) as errors,
        COALESCE(SUM(retry_count), 0) as retries,
        COALESCE(SUM(input_tokens), 0) as inputTokens,
        COALESCE(SUM(output_tokens), 0) as outputTokens,
        COALESCE(SUM(estimated_cost_usd), 0) as estimatedCostUsd,
        ROUND(AVG(latency_ms), 1) as avgLatencyMs
      FROM ai_call_logs
      WHERE created_at >= ?
      GROUP BY task_type, model
      ORDER BY calls DESC
    `)
    .all(sinceIso) as Array<{
      taskType: string;
      model: string;
      calls: number;
      errors: number;
      retries: number;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      avgLatencyMs: number;
    }>;

  const aiByAgent = db
    .prepare(`
      SELECT
        agent_id as agentId,
        model,
        COUNT(*) as calls,
        SUM(CASE WHEN status = 'error' OR status = 'circuit_open' THEN 1 ELSE 0 END) as errors,
        COALESCE(SUM(retry_count), 0) as retries,
        COALESCE(SUM(fallback_used), 0) as fallbacks,
        COALESCE(SUM(input_tokens), 0) as inputTokens,
        COALESCE(SUM(output_tokens), 0) as outputTokens,
        COALESCE(SUM(estimated_cost_usd), 0) as estimatedCostUsd,
        ROUND(AVG(latency_ms), 1) as avgLatencyMs
      FROM ai_call_logs
      WHERE created_at >= ?
      GROUP BY agent_id, model
      ORDER BY calls DESC
    `)
    .all(sinceIso) as Array<{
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

  return {
    ...getRouterHealthSnapshot(),
    last24h: {
      totalCalls: Number(aiAgg.totalCalls || 0),
      cacheHits: Number(aiAgg.cacheHits || 0),
      failures: Number(aiAgg.failures || 0),
      avgLatencyMs: Math.round(Number(aiAgg.avgLatencyMs || 0)),
      totalInputTokens: Number(aiAgg.totalInputTokens || 0),
      totalOutputTokens: Number(aiAgg.totalOutputTokens || 0),
      totalRetries: Number(aiAgg.totalRetries || 0),
      fallbackCalls: Number(aiAgg.fallbackCalls || 0),
      totalEstimatedCostUsd: Number(Number(aiAgg.totalEstimatedCostUsd || 0).toFixed(6)),
    },
    byTask: aiByTask,
    byAgent: aiByAgent,
  };
}

export function getObservabilitySummary() {
  const dbCounts = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    quizzes: (db.prepare('SELECT COUNT(*) as c FROM quizzes').get() as { c: number }).c,
    attempts: (db.prepare('SELECT COUNT(*) as c FROM attempts').get() as { c: number }).c,
    memories: (db.prepare('SELECT COUNT(*) as c FROM learning_memories').get() as { c: number }).c,
    councilRuns: (db.prepare('SELECT COUNT(*) as c FROM ai_council_runs').get() as { c: number }).c,
  };

  const recentEvents = db
    .prepare(`
      SELECT id, event_type as eventType, actor_id as actorId, entity_type as entityType, entity_id as entityId, status, created_at as createdAt
      FROM domain_events
      ORDER BY created_at DESC
      LIMIT 20
    `)
    .all() as Array<{
      id: string;
      eventType: string;
      actorId: string | null;
      entityType: string;
      entityId: string;
      status: string;
      createdAt: string;
    }>;

  const arena = getArenaTelemetry();
  const liveTutorActive = getLiveTutorActiveCount();

  return {
    startedAt: httpState.startedAt,
    http: {
      totalRequests: httpState.totalRequests,
      error4xxCount: httpState.error4xxCount,
      error5xxCount: httpState.error5xxCount,
      rateLimitedCount: httpState.rateLimitedCount,
      p50LatencyMs: percentile(httpState.latenciesMs, 50),
      p95LatencyMs: percentile(httpState.latenciesMs, 95),
    },
    websocket: {
      arenaActiveRooms: arena.activeRooms,
      arenaConnectedSockets: arena.connectedSockets,
      liveTutorActiveSessions: liveTutorActive,
    },
    database: dbCounts,
    aiGateway: getAiRouterTelemetrySnapshot(),
    recentEvents,
    featureFlags: getFeatureFlags(),
  };
}

export function resetHttpMetricsForTests() {
  httpState.totalRequests = 0;
  httpState.error4xxCount = 0;
  httpState.error5xxCount = 0;
  httpState.rateLimitedCount = 0;
  httpState.latenciesMs = [];
}
