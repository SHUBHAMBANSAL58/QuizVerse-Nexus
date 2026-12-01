import { ArrowLeft, Check, Copy, Download, KeyRound, Send, Shield, Terminal, Trash2, Webhook } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, getAuthToken } from '../utils/api';
import type { QuizRecord, User } from '../types/quiz';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';

interface DeveloperConsolePanelProps {
  user: User | null;
  quizzes: QuizRecord[];
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

interface DeveloperKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  revokedAt: string | null;
  createdAt: string;
}

interface DeveloperWebhookItem {
  id: string;
  url: string;
  events: string[];
  secretHint: string;
  active: boolean;
  lastStatusCode: number | null;
  lastDeliveredAt: string | null;
  createdAt: string;
}

export function DeveloperConsolePanel({
  user,
  quizzes,
  onRequireAuth,
  onBackCommand,
  onNavigateRoute,
}: DeveloperConsolePanelProps) {
  const [keys, setKeys] = useState<DeveloperKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<DeveloperWebhookItem[]>([]);
  const [keyName, setKeyName] = useState('');
  const [freshRawToken, setFreshRawToken] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [freshWebhookSecret, setFreshWebhookSecret] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id || '');
  const [xapiPreview, setXapiPreview] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadDeveloperAssets = useCallback(async () => {
    if (!user) return;
    try {
      const [kRes, wRes] = await Promise.all([
        apiFetch<{ keys: DeveloperKeyItem[] }>('/api/developer/keys'),
        apiFetch<{ webhooks: DeveloperWebhookItem[] }>('/api/developer/webhooks'),
      ]);
      setKeys(kRes.keys || []);
      setWebhooks(wRes.webhooks || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load developer assets.');
    }
  }, [user]);

  useEffect(() => {
    void loadDeveloperAssets();
  }, [loadDeveloperAssets]);

  useEffect(() => {
    if (!selectedQuizId && quizzes.length > 0) {
      setSelectedQuizId(quizzes[0].id);
    }
  }, [quizzes, selectedQuizId]);

  const handleMintKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setErrorMsg('');
    setStatusMsg('');
    setFreshRawToken('');
    try {
      const res = await apiFetch<{ key: DeveloperKeyItem; rawToken: string; notice: string }>('/api/developer/keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName, scopes: ['quizzes:read', 'xapi:export', 'webhooks:manage'] }),
      });
      setFreshRawToken(res.rawToken);
      setKeyName('');
      setStatusMsg(res.notice);
      await loadDeveloperAssets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mint API key.');
    }
  };

  const handleRevokeKey = async (id: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/developer/keys/${id}`, { method: 'DELETE' });
      await loadDeveloperAssets();
      setStatusMsg('Revoked API key.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke key.');
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setErrorMsg('');
    setStatusMsg('');
    setFreshWebhookSecret('');
    try {
      const res = await apiFetch<{ webhook: DeveloperWebhookItem; signingSecret: string; notice: string }>(
        '/api/developer/webhooks',
        {
          method: 'POST',
          body: JSON.stringify({
            url: webhookUrl,
            events: ['attempt.submitted', 'quiz.published', 'certificate.issued'],
          }),
        },
      );
      setFreshWebhookSecret(res.signingSecret);
      setWebhookUrl('');
      setStatusMsg(res.notice);
      await loadDeveloperAssets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register webhook.');
    }
  };

  const handleTestWebhook = async (id: string) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ delivered: boolean; statusCode: number; message: string }>(
        `/api/developer/webhooks/${id}/test`,
        { method: 'POST' },
      );
      setStatusMsg(res.message);
      await loadDeveloperAssets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Webhook test failed.');
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/developer/webhooks/${id}`, { method: 'DELETE' });
      await loadDeveloperAssets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete webhook.');
    }
  };

  const handleExportStandard = async (format: 'xapi' | 'qti') => {
    if (!selectedQuizId) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const endpoint =
        format === 'xapi'
          ? `/api/developer/quizzes/${selectedQuizId}/export-xapi`
          : `/api/quizzes/${selectedQuizId}/export-qti`;
      const res = await fetch(endpoint, { headers, credentials: 'include' });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const text = await res.text();
      if (format === 'xapi') {
        setXapiPreview(text.slice(0, 2600));
      }
      const blob = new Blob([text], {
        type: format === 'xapi' ? 'application/json' : 'application/xml',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = format === 'xapi' ? `quiz-${selectedQuizId}-xapi.json` : `quiz-${selectedQuizId}-qti.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported ${format.toUpperCase()} package for selected assessment.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Standards export failed.');
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
        {onNavigateRoute && <WorkspacePillarBar currentRoute="developer" onNavigate={onNavigateRoute} />}
        <div className="mx-auto max-w-3xl py-10 text-center space-y-4">
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Developer &amp; Standards Console
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to mint SHA-256 hashed API keys, register SSRF-guarded HMAC webhooks, and export ADL xAPI 1.0.3 or QTI XML packages.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In to Developer Console
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="developer" onNavigate={onNavigateRoute} />}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackCommand}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Command Center
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Terminal className="w-6 h-6 text-blue-600 dark:text-sky-400" />
            Developer Platform &amp; Interoperability
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Scoped API tokens, HMAC-SHA256 signed webhook endpoints, and standards-compliant xAPI / QTI XML exports.
          </p>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* API Keys Section */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-500" />
            API Keys (SHA-256 Hashed at Rest)
          </h2>

          <form onSubmit={handleMintKey} className="flex gap-2">
            <input
              type="text"
              aria-label="New API key name"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key label (e.g., LMS Sync Worker)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            />
            <button
              type="submit"
              disabled={keyName.trim().length < 2}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 font-semibold text-white whitespace-nowrap shrink-0"
            >
              Mint API Key
            </button>
          </form>

          {freshRawToken && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2">
              <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                One-Time Secret Token (copy now)
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 font-mono-tabular text-[11px] break-all">{freshRawToken}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(freshRawToken);
                    setCopiedToken(true);
                    window.setTimeout(() => setCopiedToken(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-emerald-600/40 px-2.5 py-1 font-semibold"
                >
                  {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedToken ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {keys.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">No API keys created yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {keys.map((k) => (
                <div key={k.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{k.name}</p>
                    <p className="text-[11px] font-mono-tabular text-slate-500">
                      {k.keyPrefix}… · {k.scopes.join(', ')} · {k.revokedAt ? 'Revoked' : 'Active'}
                    </p>
                  </div>
                  {!k.revokedAt && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeKey(k.id)}
                      className="rounded border border-red-300 dark:border-red-900/60 px-2.5 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SSRF-Guarded Webhooks Section */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Webhook className="w-4 h-4 text-blue-500" />
              Signed Webhooks
            </h2>
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-emerald-500" />
              Public HTTPS/HTTP · HMAC-SHA256
            </span>
          </div>

          <form onSubmit={handleCreateWebhook} className="flex gap-2">
            <input
              type="url"
              aria-label="Webhook endpoint URL"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://example.org/webhooks/quizverse"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            />
            <button
              type="submit"
              disabled={!webhookUrl.trim()}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 font-semibold text-white whitespace-nowrap shrink-0"
            >
              Add Webhook
            </button>
          </form>

          {freshWebhookSecret && (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 space-y-1">
              <p className="font-semibold text-blue-800 dark:text-sky-300">Signing Secret (HMAC-SHA256)</p>
              <code className="block font-mono-tabular text-[11px] break-all">{freshWebhookSecret}</code>
            </div>
          )}

          {webhooks.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">No outbound webhook subscriptions registered.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {webhooks.map((wh) => (
                <div key={wh.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono-tabular text-slate-900 dark:text-slate-100 truncate">{wh.url}</p>
                    <p className="text-[11px] text-slate-500">
                      Secret {wh.secretHint} · {wh.events.join(', ')}
                      {wh.lastStatusCode !== null ? ` · Last HTTP ${wh.lastStatusCode}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTestWebhook(wh.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Send className="w-3 h-3" />
                      Test Dispatch
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete webhook ${wh.url}`}
                      onClick={() => void handleDeleteWebhook(wh.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Standards Interoperability (xAPI + QTI) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Standards Interoperability Export (ADL xAPI 1.0.3 &amp; IMS QTI XML)
            </h2>
            <p className="text-slate-500 mt-0.5">
              Export portable assessment manifests and interaction statements for external LMS &amp; LRS ingestion.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select quiz for standards export"
              value={selectedQuizId}
              onChange={(e) => setSelectedQuizId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 max-w-xs"
            >
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedQuizId}
              onClick={() => void handleExportStandard('xapi')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export xAPI JSON
            </button>
            <button
              type="button"
              disabled={!selectedQuizId}
              onClick={() => void handleExportStandard('qti')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export QTI XML
            </button>
          </div>
        </div>

        {xapiPreview && (
          <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono-tabular text-[11px] text-slate-800 dark:text-slate-200">
            {xapiPreview}
          </pre>
        )}
      </section>
    </div>
  );
}
