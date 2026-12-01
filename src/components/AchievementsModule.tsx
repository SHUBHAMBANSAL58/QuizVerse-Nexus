import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { Award, CheckCircle2, Cloud, Compass, Flame, Lock, Sparkles, Trophy, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACHIEVEMENT_MILESTONES, evaluateAchievementProgress } from '../lib/achievementsCatalog';
import {
  auth,
  signInWithGoogleFirebase,
  subscribeUserAchievementsDoc,
  syncAchievementsToUserDoc,
  type FirestoreUserAchievementsDoc,
} from '../lib/firebase';
import { apiFetch, setAuthToken } from '../utils/api';
import type { AchievementRecord, User } from '../types/quiz';

interface AchievementsModuleProps {
  user: User;
  achievements: AchievementRecord[];
  completedCount: number;
  overallAccuracy: number;
  bestAttemptPct: number;
  streakDays: number;
  createdQuizCount: number;
  onUserLinked?: (user: User) => void;
}

type FilterTab = 'all' | 'unlocked' | 'in_progress';

function MilestoneIcon({ badgeKey, unlocked }: { badgeKey: string; unlocked: boolean }) {
  const cls = `w-4 h-4 ${unlocked ? 'text-amber-500' : 'text-slate-400 dark:text-slate-500'}`;
  switch (badgeKey) {
    case 'perfect_score':
      return <Trophy className={cls} />;
    case 'consistent_learner':
    case 'seven_day_streak':
      return <Flame className={cls} />;
    case 'high_mastery':
      return <Sparkles className={cls} />;
    case 'speed_master':
      return <Zap className={cls} />;
    case 'quiz_creator':
      return <Compass className={cls} />;
    default:
      return <Award className={cls} />;
  }
}

export function AchievementsModule({
  user,
  achievements,
  completedCount,
  overallAccuracy,
  bestAttemptPct,
  streakDays,
  createdQuizCount,
  onUserLinked,
}: AchievementsModuleProps) {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudDoc, setCloudDoc] = useState<FirestoreUserAchievementsDoc | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [syncError, setSyncError] = useState('');
  const lastAutoSyncSignatureRef = useRef('');

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setFbUser(nextUser);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!fbUser || !fbUser.emailVerified) {
      setCloudDoc(null);
      setCloudLoading(false);
      return;
    }

    setCloudLoading(true);
    setSyncError('');
    const unsubDoc = subscribeUserAchievementsDoc(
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

    return () => unsubDoc();
  }, [fbUser]);

  // Merge backend achievement records and Firestore /users/{uid} records
  const mergedUnlockedRecords = useMemo<AchievementRecord[]>(() => {
    const byKey = new Map<string, AchievementRecord>();

    for (const item of cloudDoc?.achievements ?? []) {
      byKey.set(item.badgeKey, {
        id: `fs-${item.badgeKey}`,
        badgeKey: item.badgeKey,
        title: item.title,
        description: item.description,
        awardedAt: item.awardedAt,
      });
    }

    for (const item of achievements) {
      byKey.set(item.badgeKey, item);
    }

    return Array.from(byKey.values());
  }, [achievements, cloudDoc]);

  const progressItems = useMemo(
    () =>
      evaluateAchievementProgress({
        unlockedRecords: mergedUnlockedRecords,
        completedCount,
        overallAccuracy,
        bestAttemptPct,
        streakDays,
        createdQuizCount,
      }),
    [mergedUnlockedRecords, completedCount, overallAccuracy, bestAttemptPct, streakDays, createdQuizCount],
  );

  const unlockedCount = useMemo(
    () => progressItems.filter((item) => item.unlocked).length,
    [progressItems],
  );

  const visibleItems = useMemo(() => {
    if (filter === 'unlocked') return progressItems.filter((i) => i.unlocked);
    if (filter === 'in_progress') return progressItems.filter((i) => !i.unlocked);
    return progressItems;
  }, [filter, progressItems]);

  const handleSyncToFirestore = useCallback(
    async (explicitTrigger = false) => {
      if (!fbUser || !fbUser.emailVerified) return;
      if (explicitTrigger) {
        setSyncError('');
        setSyncStatus('');
      }
      setSyncing(true);
      try {
        const ok = await syncAchievementsToUserDoc({
          displayName: user.name,
          achievements: mergedUnlockedRecords.map((a) => ({
            badgeKey: a.badgeKey,
            title: a.title,
            description: a.description,
            awardedAt: a.awardedAt,
          })),
          streak: {
            streakDays,
            bestStreakDays: Math.max(streakDays, cloudDoc?.bestStreakDays ?? 0),
            lastActiveDate: cloudDoc?.lastActiveDate ?? '',
            activeDates: cloudDoc?.activeDates ?? [],
          },
        });
        if (ok && explicitTrigger) {
          setSyncStatus(`Saved ${mergedUnlockedRecords.length} milestone record(s) to Firestore /users/${fbUser.uid}.`);
        }
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Unable to sync achievements to Firestore.');
      } finally {
        setSyncing(false);
      }
    },
    [cloudDoc?.activeDates, cloudDoc?.bestStreakDays, cloudDoc?.lastActiveDate, fbUser, mergedUnlockedRecords, streakDays, user.name],
  );

  // Automatically sync unlocked achievements into Firestore /users/{uid} when connected
  useEffect(() => {
    if (!fbUser || !fbUser.emailVerified || cloudLoading) return;
    const localKeys = mergedUnlockedRecords.map((a) => a.badgeKey).sort().join(',');
    const remoteKeys = (cloudDoc?.badgeKeys ?? []).slice().sort().join(',');
    const signature = `${fbUser.uid}:${localKeys}`;

    if (localKeys && localKeys !== remoteKeys && lastAutoSyncSignatureRef.current !== signature) {
      lastAutoSyncSignatureRef.current = signature;
      void handleSyncToFirestore(false);
    }
  }, [fbUser, cloudLoading, cloudDoc, mergedUnlockedRecords, handleSyncToFirestore]);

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
      await syncAchievementsToUserDoc({
        displayName: res.user.name,
        achievements: mergedUnlockedRecords.map((a) => ({
          badgeKey: a.badgeKey,
          title: a.title,
          description: a.description,
          awardedAt: a.awardedAt,
        })),
        streak: {
          streakDays,
          bestStreakDays: streakDays,
        },
      });
      setSyncStatus(`Synced ${mergedUnlockedRecords.length} achievement record(s) to Firestore /users/${googleUser.uid}.`);
      onUserLinked?.(res.user);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to connect Google account for Firestore sync.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section
      aria-label="Achievements"
      className="scroll-mt-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-500" />
              Achievements & Milestones
            </h2>
            <span className="font-mono-tabular text-xs font-semibold text-blue-600 dark:text-sky-400">
              {unlockedCount} / {ACHIEVEMENT_MILESTONES.length} Unlocked
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Milestone badges earned across accuracy, streak consistency, speed, and Studio creation, persisted to your Firestore user document.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {fbUser && fbUser.emailVerified ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Cloud className="w-3.5 h-3.5" />
                Firestore users/{fbUser.uid.slice(0, 8)}... ({cloudDoc ? cloudDoc.earnedBadgeCount : unlockedCount} saved)
              </span>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncToFirestore(true)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                {syncing ? 'Syncing...' : 'Sync Badges to Firestore'}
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
              {syncing ? 'Connecting...' : 'Sync to Firestore User Doc'}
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

      {/* Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5">
          {(
            [
              { id: 'all', label: `All (${progressItems.length})` },
              { id: 'unlocked', label: `Unlocked (${unlockedCount})` },
              { id: 'in_progress', label: `In Progress (${progressItems.length - unlockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
          Overall Milestone Completion: {Math.round((unlockedCount / ACHIEVEMENT_MILESTONES.length) * 100)}%
        </span>
      </div>

      {visibleItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
          {filter === 'unlocked'
            ? 'Complete assessments or create quizzes in Studio to unlock your first achievement badge.'
            : 'All available milestone badges have been unlocked!'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleItems.map((item) => (
            <article
              key={item.badgeKey}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                item.unlocked
                  ? 'border-amber-500/40 bg-amber-50/40 dark:bg-amber-950/15'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                        item.unlocked
                          ? 'border-amber-500/40 bg-amber-500/10'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <MilestoneIcon badgeKey={item.badgeKey} unlocked={item.unlocked} />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>
                      <p className="text-[11px] capitalize text-slate-500 dark:text-slate-400">
                        {item.category} · {item.criteriaLabel}
                      </p>
                    </div>
                  </div>
                  {item.unlocked ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Earned
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0">
                      <Lock className="w-3 h-3" />
                      Locked
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.description}
                </p>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                  <span className="text-slate-500 dark:text-slate-400">
                    {item.unlocked && item.awardedAt
                      ? `Unlocked ${new Date(item.awardedAt).toLocaleDateString()}`
                      : `Progress (${item.currentValue}/${item.targetValue})`}
                  </span>
                  <span
                    className={
                      item.unlocked
                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }
                  >
                    {item.progressPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      item.unlocked ? 'bg-amber-500' : 'bg-blue-600'
                    }`}
                    style={{ width: `${item.progressPct}%` }}
                  />
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
