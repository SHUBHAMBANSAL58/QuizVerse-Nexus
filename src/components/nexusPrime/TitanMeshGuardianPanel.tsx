import { Activity, Laptop, Link2, OctagonAlert, RefreshCw, Shield, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

export interface CommandMeshConnectorRecord {
  id: string;
  provider: string;
  label: string;
  scopes: string[];
  status: string;
  credentialHint: string;
  endpointUrl: string;
  lastHealthCheckAt: string | null;
  latencyMs: number;
}

export interface GuardianStatusPayload {
  overallHealth: string;
  sqliteLatencyMs: number;
  aiConfigured: boolean;
  voiceGatewayReady: boolean;
  activeMissions: number;
  pendingApprovals: number;
  recentToolBlocks: number;
  anomalies: string[];
  checkedAt: string;
}

interface DesktopCompanionSpec {
  browserCapabilities: string[];
  requiresNativeDesktopWrapper: string[];
  explicitPrivacyBoundaries: string[];
}

interface TitanMeshGuardianPanelProps {
  initialConnectors: CommandMeshConnectorRecord[];
  initialGuardian: GuardianStatusPayload | null;
  desktopCompanionSpec: DesktopCompanionSpec | null;
  onEmergencyStopped?: () => void;
}

export function TitanMeshGuardianPanel({
  initialConnectors,
  initialGuardian,
  desktopCompanionSpec,
  onEmergencyStopped,
}: TitanMeshGuardianPanelProps) {
  const [connectors, setConnectors] = useState<CommandMeshConnectorRecord[]>(initialConnectors);
  const [guardian, setGuardian] = useState<GuardianStatusPayload | null>(initialGuardian);
  const [provider, setProvider] = useState('github');
  const [label, setLabel] = useState('QuizVerse Course Repo');
  const [endpointUrl, setEndpointUrl] = useState('https://api.github.com');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setConnectors(initialConnectors);
  }, [initialConnectors]);

  useEffect(() => {
    setGuardian(initialGuardian);
  }, [initialGuardian]);

  const handleRegisterConnector = async () => {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ connector: CommandMeshConnectorRecord }>('/api/nexus-prime/connectors', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          label,
          endpointUrl,
          scopes: ['read:context'],
        }),
      });
      setConnectors((prev) => [res.connector, ...prev]);
      setMsg(`Connector "${res.connector.label}" registered safely.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to register connector.');
    }
  };

  const handleHealthCheck = async (id: string) => {
    try {
      const res = await apiFetch<{ id: string; status: string; latencyMs: number; checkedAt: string }>(
        `/api/nexus-prime/connectors/${id}/health`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setConnectors((prev) =>
        prev.map((c) => (c.id === id ? { ...c, status: res.status, latencyMs: res.latencyMs, lastHealthCheckAt: res.checkedAt } : c)),
      );
    } catch {
      // ignore
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await apiFetch(`/api/nexus-prime/connectors/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) });
      setConnectors((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'revoked', credentialHint: 'revoked' } : c)));
      setMsg('Connector access revoked immediately.');
    } catch {
      // ignore
    }
  };

  const handleRefreshGuardian = async () => {
    try {
      const res = await apiFetch<{ guardian: GuardianStatusPayload }>('/api/nexus-prime/guardian/status');
      setGuardian(res.guardian);
    } catch {
      // ignore
    }
  };

  const handleEmergencyStop = async () => {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ cancelledTaskCount: number; guardian: GuardianStatusPayload }>(
        '/api/nexus-prime/guardian/emergency-stop',
        { method: 'POST', body: JSON.stringify({}) },
      );
      setGuardian(res.guardian);
      setMsg(`Guardian Emergency Stop engaged: halted ${res.cancelledTaskCount} active mission(s).`);
      onEmergencyStopped?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Emergency stop failed.');
    }
  };

  return (
    <div data-testid="titan-mesh-guardian-panel" className="space-y-6">
      {/* TITAN Guardian Telemetry & Emergency Stop */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600" />
              TITAN Guardian · System Telemetry &amp; Safety Control
            </h2>
            <p className="text-xs text-slate-500">
              Continuous SQLite health, API readiness, permission block monitoring, and instant emergency halt.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshGuardian()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probe
            </button>
            <button
              type="button"
              data-testid="guardian-emergency-stop-btn"
              onClick={() => void handleEmergencyStop()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              <OctagonAlert className="w-3.5 h-3.5" />
              Emergency Stop
            </button>
          </div>
        </div>

        {guardian && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-[10px] uppercase text-slate-500">System Health</p>
              <p className="font-mono-tabular text-sm font-bold text-emerald-600 dark:text-emerald-400 uppercase">
                {guardian.overallHealth}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-[10px] uppercase text-slate-500">SQLite Latency</p>
              <p className="font-mono-tabular text-sm font-bold">{guardian.sqliteLatencyMs} ms</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-[10px] uppercase text-slate-500">Active Missions</p>
              <p className="font-mono-tabular text-sm font-bold">{guardian.activeMissions}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-[10px] uppercase text-slate-500">Pending Approvals</p>
              <p className="font-mono-tabular text-sm font-bold text-amber-600 dark:text-amber-400">
                {guardian.pendingApprovals}
              </p>
            </div>
          </div>
        )}

        {guardian && guardian.anomalies.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
            {guardian.anomalies.map((a, idx) => (
              <p key={idx}>• {a}</p>
            ))}
          </div>
        )}

        {err && <p className="text-xs text-red-600">{err}</p>}
        {msg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{msg}</p>}
      </section>

      {/* Command Mesh Connectors */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600" />
            Command Mesh · Scoped External Connectors ({connectors.length})
          </h3>
          <p className="text-xs text-slate-500">
            All connector endpoints pass SSRF private-network blocking and support immediate revocation.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRegisterConnector();
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs"
        >
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          >
            <option value="github">GitHub</option>
            <option value="google_workspace">Google Workspace</option>
            <option value="microsoft_365">Microsoft 365</option>
            <option value="cloud_storage">Cloud Storage</option>
            <option value="lms_xapi">LMS / xAPI</option>
            <option value="mcp_server">MCP Server</option>
          </select>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Connector label"
            className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          />
          <input
            type="url"
            value={endpointUrl}
            onChange={(e) => setEndpointUrl(e.target.value)}
            placeholder="https://api.example.com"
            className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular"
          />
          <button
            type="submit"
            data-testid="connector-register-btn"
            className="sm:col-span-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 font-semibold text-white"
          >
            Connect
          </button>
        </form>

        <div className="space-y-2 text-xs">
          {connectors.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-3"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {c.label} <span className="font-mono-tabular text-[10px] text-slate-500">({c.provider})</span>
                </p>
                <p className="font-mono-tabular text-[10px] text-slate-500">
                  Status: {c.status} · Scopes: {c.scopes.join(', ')} · {c.latencyMs}ms
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleHealthCheck(c.id)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px]"
                >
                  <Activity className="w-3 h-3" />
                  Health
                </button>
                {c.status !== 'revoked' && (
                  <button
                    type="button"
                    data-testid={`connector-revoke-${c.id}`}
                    onClick={() => void handleRevoke(c.id)}
                    className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2.5 py-1 text-[11px] font-semibold text-red-600"
                  >
                    <Unplug className="w-3 h-3" />
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Desktop Companion Boundary Architecture */}
      {desktopCompanionSpec && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3 text-xs">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Laptop className="w-4 h-4 text-blue-600" />
            Desktop Companion · Honest Browser vs OS Permission Architecture
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">Available in Browser PWA</p>
              {desktopCompanionSpec.browserCapabilities.map((item, i) => (
                <p key={i} className="text-[11px] text-slate-600 dark:text-slate-300">• {item}</p>
              ))}
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="font-semibold text-amber-700 dark:text-amber-300">Requires Native OS Wrapper</p>
              {desktopCompanionSpec.requiresNativeDesktopWrapper.map((item, i) => (
                <p key={i} className="text-[11px] text-slate-600 dark:text-slate-300">• {item}</p>
              ))}
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="font-semibold text-blue-700 dark:text-sky-300">Privacy Guarantees</p>
              {desktopCompanionSpec.explicitPrivacyBoundaries.map((item, i) => (
                <p key={i} className="text-[11px] text-slate-600 dark:text-slate-300">• {item}</p>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
