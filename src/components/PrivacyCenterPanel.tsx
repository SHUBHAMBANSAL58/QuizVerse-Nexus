import { ArrowLeft, Bell, Database, Download, Lock, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, getAuthToken, setAuthToken } from '../utils/api';
import type { User } from '../types/quiz';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';

interface PrivacyCenterPanelProps {
  user: User | null;
  density: 'comfortable' | 'compact';
  onToggleDensity: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
  onAccountDeleted: () => void;
}

interface DataInventory {
  attempts: number;
  learningMemories: number;
  quizzesAuthored: number;
  certificates: number;
  achievements: number;
  developerApiKeys: number;
  developerWebhooks: number;
}

export function PrivacyCenterPanel({
  user,
  density,
  onToggleDensity,
  highContrast,
  onToggleHighContrast,
  onRequireAuth,
  onBackCommand,
  onNavigateRoute,
  onAccountDeleted,
}: PrivacyCenterPanelProps) {
  const [retentionDays, setRetentionDays] = useState(180);
  const [sharePulse, setSharePulse] = useState(true);
  const [storeTeachBack, setStoreTeachBack] = useState(true);

  const [inAppMilestones, setInAppMilestones] = useState(true);
  const [duelInvites, setDuelInvites] = useState(true);
  const [studyRoomAlerts, setStudyRoomAlerts] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);

  const [inventory, setInventory] = useState<DataInventory | null>(null);
  const [purgeType, setPurgeType] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadAll = useCallback(async () => {
    if (!user) return;
    try {
      const [privRes, notifRes, invRes] = await Promise.all([
        apiFetch<{
          preferences: {
            memoryRetentionDays: number;
            shareAnonymizedPulse: boolean;
            storeTeachBackMemories: boolean;
          };
        }>('/api/privacy/preferences'),
        apiFetch<{
          preferences: {
            inAppMilestones: boolean;
            duelInvites: boolean;
            studyRoomAlerts: boolean;
            weeklyDigest: boolean;
          };
        }>('/api/notifications/preferences'),
        apiFetch<{ inventory: DataInventory }>('/api/privacy/inventory'),
      ]);
      setRetentionDays(privRes.preferences.memoryRetentionDays);
      setSharePulse(privRes.preferences.shareAnonymizedPulse);
      setStoreTeachBack(privRes.preferences.storeTeachBackMemories);

      setInAppMilestones(notifRes.preferences.inAppMilestones);
      setDuelInvites(notifRes.preferences.duelInvites);
      setStudyRoomAlerts(notifRes.preferences.studyRoomAlerts);
      setWeeklyDigest(notifRes.preferences.weeklyDigest);

      setInventory(invRes.inventory);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load privacy preferences.');
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiFetch('/api/privacy/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          memoryRetentionDays: retentionDays,
          shareAnonymizedPulse: sharePulse,
          storeTeachBackMemories: storeTeachBack,
        }),
      });
      await apiFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          inAppMilestones,
          duelInvites,
          studyRoomAlerts,
          weeklyDigest,
        }),
      });
      setStatusMsg('Saved privacy, retention, and notification preferences.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handlePurgeMemories = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ deletedCount: number }>('/api/privacy/purge-memories', {
        method: 'POST',
        body: JSON.stringify(purgeType ? { memoryType: purgeType } : {}),
      });
      setStatusMsg(`Purged ${res.deletedCount} stored learning memory record(s).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to purge learning memories.');
    }
  };

  const handleExportAccountData = async () => {
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/privacy/export', { headers, credentials: 'include' });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'quizverse-nexus-data-export.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg('Downloaded complete account JSON export.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Data export failed.');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim() !== 'DELETE') {
      setErrorMsg('Type DELETE in the confirmation box before deleting your account.');
      return;
    }
    try {
      await apiFetch('/api/privacy/account', { method: 'DELETE' });
      setAuthToken(null);
      onAccountDeleted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Account deletion failed.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="privacy" onNavigate={onNavigateRoute} />}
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
            <Lock className="w-6 h-6 text-blue-600 dark:text-sky-400" />
            Privacy, Accessibility &amp; Preferences
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Control memory retention, anonymized community telemetry, notification channels, workspace contrast/density, and GDPR export/deletion.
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

      {/* Workspace Density & High Contrast (available even before sign-in) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Workspace Accessibility &amp; Density
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">Interface Density</p>
              <p className="text-slate-500 mt-0.5">Switch between standard spacing and compact high-information tables.</p>
            </div>
            <button
              type="button"
              onClick={onToggleDensity}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold capitalize whitespace-nowrap shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {density}
            </button>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">High-Contrast Mode</p>
              <p className="text-slate-500 mt-0.5">Boost border definitions and focus outlines for WCAG AAA legibility.</p>
            </div>
            <button
              type="button"
              aria-pressed={highContrast}
              onClick={onToggleHighContrast}
              className={`rounded-lg border px-3 py-1.5 font-semibold whitespace-nowrap shrink-0 ${
                highContrast
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {highContrast ? 'Enabled' : 'Standard'}
            </button>
          </div>
        </div>
      </section>

      {!user ? (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to view your stored learning data inventory, configure retention rules, or export/delete your account.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-semibold text-white"
          >
            Sign In
          </button>
        </section>
      ) : (
        <>
          {inventory && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-500" />
                Stored Record Inventory ({user.email})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
                {[
                  { label: 'Attempts', val: inventory.attempts },
                  { label: 'Memories', val: inventory.learningMemories },
                  { label: 'Authored Quizzes', val: inventory.quizzesAuthored },
                  { label: 'Certificates', val: inventory.certificates },
                  { label: 'Badges', val: inventory.achievements },
                  { label: 'API Keys', val: inventory.developerApiKeys },
                  { label: 'Webhooks', val: inventory.developerWebhooks },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <p className="text-slate-500 truncate">{item.label}</p>
                    <p className="mt-1 font-display text-xl font-bold font-mono-tabular">{item.val}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <form onSubmit={handleSavePrivacy} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Data Retention &amp; Telemetry Controls
              </h2>
              <div>
                <label htmlFor="retention-days" className="block font-medium mb-1">
                  Memory Retention Window (days)
                </label>
                <input
                  id="retention-days"
                  type="number"
                  min={7}
                  max={3650}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular"
                />
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharePulse}
                  onChange={(e) => setSharePulse(e.target.checked)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">Share Anonymized Activity Pulse</strong>
                  <span className="text-slate-500">Allow completed quiz aliases to contribute to the public community pulse.</span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={storeTeachBack}
                  onChange={(e) => setStoreTeachBack(e.target.checked)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">Store Teach-Back Misconception Notes</strong>
                  <span className="text-slate-500">Allow Study Lab Teach-Back mode to persist revision cues when requested.</span>
                </span>
              </label>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-500" />
                Notification Channels
              </h2>
              {[
                { label: 'Milestone & Achievement Toasts', checked: inAppMilestones, set: setInAppMilestones },
                { label: '1v1 Quiz Duel Challenges', checked: duelInvites, set: setDuelInvites },
                { label: 'Live Study Room Alerts', checked: studyRoomAlerts, set: setStudyRoomAlerts },
                { label: 'Weekly Mastery Digest', checked: weeklyDigest, set: setWeeklyDigest },
              ].map((item) => (
                <label key={item.label} className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.set(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span>
                </label>
              ))}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 font-semibold text-white"
                >
                  {saving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </section>
          </form>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4 text-xs">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Scoped Memory Purge &amp; Account Portability
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Memory category to purge"
                value={purgeType}
                onChange={(e) => setPurgeType(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              >
                <option value="">All Memory Types</option>
                <option value="misconception">Misconceptions Only</option>
                <option value="topic_note">Topic Notes Only</option>
                <option value="goal">Goals Only</option>
                <option value="revision_plan">Revision Plans Only</option>
              </select>
              <button
                type="button"
                onClick={() => void handlePurgeMemories()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3.5 py-2 font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purge Selected Memories
              </button>
              <button
                type="button"
                onClick={() => void handleExportAccountData()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                Export All Data (JSON)
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <input
                type="text"
                aria-label="Type DELETE to confirm account deletion"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="Type DELETE to erase account"
                className="rounded-lg border border-red-300 dark:border-red-900/60 bg-white dark:bg-slate-900 px-3 py-2"
              />
              <button
                type="button"
                onClick={() => void handleDeleteAccount()}
                className="rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 font-semibold text-white"
              >
                Permanently Delete Account
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
