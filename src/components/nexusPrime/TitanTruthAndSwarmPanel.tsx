import { Cpu, Play, Scale, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { NexusToolSpec } from '../../lib/nexusPrimeCore';
import type { TitanSwarmRoleSpec, TruthAuditReport } from '../../lib/titanEngines';
import { apiFetch } from '../../utils/api';

export interface TruthAuditRecord {
  id: string;
  subject: string;
  verdict: 'verified' | 'cautioned' | 'failed';
  confidenceScore: number;
  report: TruthAuditReport;
  createdAt: string;
}

interface AuditLogEntry {
  id: string;
  toolName: string;
  category: string;
  requiredScope: string;
  status: string;
  verificationStatus: string;
  createdAt: string;
}

interface TitanTruthAndSwarmPanelProps {
  swarmRoles: TitanSwarmRoleSpec[];
  tools: NexusToolSpec[];
  initialAudits: TruthAuditRecord[];
  auditLog: AuditLogEntry[];
  onRefreshAudit?: () => void;
  onRequireAuth?: () => void;
}

export function TitanTruthAndSwarmPanel({
  swarmRoles,
  tools,
  initialAudits,
  auditLog,
  onRefreshAudit,
  onRequireAuth,
}: TitanTruthAndSwarmPanelProps) {
  const [audits, setAudits] = useState<TruthAuditRecord[]>(initialAudits);
  const [subject, setSubject] = useState('Kinematics & Arithmetic Sanity Check');
  const [claimsText, setClaimsText] = useState('12 * 4 = 48\nKinetic energy scales quadratically with velocity.');
  const [sourceText, setSourceText] = useState(
    'Classical mechanics shows kinetic energy equals 0.5 * m * v^2, scaling quadratically with velocity.',
  );
  const [busy, setBusy] = useState(false);
  const [truthErr, setTruthErr] = useState('');

  const [selectedTool, setSelectedTool] = useState('summarize_learning_progress');
  const [toolArgsText, setToolArgsText] = useState('{}');
  const [toolResultJson, setToolResultJson] = useState('');
  const [toolErr, setToolErr] = useState('');

  useEffect(() => {
    setAudits(initialAudits);
  }, [initialAudits]);

  const handleRunAudit = async () => {
    if (!subject.trim()) return;
    setBusy(true);
    setTruthErr('');
    try {
      const res = await apiFetch<{ audit: TruthAuditRecord & TruthAuditReport }>('/api/nexus-prime/truth/verify', {
        method: 'POST',
        body: JSON.stringify({
          subject,
          claimsText,
          sourceText,
        }),
      });
      const normalized: TruthAuditRecord = {
        id: res.audit.id,
        subject: res.audit.subject,
        verdict: res.audit.verdict,
        confidenceScore: res.audit.confidenceScore,
        report: res.audit.report || res.audit,
        createdAt: res.audit.createdAt || new Date().toISOString(),
      };
      setAudits((prev) => [normalized, ...prev]);
    } catch (err) {
      const status = (err as { statusCode?: number } | null)?.statusCode;
      const msg = err instanceof Error ? err.message : 'Unable to run truth audit.';
      if (status === 401 || /authentication required/i.test(msg)) {
        onRequireAuth?.();
        setTruthErr('Session verification required — please sign in to run truth audits.');
      } else {
        setTruthErr(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunDirectTool = async () => {
    setToolErr('');
    try {
      const parsedArgs = JSON.parse(toolArgsText || '{}') as Record<string, unknown>;
      const res = await apiFetch<Record<string, unknown>>(`/api/nexus-prime/tools/${selectedTool}`, {
        method: 'POST',
        body: JSON.stringify({ args: parsedArgs }),
      });
      setToolResultJson(JSON.stringify(res, null, 2));
      onRefreshAudit?.();
    } catch (err) {
      const status = (err as { statusCode?: number } | null)?.statusCode;
      const msg = err instanceof Error ? err.message : 'Tool execution error.';
      if (status === 401 || /authentication required/i.test(msg)) {
        onRequireAuth?.();
        setToolErr('Session verification required — please sign in to run TITAN tools.');
      } else {
        setToolErr(msg);
      }
    }
  };

  const latestAudit = audits[0] || null;

  return (
    <div data-testid="titan-swarm-truth-panel" className="space-y-6">
      {/* Truth Engine Verifier */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-600" />
            TITAN Truth Engine · Independent Verification &amp; Contradiction Audit
          </h2>
          <p className="text-xs text-slate-500">
            Verifies equations deterministically, checks internal contradictions, corroborates against reference text, and explicitly discloses uncertainty.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-6 space-y-2.5 min-w-0">
            <input
              type="text"
              data-testid="truth-subject-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Audit subject..."
              className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-semibold"
            />
            <textarea
              rows={3}
              data-testid="truth-claims-input"
              value={claimsText}
              onChange={(e) => setClaimsText(e.target.value)}
              placeholder="One claim or equation per line (e.g. 2 + 2 = 5)"
              className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 font-mono-tabular"
            />
            <textarea
              rows={2}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Optional grounding source excerpt..."
              className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5"
            />
            {truthErr && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 break-words">{truthErr}</p>
            )}
            <button
              type="button"
              disabled={busy}
              data-testid="truth-verify-btn"
              onClick={() => void handleRunAudit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 font-semibold text-white"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {busy ? 'Auditing...' : 'Run Independent Truth Audit'}
            </button>
          </div>

          <div className="lg:col-span-6 min-w-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3 break-words">
            {latestAudit ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">{latestAudit.subject}</span>
                  <span
                    data-testid="truth-latest-verdict"
                    className={`font-mono-tabular text-[11px] font-bold uppercase px-2 py-0.5 rounded border ${
                      latestAudit.verdict === 'verified'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : latestAudit.verdict === 'failed'
                          ? 'border-red-500/40 bg-red-500/10 text-red-600'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {latestAudit.verdict} · {Math.round(latestAudit.confidenceScore * 100)}%
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-200">{latestAudit.report.summary}</p>
                {latestAudit.report.contradictions?.map((c, idx) => (
                  <p key={idx} className="text-[11px] text-red-600 dark:text-red-400 flex items-start gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    {c}
                  </p>
                ))}
                {latestAudit.report.verifiedClaims?.map((vc, idx) => (
                  <p key={idx} className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    ✓ {vc.statement} — {vc.evidence}
                  </p>
                ))}
                {latestAudit.report.uncertainClaims?.map((uc, idx) => (
                  <p key={idx} className="text-[11px] text-amber-700 dark:text-amber-300">
                    ! {uc.statement} — {uc.evidence}
                  </p>
                ))}
              </>
            ) : (
              <p className="text-slate-500">Run a deterministic verification check to inspect claim audit telemetry.</p>
            )}
          </div>
        </div>
      </section>

      {/* 11-Role TITAN Swarm Registry */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-600" />
            TITAN Swarm · {swarmRoles.length} Specialized Agent Roles
          </h3>
          <p className="text-xs text-slate-500">
            Independent DAG waves run concurrent branches with explicit tool allowlists, cost unit caps, timeouts, and retry boundaries.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {swarmRoles.map((role) => (
            <div key={role.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-slate-900 dark:text-slate-100">{role.label}</span>
                <span className="font-mono-tabular text-[10px] text-blue-600 dark:text-sky-400">
                  Cap {role.maxCostUnits}u · {Math.round(role.timeoutMs / 1000)}s · Retries {role.retryLimit}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300">{role.specialty}</p>
              <p className="font-mono-tabular text-[10px] text-slate-500">
                Tools: {role.allowedTools.join(', ')}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Typed Tool Runner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Wrench className="w-4 h-4 text-blue-600" />
          TITAN Hands · Typed Tool Runner ({tools.length} Tools)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <select
            value={selectedTool}
            onChange={(e) => setSelectedTool(e.target.value)}
            className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          >
            {tools.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.category})
              </option>
            ))}
          </select>
          <input
            type="text"
            value={toolArgsText}
            onChange={(e) => setToolArgsText(e.target.value)}
            placeholder='JSON args e.g. {"query":"Physics"}'
            className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular"
          />
          <button
            type="button"
            onClick={() => void handleRunDirectTool()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 font-semibold text-white"
          >
            <Play className="w-3.5 h-3.5" />
            Execute Tool
          </button>
        </div>

        {toolErr && <p className="text-xs text-red-600">{toolErr}</p>}
        {toolResultJson && (
          <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono-tabular text-[11px] text-sky-300">
            {toolResultJson}
          </pre>
        )}

        {auditLog.length > 0 && (
          <div className="max-h-40 overflow-y-auto space-y-1 text-[11px]">
            {auditLog.slice(0, 8).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 px-3 py-1.5"
              >
                <span className="font-mono-tabular font-semibold">{entry.toolName}</span>
                <span className="text-slate-500">scope: {entry.requiredScope}</span>
                <span className="font-mono-tabular font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                  {entry.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
