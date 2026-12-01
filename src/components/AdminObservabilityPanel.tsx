import { Activity, Cpu, Database, RefreshCw, ShieldAlert, ToggleLeft, ToggleRight, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';

interface ObservabilitySummary {
  startedAt: string;
  http: {
    totalRequests: number;
    error4xxCount: number;
    error5xxCount: number;
    rateLimitedCount: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
  websocket: {
    arenaActiveRooms: number;
    arenaConnectedSockets: number;
    liveTutorActiveSessions: number;
  };
  database: {
    users: number;
    quizzes: number;
    attempts: number;
    memories: number;
    councilRuns: number;
  };
  aiGateway: {
    keyConfigured: boolean;
    cacheSize: number;
    cacheEnabled: boolean;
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
      totalRetries?: number;
      fallbackCalls?: number;
      totalEstimatedCostUsd?: number;
    };
    byTask: Array<{
      taskType: string;
      model: string;
      calls: number;
      errors: number;
      retries?: number;
      inputTokens?: number;
      outputTokens?: number;
      estimatedCostUsd?: number;
      avgLatencyMs: number;
    }>;
    byAgent?: Array<{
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
  };
  recentEvents: Array<{
    id: string;
    eventType: string;
    actorId: string | null;
    entityType: string;
    entityId: string;
    status: string;
    createdAt: string;
  }>;
  featureFlags: Array<{
    key: string;
    enabled: boolean;
    rolloutPct: number;
    description: string;
    updatedBy: string | null;
    updatedAt: string;
  }>;
}

export function AdminObservabilityPanel() {
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await apiFetch<ObservabilitySummary>('/api/observability/summary');
      setSummary(data);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load observability summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleToggleFlag = async (key: string, nextEnabled: boolean) => {
    setTogglingKey(key);
    setErr('');
    try {
      await apiFetch(`/api/admin/feature-flags/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      await loadSummary();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to toggle feature flag.');
    } finally {
      setTogglingKey(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-500" />
            Platform Observability, AI Gateway & Feature Flags
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Live HTTP latency, Multi-Model Router circuit breakers, WebSocket connections, domain events, and runtime toggles.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Telemetry
        </button>
      </div>

      {err && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
          {err}
        </div>
      )}

      {summary && (
        <>
          {/* Top Metric Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-blue-500" />
                HTTP API Latency
              </p>
              <p className="font-display text-lg font-bold font-mono-tabular">
                {summary.http.p50LatencyMs}ms / {summary.http.p95LatencyMs}ms
              </p>
              <p className="text-[11px] font-mono-tabular text-slate-500">
                p50 / p95 · {summary.http.totalRequests} reqs ({summary.http.error5xxCount} 5xx)
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-sky-500" />
                AI Gateway (24h)
              </p>
              <p className="font-display text-lg font-bold font-mono-tabular">
                {summary.aiGateway.last24h.totalCalls} calls · {(summary.aiGateway.last24h.totalInputTokens + summary.aiGateway.last24h.totalOutputTokens).toLocaleString()} tok
              </p>
              <p className="text-[11px] font-mono-tabular text-slate-500">
                {summary.aiGateway.last24h.cacheHits} cached · {summary.aiGateway.last24h.totalRetries ?? 0} retries · $
                {Number(summary.aiGateway.last24h.totalEstimatedCostUsd ?? 0).toFixed(5)}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                Live WebSockets
              </p>
              <p className="font-display text-lg font-bold font-mono-tabular">
                {summary.websocket.arenaConnectedSockets + summary.websocket.liveTutorActiveSessions} sockets
              </p>
              <p className="text-[11px] font-mono-tabular text-slate-500">
                {summary.websocket.arenaActiveRooms} arena rooms · {summary.websocket.liveTutorActiveSessions} voice tutors
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-indigo-500" />
                SQLite Core Records
              </p>
              <p className="font-display text-lg font-bold font-mono-tabular">
                {summary.database.attempts} attempts
              </p>
              <p className="text-[11px] font-mono-tabular text-slate-500">
                {summary.database.users} users · {summary.database.memories} memories · {summary.database.councilRuns} council
              </p>
            </div>
          </div>

          {/* Circuit Breakers & Feature Flags */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-blue-500" />
                AI Circuit Breakers & Task Usage
              </h3>
              <div className="space-y-2">
                {summary.aiGateway.circuitBreakers.map((cb) => (
                  <div
                    key={cb.model}
                    className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">{cb.model}</p>
                      {cb.lastError && <p className="text-[11px] text-amber-600 dark:text-amber-400 truncate max-w-xs">{cb.lastError}</p>}
                    </div>
                    <span
                      className={`font-mono-tabular font-semibold uppercase text-[11px] ${
                        cb.state === 'closed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : cb.state === 'open'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {cb.state.replace('_', ' ')} ({cb.consecutiveFailures} fail)
                    </span>
                  </div>
                ))}
              </div>

              {summary.aiGateway.byTask.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">24h AI Breakdown by Task</p>
                  {summary.aiGateway.byTask.map((row) => (
                    <div key={`${row.taskType}-${row.model}`} className="flex justify-between font-mono-tabular text-[11px] text-slate-500">
                      <span>{row.taskType} ({row.model})</span>
                      <span>
                        {row.calls} calls · {((row.inputTokens ?? 0) + (row.outputTokens ?? 0)).toLocaleString()} tok · $
                        {Number(row.estimatedCostUsd ?? 0).toFixed(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {summary.aiGateway.byAgent && summary.aiGateway.byAgent.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">24h AI Breakdown by Agent</p>
                  {summary.aiGateway.byAgent.map((row) => (
                    <div key={`${row.agentId}-${row.model}`} className="flex justify-between font-mono-tabular text-[11px] text-slate-500">
                      <span>{row.agentId} ({row.model})</span>
                      <span>
                        {row.calls} calls · {row.retries} retries · {(row.inputTokens + row.outputTokens).toLocaleString()} tok
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Runtime Feature Flags ({summary.featureFlags.length})
              </h3>
              <div className="space-y-2">
                {summary.featureFlags.map((flag) => (
                  <div
                    key={flag.key}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">{flag.key}</p>
                      <p className="text-slate-500">{flag.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={togglingKey === flag.key}
                      aria-label={`Toggle ${flag.key}`}
                      onClick={() => void handleToggleFlag(flag.key, !flag.enabled)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${
                        flag.enabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {flag.enabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                      {flag.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Domain Events Feed */}
          <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Domain Events Outbox ({summary.recentEvents.length})
            </h3>
            {summary.recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500">No domain events recorded yet.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1 text-xs font-mono-tabular text-slate-500">
                {summary.recentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-4 py-1 border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <span>
                      <strong className="text-slate-800 dark:text-slate-200">{ev.eventType}</strong> · {ev.entityType}:
                      {ev.entityId.slice(0, 14)}
                    </span>
                    <span>{new Date(ev.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
