import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { Award, CalendarCheck2, Check, Cloud, Flame } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  auth,
  signInWithGoogleFirebase,
  subscribeUserAchievementsDoc,
  syncStreakToUserDoc,
  type FirestoreUserAchievementsDoc,
} from '../lib/firebase';
import { buildDailyStreakSummary } from '../lib/streakTracker';
import { apiFetch, setAuthToken } from '../utils/api';
import type { User } from '../types/quiz';

interface DailyStreakTrackerProps {
  user: User;
  streakDays: number;
  bestStreakDays?: number;
  lastActiveDate?: string;
  activeDates?: string[];
  onUserLinked?: (user: User) => void;
}

export function DailyStreakTracker({
  user,
  streakDays,
  bestStreakDays = 0,
  lastActiveDate = '',
  activeDates = [],
  onUserLinked,
}: DailyStreakTrackerProps) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudDoc, setCloudDoc] = useState<FirestoreUserAchievementsDoc | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [syncError, setSyncError] = useState('');
  const lastAutoSyncSignatureRef = useRef('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setFbUser(nextUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!fbUser || !fbUser.emailVerified) {
      setCloudDoc(null);
      setCloudLoading(false);
      return;
    }

    setCloudLoading(true);
    setSyncError('');
    const unsub = subscribeUserAchievementsDoc(
      fbUser.uid,
      (docRecord) => {
        setCloudDoc(docRecord);
        setCloudLoading(false);
      },
      (msg) => {
        setSyncError(msg);
        setCloudLoading(false);
      },
    );

    return () => unsub();
  }, [fbUser]);

  const mergedStreakDays = Math.max(streakDays, cloudDoc?.streakDays ?? 0);
  const mergedBestStreak = Math.max(
    bestStreakDays,
    mergedStreakDays,
    cloudDoc?.bestStreakDays ?? 0,
  );
  const mergedLastActive = lastActiveDate || cloudDoc?.lastActiveDate || '';
  const mergedActiveDates = useMemo(() => {
    const set = new Set<string>([...activeDates, ...(cloudDoc?.activeDates ?? [])]);
    return Array.from(set).sort().slice(-31);
  }, [activeDates, cloudDoc?.activeDates]);

  const summary = useMemo(
    () =>
      buildDailyStreakSummary({
        streakDays: mergedStreakDays,
        bestStreakDays: mergedBestStreak,
        lastActiveDate: mergedLastActive,
        activeDates: mergedActiveDates,
      }),
    [mergedStreakDays, mergedBestStreak, mergedLastActive, mergedActiveDates],
  );

  const handleSyncToFirestore = useCallback(
    async (explicitTrigger = false) => {
      if (!fbUser || !fbUser.emailVerified) return;
      if (explicitTrigger) {
        setSyncError('');
        setSyncStatus('');
      }
      setSyncing(true);
      try {
        const ok = await syncStreakToUserDoc({
          displayName: user.name,
          streakDays: summary.streakDays,
          bestStreakDays: summary.bestStreakDays,
          lastActiveDate: summary.lastActiveDate,
          activeDates: summary.activeDates,
        });
        if (ok && explicitTrigger) {
          setSyncStatus(
            `Synced ${summary.streakDays}-day streak (${summary.activeDates.length} active day record(s)) to Firestore /users/${fbUser.uid}.`,
          );
        }
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Unable to sync streak to Firestore.');
      } finally {
        setSyncing(false);
      }
    },
    [fbUser, summary.activeDates, summary.bestStreakDays, summary.lastActiveDate, summary.streakDays, user.name],
  );

  // Automatically sync streak changes to /users/{uid} when verified Google user is signed in
  useEffect(() => {
    if (!fbUser || !fbUser.emailVerified || cloudLoading) return;
    const localDatesKey = summary.activeDates.join(',');
    const remoteDatesKey = (cloudDoc?.activeDates ?? []).join(',');
    const needsUpdate =
      !cloudDoc ||
      cloudDoc.streakDays < summary.streakDays ||
      cloudDoc.bestStreakDays < summary.bestStreakDays ||
      (summary.lastActiveDate && cloudDoc.lastActiveDate !== summary.lastActiveDate) ||
      localDatesKey !== remoteDatesKey;

    const signature = `${fbUser.uid}:${summary.streakDays}:${summary.bestStreakDays}:${summary.lastActiveDate}:${localDatesKey}`;
    if (needsUpdate && lastAutoSyncSignatureRef.current !== signature) {
      lastAutoSyncSignatureRef.current = signature;
      void handleSyncToFirestore(false);
    }
  }, [fbUser, cloudLoading, cloudDoc, summary, handleSyncToFirestore]);

  const handleLinkGoogleAndSync = async () => {
    setSyncError('');
    setSyncStatus('');
    setSyncing(true);
    try {
      const { user: googleUser, idToken } = await signInWithGoogleFirebase();
      const res = await apiFetch<{ user: User; token?: string }>('/api/auth/firebase', {
        method: 'POST',
        body: JSON.stringify({
          idToken,
          name: googleUser.displayName || user.name,
        }),
      });
      if (res.token) setAuthToken(res.token);
      await syncStreakToUserDoc({
        displayName: res.user.name,
        streakDays: summary.streakDays,
        bestStreakDays: summary.bestStreakDays,
        lastActiveDate: summary.lastActiveDate,
        activeDates: summary.activeDates,
      });
      setSyncStatus(
        `Synced ${summary.streakDays}-day streak to Firestore /users/${googleUser.uid}.`,
      );
      onUserLinked?.(res.user);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to connect Google account for streak sync.',
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section
      aria-label="Daily Streak Tracker"
      className="scroll-mt-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-500" />
              Daily Streak Tracker
            </h2>
            <span className="font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-400">
              {summary.streakDays} {summary.streakDays === 1 ? 'Day' : 'Days'} Active
            </span>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                summary.completedToday
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              {summary.completedToday ? 'Checked In Today' : 'Complete a Quiz Today'}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Visual progress markers for consecutive days of active quizzing, synced directly to your Firestore user document.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {fbUser && fbUser.emailVerified ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Cloud className="w-3.5 h-3.5" />
                Firestore users/{fbUser.uid.slice(0, 8)}... ({cloudDoc?.streakDays ?? summary.streakDays}d synced)
              </span>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncToFirestore(true)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                {syncing ? 'Syncing...' : 'Sync Streak to Firestore'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleLinkGoogleAndSync()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 text-blue-600 dark:text-sky-400 hover:bg-blue-600 hover:text-white px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5" />
              {syncing ? 'Connecting...' : 'Sync Streak to Firestore'}
            </button>
          )}
        </div>
      </div>

      {syncStatus && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300"
        >
          {syncStatus}
        </div>
      )}

      {syncError && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
        >
          {syncError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 7-Day Rolling Visual Progress Markers */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <CalendarCheck2 className="w-4 h-4 text-amber-500" />
              7-Day Activity Cadence
            </span>
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
              Best Streak: {summary.bestStreakDays}d · {summary.activeDates.length} Active Days
            </span>
          </div>

          <div
            className="grid grid-cols-7 gap-2"
            role="list"
            aria-label="7-day daily streak progress markers"
          >
            {summary.days.map((day) => (
              <div
                key={day.date}
                role="listitem"
                aria-label={`${day.weekdayLabel} ${day.date}: ${day.active ? 'Active quiz day' : 'No activity'}`}
                className={`rounded-xl border p-2.5 flex flex-col items-center justify-between gap-2 text-center transition-colors ${
                  day.inCurrentStreak
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : day.active
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : day.isToday
                        ? 'border-blue-500/40 border-dashed bg-blue-500/5'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                }`}
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {day.weekdayLabel}
                </span>

                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border ${
                    day.inCurrentStreak
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : day.active
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-600'
                  }`}
                >
                  {day.inCurrentStreak ? (
                    <Flame className="w-4 h-4" />
                  ) : day.active ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <span className="font-mono-tabular text-[11px]">{day.dayOfMonth}</span>
                  )}
                </span>

                <span className="font-mono-tabular text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  {day.isToday ? 'Today' : day.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Consecutive Streak Reward Tiers */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-sky-500" />
              Streak Milestone Rewards
            </span>
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
              {summary.nextMilestone
                ? `${summary.nextMilestone.remainingDays}d to ${summary.nextMilestone.label}`
                : 'All Streak Tiers Unlocked'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {summary.milestones.map((tier) => (
              <div
                key={tier.days}
                className={`rounded-xl border p-3 space-y-2 ${
                  tier.unlocked
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {tier.label}
                  </span>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      tier.unlocked
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tier.unlocked ? 'Unlocked' : `${tier.progressPct}%`}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      tier.unlocked ? 'bg-amber-500' : 'bg-blue-600'
                    }`}
                    style={{ width: `${tier.progressPct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
