import { Award, Medal, RefreshCw, Trophy } from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import {
  auth,
  subscribeGlobalLeaderboard,
  syncLeaderboardScoreToFirestore,
  type GlobalLeaderboardEntry,
} from '../lib/firebase';
import { apiFetch } from '../utils/api';
import type { User } from '../types/quiz';

interface GlobalLeaderboardProps {
  user: User | null;
  onRequireAuth?: () => void;
}

export function GlobalLeaderboard({ user, onRequireAuth }: GlobalLeaderboardProps) {
  const [entries, setEntries] = useState<GlobalLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (u) => setFbUser(u));
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    setLoading(true);
    setErrorMsg('');
    const unsub = subscribeGlobalLeaderboard(
      (items) => {
        setEntries(items);
        setLoading(false);
        setErrorMsg('');
      },
      (errMessage) => {
        setLoading(false);
        setErrorMsg(errMessage);
      },
      15,
    );
    return () => unsub();
  }, [reloadKey]);

  const handleSyncMyMastery = useCallback(async () => {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    if (!fbUser) {
      setSyncNotice('Sign in with Google to publish your mastery score to Firestore rankings.');
      onRequireAuth?.();
      return;
    }
    setSyncing(true);
    setSyncNotice('');
    try {
      const an = await apiFetch<{
        intelligence: { overallAccuracy: number; completedCount: number };
      }>('/api/analytics/me');
      const ok = await syncLeaderboardScoreToFirestore({
        displayName: user.name,
        role: user.role,
        totalMasteryPct: an.intelligence.overallAccuracy,
        completedAssessments: an.intelligence.completedCount,
        xp: user.xp,
      });
      setSyncNotice(
        ok
          ? `Published ${an.intelligence.overallAccuracy}% total mastery to Firestore leaderboard.`
          : 'Google account verification is required to update Firestore rankings.',
      );
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Unable to sync mastery score.');
    } finally {
      setSyncing(false);
    }
  }, [fbUser, onRequireAuth, user]);

  return (
    <section
      aria-label="Global mastery leaderboard"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-500" />
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Global Mastery Leaderboard
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Live Firestore rankings ordered by verified total mastery percentage across completed assessments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user && fbUser && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncMyMastery()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync My Mastery'}
            </button>
          )}
          {(!user || !fbUser) && onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors"
            >
              Sign In with Google to Rank
            </button>
          )}
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3.5 py-2 text-xs text-blue-700 dark:text-sky-300">
          {syncNotice}
        </div>
      )}

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300"
        >
          <span>Unable to reach Firestore global leaderboard. Please verify connection and retry.</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-lg border border-red-500/40 px-3 py-1 font-semibold hover:bg-red-500/10"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="Loading global leaderboard">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-12 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 animate-pulse"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center space-y-2">
          <Award className="w-7 h-7 mx-auto text-slate-400" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No global mastery rankings published yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Complete an assessment while signed in with Google to publish your verified total mastery percentage to Firestore.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 pr-3 font-medium">Rank</th>
                <th className="py-2.5 pr-3 font-medium">Learner</th>
                <th className="py-2.5 pr-3 font-medium hidden sm:table-cell">Role</th>
                <th className="py-2.5 pr-3 font-medium text-right">Assessments</th>
                <th className="py-2.5 pr-3 font-medium text-right hidden sm:table-cell">XP</th>
                <th className="py-2.5 font-medium text-right w-40">Total Mastery</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {entries.map((entry, idx) => {
                const rank = idx + 1;
                const isCurrentUser = Boolean(fbUser && entry.uid === fbUser.uid);
                return (
                  <tr
                    key={entry.uid}
                    className={
                      isCurrentUser
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-900/40'
                    }
                  >
                    <td className="py-3 pr-3 font-mono-tabular font-semibold">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          rank === 1
                            ? 'text-amber-500'
                            : rank === 2
                              ? 'text-slate-400'
                              : rank === 3
                                ? 'text-amber-700 dark:text-amber-600'
                                : 'text-slate-500'
                        }`}
                      >
                        {rank <= 3 && <Medal className="w-3.5 h-3.5" />}#{rank}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-2">
                        <span>{entry.displayName}</span>
                        {isCurrentUser && (
                          <span className="text-[11px] font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                            (You)
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 pr-3 capitalize text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                      {entry.role}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                      {entry.completedAssessments}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono-tabular text-slate-600 dark:text-slate-300 hidden sm:table-cell">
                      {entry.xp}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2.5 w-full">
                        <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden hidden sm:block">
                          <div
                            className={`h-full rounded-full ${
                              entry.totalMasteryPct >= 80
                                ? 'bg-emerald-500'
                                : entry.totalMasteryPct >= 55
                                  ? 'bg-blue-500'
                                  : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, entry.totalMasteryPct))}%` }}
                          />
                        </div>
                        <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100 w-12 text-right">
                          {entry.totalMasteryPct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
