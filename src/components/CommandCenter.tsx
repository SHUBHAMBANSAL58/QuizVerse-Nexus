import {
  Activity,
  ArrowRight,
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  Compass,
  Contrast,
  Flame,
  FlaskConical,
  Globe2,
  Lock,
  MessageSquareHeart,
  Microscope,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Swords,
  Target,
  Terminal,
  TrendingUp,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppRoute } from './TopNav';
import { onAuthStateChanged } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  auth,
  logDailyCheckInToFirestore,
  subscribeGlobalLeaderboard,
  subscribePublicActivityStream,
  subscribeUserAchievementsDoc,
  subscribeUserPerformanceSummary,
  syncWeeklyChallengeProgressToFirestore,
  voteCommunityPollInFirestore,
  type FirestorePerformanceSummary,
  type GlobalLeaderboardEntry,
  type PublicActivityItem,
} from '../lib/firebase';
import {
  computeTrendingCategories,
  mergePublicActivityStreams,
  type PublicActivityStreamEntry,
} from '../lib/communityActivity';
import {
  evaluateDailyChallengeStatus,
  selectDailyChallengeQuizzes,
  type DailyChallengeSummary,
} from '../lib/dailyChallenges';
import { recommendLearningFeedQuizzes } from '../lib/learningPath';
import {
  computeAccuracyTrendDelta,
  type AchievementToastInput,
  type ProgressToastItem,
} from '../lib/milestones';
import { buildThirtyDayMissionCalendar } from '../lib/missionsAndChallenges';
import { apiFetch } from '../utils/api';
import { getSoundEnabled, playChime, setSoundEnabled } from '../utils/soundEffects';
import { AchievementsShowcaseModal } from './AchievementsShowcaseModal';
import { GlobalLeaderboard } from './GlobalLeaderboard';
import { KnowledgeGlobe3D } from './KnowledgeGlobe3D';
import { PWAInstallButton } from './PWAInstallButton';
import type {
  AchievementRecord,
  AttemptSummary,
  CommunityPoll,
  DailyCheckInRecord,
  DuelRecord,
  QuizRecord,
  User,
  WeeklyChallengeRecord,
} from '../types/quiz';

interface CommandCenterProps {
  user: User | null;
  overview: {
    publishedQuizzes: number;
    totalAttempts: number;
    totalQuestions: number;
    avgMasteryPct: number;
  };
  featuredQuizzes: QuizRecord[];
  darkMode: boolean;
  onToggleDark: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  density?: 'comfortable' | 'compact';
  onToggleDensity?: () => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
  onStartQuiz: (quizId: string) => void;
  onViewAttemptResult: (attemptId: string) => void;
  onNavigateRoute?: (route: AppRoute) => void;
  onNavigateIntelligence: () => void;
  onNavigateExplore: (category?: string) => void;
  onNavigateStudio: () => void;
  onJoinArenaRoom: (code: string) => void;
  onRequireAuth?: () => void;
  milestoneToasts?: ProgressToastItem[];
  onDismissMilestoneToast?: (id: string) => void;
  onDetectProgress?: (payload: {
    achievements: AchievementToastInput[];
    overallAccuracy: number;
    completedCount: number;
    level: number;
    streakDays: number;
    xp: number;
  }) => void;
}

interface RecentActivityItem {
  id: string;
  kind: 'quiz' | 'achievement';
  title: string;
  subtitle: string;
  scorePct?: number;
  timestamp: string;
}

interface CommunityDashboardPayload {
  weeklyChallenges: WeeklyChallengeRecord[];
  dailyCheckIns: DailyCheckInRecord[];
  todayCheckIn: DailyCheckInRecord | null;
  polls: CommunityPoll[];
  recentActivity: RecentActivityItem[];
}

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  kind: string;
  read: boolean;
  createdAt: string;
}

const TOUR_STEPS = [
  {
    title: 'Welcome to QuizVerse Nexus',
    speech: 'Welcome to QuizVerse Nexus. Your Command Center tracks live assessments, community challenges, daily check-ins, and AI-recommended topics.',
    body: 'Monitor telemetry, jump to categories from the collapsible sidebar, and track your 30-day mission streak.',
  },
  {
    title: 'Explore Marketplace & Peer Difficulty',
    speech: 'Use the Explore Marketplace to filter quizzes by category and difficulty, inspect peer reviews, and launch Standard or Expert sessions.',
    body: 'Compare official difficulty tags with community-submitted difficulty ratings before attempting.',
  },
  {
    title: 'Quiz Creation Studio & AI Drafts',
    speech: 'In the Quiz Creation Studio, you can toggle Shuffle Questions and Extended Time for accessibility, save Cloud Drafts, or generate drafts with Gemini AI.',
    body: 'Save drafts to Firestore Cloud Drafts anytime and gather educator peer feedback.',
  },
  {
    title: 'Live Arena, Study Rooms & 1v1 Duels',
    speech: 'Join real-time multiplayer rooms, sketch diagrams on the Collaborative Whiteboard with WebRTC voice chat, or challenge peers to a 1v1 Quiz Duel.',
    body: 'Direct Duel invites appear right here as actionable challenge banners.',
  },
  {
    title: 'Intelligence Hub & Offline Study Lab',
    speech: 'Open the Intelligence Hub for your personalized Learning Path, D3 mastery charts, Quiz History, and offline-ready Study Notes.',
    body: 'Shortcuts: press Command or Control plus K anywhere to search, or Command plus Enter to submit.',
  },
];

export function CommandCenter({
  user,
  overview,
  featuredQuizzes,
  darkMode,
  onToggleDark,
  reducedMotion,
  onToggleReducedMotion,
  density = 'comfortable',
  onToggleDensity,
  highContrast = false,
  onToggleHighContrast,
  onStartQuiz,
  onViewAttemptResult,
  onNavigateRoute,
  onNavigateIntelligence,
  onNavigateExplore,
  onNavigateStudio,
  onJoinArenaRoom,
  onRequireAuth,
  milestoneToasts = [],
  onDismissMilestoneToast,
  onDetectProgress,
}: CommandCenterProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [roomCode, setRoomCode] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [personalSnapshot, setPersonalSnapshot] = useState<{
    weakTopic: { topic: string; accuracyPct: number } | null;
    weakTopics: Array<{ topic: string; masteryPct: number }>;
    categoryMastery: Array<{ category: string; masteryPct: number; attempts: number }>;
    topCategory: { category: string; masteryPct: number } | null;
    latestAttempt: AttemptSummary | null;
    latestAchievement: AchievementRecord | null;
    achievements: AchievementRecord[];
    completedQuizIds: string[];
    activeDates: string[];
    overallAccuracy: number;
    completedCount: number;
    trendDeltaPct: number;
    assignedCount: number;
    nextAssignedQuiz: { quizId: string; quizTitle: string } | null;
  } | null>(null);
  const [fbUid, setFbUid] = useState<string | null>(() =>
    auth.currentUser && auth.currentUser.emailVerified ? auth.currentUser.uid : null,
  );
  const [firestorePerf, setFirestorePerf] = useState<FirestorePerformanceSummary | null>(null);
  const [firestoreAchievements, setFirestoreAchievements] = useState<AchievementRecord[]>([]);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!prefsOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (prefsRef.current && !prefsRef.current.contains(e.target as Node)) {
        setPrefsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPrefsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [prefsOpen]);

  const [communityData, setCommunityData] = useState<CommunityDashboardPayload | null>(null);
  const [duels, setDuels] = useState<DuelRecord[]>([]);
  const [dismissedDuelIds, setDismissedDuelIds] = useState<string[]>([]);
  const [reflectionInput, setReflectionInput] = useState('');
  const [checkInSaving, setCheckInSaving] = useState(false);
  const [checkInMsg, setCheckInMsg] = useState('');
  const [pollError, setPollError] = useState('');

  // Sound effects manager toggle
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => getSoundEnabled());

  // Real-time leaderboard, global activity stream & daily challenges
  const [liveLeaderboard, setLiveLeaderboard] = useState<GlobalLeaderboardEntry[]>([]);
  const [firestorePublicActivity, setFirestorePublicActivity] = useState<PublicActivityItem[]>([]);
  const [serverPublicActivity, setServerPublicActivity] = useState<PublicActivityStreamEntry[]>([]);
  const [categoryPulse, setCategoryPulse] = useState<
    Array<{ category: string; completions: number; activeLearners: number }>
  >([]);
  const [dailyChallengeData, setDailyChallengeData] = useState<DailyChallengeSummary | null>(null);

  // Onboarding Voice Tour state
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  // Notifications API permission state
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const pushedAlertIdsRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const onDetectProgressRef = useRef(onDetectProgress);
  onDetectProgressRef.current = onDetectProgress;

  const categories = useMemo(() => {
    const unique = Array.from(new Set(featuredQuizzes.map((q) => q.category).filter(Boolean))).sort();
    return ['All', ...unique];
  }, [featuredQuizzes]);

  useEffect(() => {
    const unsubLb = subscribeGlobalLeaderboard(
      (entries) => setLiveLeaderboard(entries),
      () => {},
      20,
    );
    const unsubAct = subscribePublicActivityStream(
      (items) => setFirestorePublicActivity(items),
      () => {},
      12,
    );
    return () => {
      unsubLb();
      unsubAct();
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ dailyChallenges: DailyChallengeSummary }>('/api/community/daily-challenges'),
      apiFetch<{
        publicActivity: PublicActivityStreamEntry[];
        categoryPulse: Array<{ category: string; completions: number; activeLearners: number }>;
      }>('/api/community/public-pulse'),
    ])
      .then(([dailyRes, pulseRes]) => {
        if (!active) return;
        setDailyChallengeData(dailyRes.dailyChallenges);
        setServerPublicActivity(pulseRes.publicActivity || []);
        setCategoryPulse(pulseRes.categoryPulse || []);
      })
      .catch(() => {
        // graceful fallback to local deterministic computation
      });
    return () => {
      active = false;
    };
  }, [user, featuredQuizzes.length]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFbUid(fbUser && fbUser.emailVerified ? fbUser.uid : null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!fbUid || !user) {
      setFirestorePerf(null);
      setFirestoreAchievements([]);
      return;
    }
    const unsubPerf = subscribeUserPerformanceSummary(
      fbUid,
      (summary) => {
        setFirestorePerf(summary);
        if (summary && onDetectProgressRef.current) {
          onDetectProgressRef.current({
            achievements: [],
            overallAccuracy: summary.overallAccuracy,
            completedCount: summary.completedCount,
            level: Math.max(1, Math.floor(user.xp / 200) + 1),
            streakDays: user.streakDays ?? 0,
            xp: user.xp,
          });
        }
      },
      () => {
        // Non-blocking: falls back to local personalSnapshot when unlinked/offline
      },
    );
    const unsubAch = subscribeUserAchievementsDoc(
      fbUid,
      (docData) => {
        setFirestoreAchievements(
          docData
            ? docData.achievements.map((a) => ({
                id: `fs-${a.badgeKey}`,
                badgeKey: a.badgeKey,
                title: a.title,
                description: a.description,
                awardedAt: a.awardedAt,
              }))
            : [],
        );
        if (docData && onDetectProgressRef.current) {
          onDetectProgressRef.current({
            achievements: docData.achievements,
            overallAccuracy: personalSnapshot?.overallAccuracy ?? 0,
            completedCount: personalSnapshot?.completedCount ?? 0,
            level: Math.max(1, Math.floor(user.xp / 200) + 1),
            streakDays: docData.streakDays,
            xp: user.xp,
          });
        }
      },
      () => {},
    );
    return () => {
      unsubPerf();
      unsubAch();
    };
  }, [fbUid, user, personalSnapshot?.overallAccuracy, personalSnapshot?.completedCount]);

  useEffect(() => {
    if (!onDismissMilestoneToast) return;
    const activeIds = new Set(milestoneToasts.map((t) => t.id));
    for (const [id, timerId] of toastTimersRef.current.entries()) {
      if (!activeIds.has(id)) {
        window.clearTimeout(timerId);
        toastTimersRef.current.delete(id);
      }
    }
    for (const toast of milestoneToasts) {
      if (!toastTimersRef.current.has(toast.id)) {
        const timerId = window.setTimeout(() => {
          toastTimersRef.current.delete(toast.id);
          onDismissMilestoneToast(toast.id);
        }, 9000);
        toastTimersRef.current.set(toast.id, timerId);
      }
    }
  }, [milestoneToasts, onDismissMilestoneToast]);

  useEffect(() => {
    return () => {
      for (const timerId of toastTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setPersonalSnapshot(null);
      setCommunityData(null);
      setDuels([]);
      return;
    }
    let active = true;
    Promise.all([
      apiFetch<{
        intelligence: {
          overallAccuracy?: number;
          completedCount?: number;
          weakTopics: Array<{ topic: string; accuracyPct?: number; masteryPct?: number }>;
          categoryMastery?: Array<{ category: string; masteryPct: number; attempts: number }>;
          accuracyTrend?: Array<{ percentage: number }>;
        };
        levelInfo?: { level?: number; totalXp?: number };
        streakDays?: number;
        attempts?: AttemptSummary[];
        achievements?: AchievementRecord[];
        activeDates?: string[];
      }>('/api/analytics/me'),
      apiFetch<{ attempts: AttemptSummary[] }>('/api/attempts/history/me'),
      apiFetch<{ assignments: Array<{ quizId: string; quizTitle: string }> }>('/api/student/assignments'),
      apiFetch<CommunityDashboardPayload>('/api/community/dashboard'),
      apiFetch<{ duels: DuelRecord[] }>('/api/duels/me'),
      apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
    ])
      .then(([analyticsRes, historyRes, assignRes, commRes, duelRes, notifRes]) => {
        if (!active) return;
        const rawWeak = analyticsRes.intelligence?.weakTopics || [];
        const firstWeak = rawWeak[0] || null;
        const catMastery = analyticsRes.intelligence?.categoryMastery || [];
        const sortedCats = [...catMastery].filter((c) => c.attempts > 0).sort((a, b) => b.masteryPct - a.masteryPct);
        const attemptsList = historyRes.attempts || [];
        const asgs = assignRes.assignments || [];
        const achs = analyticsRes.achievements || [];
        const overallAccuracy = Number(analyticsRes.intelligence?.overallAccuracy || 0);
        const completedCount = Number(analyticsRes.intelligence?.completedCount ?? attemptsList.length);
        const trendDeltaPct = computeAccuracyTrendDelta(analyticsRes.intelligence?.accuracyTrend || []);

        setPersonalSnapshot({
          weakTopic: firstWeak
            ? {
                topic: firstWeak.topic,
                accuracyPct: Number(firstWeak.masteryPct ?? firstWeak.accuracyPct ?? 0),
              }
            : null,
          weakTopics: rawWeak.map((w) => ({
            topic: w.topic,
            masteryPct: Number(w.masteryPct ?? w.accuracyPct ?? 0),
          })),
          categoryMastery: catMastery,
          topCategory: sortedCats[0]
            ? { category: sortedCats[0].category, masteryPct: sortedCats[0].masteryPct }
            : null,
          latestAttempt: attemptsList[0] || null,
          latestAchievement: achs[0] || null,
          achievements: achs,
          completedQuizIds: attemptsList.map((a) => a.quizId),
          activeDates: analyticsRes.activeDates || [],
          overallAccuracy,
          completedCount,
          trendDeltaPct,
          assignedCount: asgs.length,
          nextAssignedQuiz: asgs[0] || null,
        });

        onDetectProgressRef.current?.({
          achievements: achs,
          overallAccuracy,
          completedCount,
          level: analyticsRes.levelInfo?.level ?? Math.max(1, Math.floor(user.xp / 200) + 1),
          streakDays: analyticsRes.streakDays ?? user.streakDays ?? 0,
          xp: analyticsRes.levelInfo?.totalXp ?? user.xp,
        });

        setCommunityData(commRes);
        if (commRes.todayCheckIn) {
          setReflectionInput(commRes.todayCheckIn.reflection);
        }
        setDuels(duelRes.duels || []);

        // Sync Weekly Challenges to Firestore (non-blocking)
        commRes.weeklyChallenges.forEach((wc) => {
          void syncWeeklyChallengeProgressToFirestore(wc);
        });

        // Browser Push Notifications for Study Room invites & nearing Weekly Challenge deadlines
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          (notifRes.notifications || [])
            .filter((n) => !n.read && (n.kind === 'study_room_invite' || n.kind === 'duel_invite'))
            .forEach((n) => {
              if (!pushedAlertIdsRef.current.has(n.id)) {
                pushedAlertIdsRef.current.add(n.id);
                new Notification(n.title, { body: n.body });
              }
            });

          commRes.weeklyChallenges
            .filter((wc) => !wc.completed)
            .forEach((wc) => {
              const hoursLeft = (new Date(wc.deadlineIso).getTime() - Date.now()) / 3600000;
              const alertId = `wc-deadline-${wc.id}`;
              if (hoursLeft > 0 && hoursLeft <= 48 && !pushedAlertIdsRef.current.has(alertId)) {
                pushedAlertIdsRef.current.add(alertId);
                new Notification(`Weekly Challenge Closing Soon: ${wc.title}`, {
                  body: `${wc.progress}/${wc.target} complete — ${Math.ceil(hoursLeft)}h remaining (+${wc.xpReward} XP).`,
                });
              }
            });
        }
      })
      .catch(() => {
        // ignore transient error
      });

    // First-login Voice-Guided Onboarding Tour trigger
    if (typeof window !== 'undefined') {
      const doneKey = `qvn_onboarding_done_${user.id}`;
      if (!window.localStorage.getItem(doneKey)) {
        setTourStep(0);
        setTourOpen(true);
      }
    }

    return () => {
      active = false;
    };
  }, [user]);

  const speakTourStep = useCallback((stepIdx: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const item = TOUR_STEPS[stepIdx];
      if (!item) return;
      const utter = new SpeechSynthesisUtterance(item.speech);
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech synthesis restrictions
    }
  }, []);

  useEffect(() => {
    if (tourOpen) {
      speakTourStep(tourStep);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [tourOpen, tourStep, speakTourStep]);

  const closeTour = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (user && typeof window !== 'undefined') {
      window.localStorage.setItem(`qvn_onboarding_done_${user.id}`, '1');
    }
    setTourOpen(false);
  };

  const effectivePerformance = useMemo(() => {
    const completedQuizIds = Array.from(
      new Set([
        ...(firestorePerf?.completedQuizIds ?? []),
        ...(personalSnapshot?.completedQuizIds ?? []),
      ]),
    );
    const weakTopics =
      firestorePerf && firestorePerf.weakTopics.length > 0
        ? firestorePerf.weakTopics
        : personalSnapshot?.weakTopics ?? [];
    const categoryMastery =
      firestorePerf && firestorePerf.categoryMastery.length > 0
        ? firestorePerf.categoryMastery
        : personalSnapshot?.categoryMastery ?? [];
    const trendDeltaPct = firestorePerf
      ? firestorePerf.trendDeltaPct
      : personalSnapshot?.trendDeltaPct ?? 0;
    const overallAccuracy = firestorePerf
      ? firestorePerf.overallAccuracy
      : personalSnapshot?.overallAccuracy ?? 0;
    return {
      weakTopics,
      categoryMastery,
      completedQuizIds,
      trendDeltaPct,
      overallAccuracy,
      fromFirestore: Boolean(firestorePerf),
    };
  }, [firestorePerf, personalSnapshot]);

  const aiFeedRecommendations = useMemo(() => {
    if (featuredQuizzes.length === 0) return [];
    return recommendLearningFeedQuizzes({
      quizzes: featuredQuizzes,
      weakTopics: effectivePerformance.weakTopics,
      categoryMastery: effectivePerformance.categoryMastery,
      completedQuizIds: effectivePerformance.completedQuizIds,
      trendDeltaPct: effectivePerformance.trendDeltaPct,
      limit: 3,
    });
  }, [featuredQuizzes, effectivePerformance]);

  const mergedEarnedAchievements = useMemo<AchievementRecord[]>(() => {
    const byKey = new Map<string, AchievementRecord>();
    for (const item of firestoreAchievements) {
      byKey.set(item.badgeKey, item);
    }
    for (const item of personalSnapshot?.achievements ?? []) {
      byKey.set(item.badgeKey, item);
    }
    return Array.from(byKey.values());
  }, [firestoreAchievements, personalSnapshot?.achievements]);

  const missionCalendar = useMemo(
    () => buildThirtyDayMissionCalendar({ activeDates: personalSnapshot?.activeDates ?? [] }),
    [personalSnapshot?.activeDates],
  );

  const mergedPublicActivity = useMemo(() => {
    const fsEntries: PublicActivityStreamEntry[] = firestorePublicActivity.map((item) => ({
      id: item.id,
      actorAlias: item.actorAlias,
      category: item.category,
      quizTitle: item.quizTitle,
      scorePct: item.scorePct,
      passed: item.passed,
      timestamp: item.createdAtIso,
      source: 'firestore',
    }));
    return mergePublicActivityStreams(fsEntries, serverPublicActivity, 8);
  }, [firestorePublicActivity, serverPublicActivity]);

  const trendingTopics = useMemo(() => {
    const pulseInputs = categoryPulse.map((cp) => ({
      category: cp.category,
      attemptCount: cp.completions + cp.activeLearners * 2,
    }));
    return computeTrendingCategories({
      leaderboardEntries: liveLeaderboard,
      activityItems: mergedPublicActivity.map((a) => ({
        category: a.category,
        actorId: a.actorAlias,
        weight: 1,
      })),
      quizzes: [...featuredQuizzes, ...pulseInputs],
      limit: 3,
    });
  }, [liveLeaderboard, mergedPublicActivity, featuredQuizzes, categoryPulse]);

  const effectiveDailyChallenges = useMemo<DailyChallengeSummary>(() => {
    if (dailyChallengeData) return dailyChallengeData;
    const todayIso = new Date().toISOString().slice(0, 10);
    const picked = selectDailyChallengeQuizzes(featuredQuizzes, todayIso);
    return evaluateDailyChallengeStatus({
      dailyQuizzes: picked,
      completedQuizIdsToday: [],
      dateIso: todayIso,
      bonusAwardedXp: 0,
    });
  }, [dailyChallengeData, featuredQuizzes]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSoundEnabledState(next);
    if (next) {
      playChime('milestone', { force: true });
    }
  };

  const pendingDuelInvite = useMemo(
    () =>
      duels.find(
        (d) =>
          d.status === 'pending' &&
          user &&
          d.opponentId === user.id &&
          !dismissedDuelIds.includes(d.id),
      ) ?? null,
    [duels, user, dismissedDuelIds],
  );

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (roomCode.trim()) {
      onJoinArenaRoom(roomCode.trim().toUpperCase());
    }
  };

  const handleDailyCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth?.();
    setCheckInSaving(true);
    setCheckInMsg('');
    try {
      const res = await apiFetch<{ checkIn: DailyCheckInRecord }>('/api/community/checkin', {
        method: 'POST',
        body: JSON.stringify({ reflection: reflectionInput }),
      });
      void logDailyCheckInToFirestore({
        displayName: user.name,
        dateIso: res.checkIn.dateIso,
        reflection: res.checkIn.reflection,
      });
      setCommunityData((prev) =>
        prev
          ? {
              ...prev,
              todayCheckIn: res.checkIn,
              dailyCheckIns: [
                res.checkIn,
                ...prev.dailyCheckIns.filter((c) => c.dateIso !== res.checkIn.dateIso),
              ].slice(0, 14),
            }
          : prev,
      );
      setCheckInMsg('Reflection logged to your learning record and Firestore profile.');
    } catch (err) {
      setCheckInMsg(err instanceof Error ? err.message : 'Unable to save reflection.');
    } finally {
      setCheckInSaving(false);
    }
  };

  const handleVotePoll = async (pollId: string, optionId: string) => {
    if (!user) return onRequireAuth?.();
    setPollError('');
    try {
      const res = await apiFetch<{ poll: CommunityPoll }>(`/api/community/polls/${pollId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
      void voteCommunityPollInFirestore(pollId, optionId);
      setCommunityData((prev) =>
        prev
          ? {
              ...prev,
              polls: prev.polls.map((p) => (p.id === pollId ? res.poll : p)),
            }
          : prev,
      );
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to cast poll vote.');
    }
  };

  const handleEnableNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        new Notification('QuizVerse Nexus Alerts Enabled', {
          body: 'You will receive alerts for Study Room invites, Quiz Duels, and Weekly Challenge deadlines.',
        });
      }
    } catch {
      // ignore browser restrictions
    }
  };

  const handleAcceptDuelToast = async (duel: DuelRecord) => {
    try {
      await apiFetch(`/api/duels/${duel.id}/accept`, { method: 'POST' });
      onJoinArenaRoom(duel.roomCode);
    } catch {
      onJoinArenaRoom(duel.roomCode);
    }
  };

  const handleDeclineDuelToast = async (duelId: string) => {
    setDismissedDuelIds((prev) => [...prev, duelId]);
    try {
      await apiFetch(`/api/duels/${duelId}/decline`, { method: 'POST' });
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Framer Motion Toast Stack (Direct Challenge + IntelligenceHub Milestone & Achievement Toasts) */}
      <div
        aria-live="polite"
        aria-label="Workspace milestone and challenge notifications"
        className="fixed bottom-4 right-4 z-40 flex flex-col gap-3 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        <AnimatePresence mode="popLayout">
          {pendingDuelInvite && (
            <motion.div
              layout
              key={`duel-${pendingDuelInvite.id}`}
              initial={{ opacity: 0, x: 24, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 32, scale: 0.94 }}
              transition={{ duration: reducedMotion ? 0 : 0.24, ease: 'easeOut' }}
              role="status"
              className="pointer-events-auto rounded-xl border border-amber-500/50 bg-white dark:bg-[#0B1120] p-4 shadow-xl space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Swords className="w-4 h-4 shrink-0" />
                  <span>Direct Challenge · Quiz Duel</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss challenge"
                  onClick={() => void handleDeclineDuelToast(pendingDuelInvite.id)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200">
                <strong>{pendingDuelInvite.challengerName}</strong> challenged you to{' '}
                <strong>{pendingDuelInvite.quizTitle}</strong>!
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAcceptDuelToast(pendingDuelInvite)}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeclineDuelToast(pendingDuelInvite.id)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                >
                  Decline
                </button>
              </div>
            </motion.div>
          )}

          {milestoneToasts.slice(0, 3).map((toast) => {
            const isAchievement = toast.kind === 'achievement';
            return (
              <motion.div
                layout
                key={toast.id}
                initial={{ opacity: 0, x: 24, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 32, scale: 0.94 }}
                transition={{ duration: reducedMotion ? 0 : 0.24, ease: 'easeOut' }}
                role="status"
                data-testid="progress-milestone-toast"
                className={`pointer-events-auto rounded-xl border bg-white dark:bg-[#0B1120] p-4 shadow-xl space-y-2 ${
                  isAchievement
                    ? 'border-emerald-500/50'
                    : 'border-sky-500/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      isAchievement
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-sky-400'
                    }`}
                  >
                    {isAchievement ? (
                      <Award className="w-4 h-4 shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 shrink-0" />
                    )}
                    {isAchievement ? 'Achievement Unlocked' : 'Intelligence Milestone'}
                    <span className="font-mono-tabular text-[10px] opacity-80">
                      · {toast.badgeLabel}
                    </span>
                  </span>
                  {onDismissMilestoneToast && (
                    <button
                      type="button"
                      aria-label={`Dismiss ${toast.title}`}
                      onClick={() => onDismissMilestoneToast(toast.id)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {toast.title}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {toast.description}
                </p>
                <div className="pt-0.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onDismissMilestoneToast?.(toast.id);
                      onNavigateIntelligence();
                    }}
                    className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                  >
                    View in Intelligence Hub →
                  </button>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Voice-Guided Onboarding Tour Banner */}
      {tourOpen && (
        <section
          aria-label="Voice-Guided Onboarding Tour"
          className="mb-6 rounded-xl border border-blue-500/40 bg-blue-50/80 dark:bg-blue-950/30 p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-sky-300">
              <Volume2 className="w-4 h-4" />
              <span>
                Voice-Guided Onboarding Tour · Step {tourStep + 1} of {TOUR_STEPS.length}
              </span>
            </div>
            <button
              type="button"
              onClick={closeTour}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Skip Tour
            </button>
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            {TOUR_STEPS[tourStep].title}
          </h2>
          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {TOUR_STEPS[tourStep].body}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => speakTourStep(tourStep)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Replay Voice
            </button>
            {tourStep < TOUR_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setTourStep((s) => s + 1)}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Next Step
              </button>
            ) : (
              <button
                type="button"
                onClick={closeTour}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Finish Tour
              </button>
            )}
          </div>
        </section>
      )}

      {/* Workspace Preferences Strip (below Top Bar) */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 pb-4 text-xs">
        <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? 'Collapse category sidebar' : 'Expand category sidebar'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          >
            {sidebarOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
            Categories
          </button>
          {user ? (
            <span>
              Signed in as <strong className="text-slate-900 dark:text-slate-100">{user.name}</strong> ·{' '}
              <span className="capitalize">{user.role}</span> ·{' '}
              <span className="font-mono-tabular">{user.xp} XP</span>
            </span>
          ) : (
            <span>Public Knowledge Observatory · Sign in to save attempts, earn certificates, or host live rooms</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowcaseOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
          >
            <Trophy className="w-3.5 h-3.5 text-amber-500" />
            {user && mergedEarnedAchievements.length > 0
              ? `Achievements (${mergedEarnedAchievements.length})`
              : 'Achievements'}
          </button>

          <div ref={prefsRef} className="relative">
            <button
              type="button"
              aria-expanded={prefsOpen}
              aria-haspopup="menu"
              onClick={() => setPrefsOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                prefsOpen
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Preferences
            </button>

            {prefsOpen && (
              <div
                role="menu"
                aria-label="Workspace Preferences"
                className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] shadow-xl p-2 space-y-1 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPrefsOpen(false);
                    setTourStep(0);
                    setTourOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <span className="inline-flex items-center gap-2">
                    <Volume2 className="w-3.5 h-3.5 text-blue-500" />
                    Interactive Voice Tour
                  </span>
                </button>

                {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPrefsOpen(false);
                      void handleEnableNotifications();
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Bell className="w-3.5 h-3.5 text-amber-500" />
                      Enable Push Alerts
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={handleToggleSound}
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <span className="inline-flex items-center gap-2">
                    {soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    Sound Effects
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    {soundEnabled ? 'On' : 'Muted'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={onToggleReducedMotion}
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <span className="inline-flex items-center gap-2">
                    <Compass className="w-3.5 h-3.5 text-blue-500" />
                    3D Motion
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    {reducedMotion ? 'Low' : 'Full'}
                  </span>
                </button>

                {onToggleDensity && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={onToggleDensity}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                      Layout Density
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-500 capitalize">
                      {density}
                    </span>
                  </button>
                )}

                {onToggleHighContrast && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={onToggleHighContrast}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Contrast className="w-3.5 h-3.5 text-slate-500" />
                      Contrast Mode
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-500">
                      {highContrast ? 'High' : 'Standard'}
                    </span>
                  </button>
                )}

                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 px-1 py-1">
                  <PWAInstallButton />
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      {/* Product Universe Switcher (Specialized SUPERNOVA Workspaces) */}
      {onNavigateRoute && (
        <section
          aria-label="Product Universe Switcher"
          className="mb-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3"
        >
          {[
            {
              route: 'prime' as AppRoute,
              title: 'NEXUS PRIME ∞',
              subtitle: 'Voice · Vision · Planner · Council',
              icon: Sparkles,
            },
            {
              route: 'omniverse' as AppRoute,
              title: 'OMNIVERSE ∞',
              subtitle: '3D Worlds · Robotics · Compute · Genesis',
              icon: Globe2,
            },
            {
              route: 'labs' as AppRoute,
              title: 'Labs & Flashcards',
              subtitle: 'Physics · Flashcards · Code Sandbox',
              icon: FlaskConical,
            },
            {
              route: 'peer_study' as AppRoute,
              title: 'Peer Study Hub',
              subtitle: 'Private Temp Rooms · Live Materials',
              icon: Users,
            },
            {
              route: 'research' as AppRoute,
              title: 'Psychometric Research Lab',
              subtitle: 'CTT (KR-20) · 2PL IRT (N ≥ 15)',
              icon: Microscope,
            },
            {
              route: 'developer' as AppRoute,
              title: 'Developer & Standards',
              subtitle: 'API Keys · Webhooks · xAPI · QTI',
              icon: Terminal,
            },
            {
              route: 'privacy' as AppRoute,
              title: 'Privacy & Preferences',
              subtitle: 'Retention · Purge · Alerts · Contrast',
              icon: Lock,
            },
          ].map((hub) => {
            const Icon = hub.icon;
            return (
              <button
                key={hub.route}
                type="button"
                onClick={() => onNavigateRoute(hub.route)}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] px-4 py-3 text-left hover:border-blue-500/60 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                    <span className="truncate">{hub.title}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 truncate">{hub.subtitle}</p>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </section>
      )}

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Collapsible Category Navigation & Trending Topics Sidebar */}
        {sidebarOpen && (
          <aside
            aria-label="Quiz categories navigation"
            className="w-full lg:w-64 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-5 lg:sticky lg:top-20"
          >
            {trendingTopics.length > 0 && (
              <section aria-label="Trending Topics" className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-amber-500" />
                    Trending Topics
                  </h2>
                  <span className="text-[11px] font-mono-tabular text-slate-400">Top 3</span>
                </div>
                <div className="space-y-1.5">
                  {trendingTopics.map((topic, idx) => (
                    <button
                      key={topic.category}
                      type="button"
                      data-testid={`trending-topic-${idx + 1}`}
                      onClick={() => onNavigateExplore(topic.category)}
                      className="w-full rounded-lg border border-slate-200/80 dark:border-slate-800/80 px-2.5 py-2 text-left hover:border-blue-500/60 hover:bg-slate-50 dark:hover:bg-slate-900/60 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          0{idx + 1}. {topic.category}
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                      </div>
                      <p className="mt-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        {topic.activeLearners > 0
                          ? `${topic.activeLearners} active · ${topic.activityCount === 1 ? '1 play' : `${topic.activityCount} plays`}`
                          : 'Active leaderboard topic'}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Quiz Categories
                </h2>
                <span className="text-[11px] font-mono-tabular text-slate-400">{categories.length - 1}</span>
              </div>
              <div className="space-y-1">
                {categories.map((cat) => {
                  const count =
                    cat === 'All'
                      ? featuredQuizzes.length
                      : featuredQuizzes.filter((q) => q.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onNavigateExplore(cat === 'All' ? undefined : cat)}
                      className="w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                    >
                      <span className="truncate">{cat}</span>
                      <span className="font-mono-tabular text-[11px] text-slate-400">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        )}

        {/* Main Command Content */}
        <div className="flex-1 min-w-0 space-y-12">
          {/* Hero Split */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-6 py-2">
              <div className="space-y-4">
                <p className="text-xs font-medium tracking-wide text-blue-600 dark:text-sky-400">
                  Create · Challenge · Compete · Master
                </p>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.1]">
                  Precision assessments built for deep mastery.
                </h1>
                <p className="max-w-xl text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Author multi-format examinations, generate verified question drafts with AI, collaborate in Study Rooms or 1v1 Duels, and track real topic mastery over time.
                </p>
              </div>

              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigateExplore()}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    Explore Assessments
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateStudio}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4 text-blue-500" />
                    Open Creation Studio
                  </button>
                </div>

                <form
                  onSubmit={handleJoinSubmit}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800/80"
                >
                  <label htmlFor="quick-room-code" className="sr-only">
                    Live Arena Room Code
                  </label>
                  <input
                    id="quick-room-code"
                    type="text"
                    maxLength={8}
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="Enter Live Arena or Study Room code (e.g. A7K9P2)"
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" />
                    Join Live Room
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-6">
              <KnowledgeGlobe3D
                reducedMotion={reducedMotion}
                onSelectDomain={(cat) => onNavigateExplore(cat)}
              />
            </div>
          </section>

          {/* Full-width 4-column Real Platform Metrics Strip */}
          <section
            aria-label="Platform telemetry"
            className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120]"
          >
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Published Assessments</p>
              <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                {overview.publishedQuizzes}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Question Bank Items</p>
              <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                {overview.totalQuestions}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Verified Submissions</p>
              <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                {overview.totalAttempts}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Mean Accuracy</p>
              <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                {overview.avgMasteryPct}%
              </p>
            </div>
          </section>

          {/* Personal Summary & Learning Snapshot (authenticated users) */}
          {user && personalSnapshot && (
            <section
              aria-label="Personal Summary"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Personal Summary & Learning Snapshot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Top-performing category, latest earned badge, focus topic, and active assignments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onNavigateIntelligence}
                  className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                >
                  Open Intelligence Hub
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <p className="text-xs text-slate-500">Top-Performing Category</p>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {personalSnapshot.topCategory
                      ? `${personalSnapshot.topCategory.category} (${personalSnapshot.topCategory.masteryPct}%)`
                      : 'Complete a quiz to rank'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {personalSnapshot.weakTopic
                      ? `Focus gap: ${personalSnapshot.weakTopic.topic} (${personalSnapshot.weakTopic.accuracyPct}%)`
                      : 'Adaptive engine ready'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <p className="text-xs text-slate-500">Most Recent Achievement</p>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {personalSnapshot.latestAchievement
                      ? personalSnapshot.latestAchievement.title
                      : 'First Quiz Badge Pending'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {personalSnapshot.latestAchievement
                      ? personalSnapshot.latestAchievement.description
                      : 'Submit your first assessment to earn XP & badges'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowcaseOpen(true)}
                    className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                  >
                    Open Showcase →
                  </button>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <p className="text-xs text-slate-500">Most Recent Attempt</p>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {personalSnapshot.latestAttempt
                      ? `${personalSnapshot.latestAttempt.quizTitle} (${personalSnapshot.latestAttempt.percentage}%)`
                      : 'No completed attempts yet'}
                  </p>
                  {personalSnapshot.latestAttempt && (
                    <button
                      type="button"
                      onClick={() => onViewAttemptResult(personalSnapshot.latestAttempt!.id)}
                      className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                    >
                      Review Result →
                    </button>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                  <p className="text-xs text-slate-500">Assigned Assessments</p>
                  <p className="font-display text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                    {personalSnapshot.assignedCount} assigned
                  </p>
                  {personalSnapshot.nextAssignedQuiz ? (
                    <button
                      type="button"
                      onClick={() => onStartQuiz(personalSnapshot.nextAssignedQuiz!.quizId)}
                      className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline truncate max-w-full block text-left"
                    >
                      Start: {personalSnapshot.nextAssignedQuiz.quizTitle}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigateExplore()}
                      className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                    >
                      Browse Catalog →
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* AI-Driven Learning Feed (3 new relevant quizzes closing knowledge gaps from Firestore/mastery trends) */}
          {aiFeedRecommendations.length > 0 && (
            <section
              aria-label="AI-Driven Learning Feed"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Target className="w-4 h-4 text-blue-500" />
                    AI-Driven Learning Feed
                  </h2>
                  <p className="text-xs text-slate-500">
                    Three new targeted assessments curated from your mastery trends to close knowledge gaps.
                  </p>
                </div>
                {user && (
                  <div className="flex items-center gap-3 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                    <span>
                      {effectivePerformance.fromFirestore
                        ? 'Firestore Performance Synced'
                        : 'Mastery Trends Active'}
                    </span>
                    {effectivePerformance.overallAccuracy > 0 && (
                      <span>
                        Accuracy {effectivePerformance.overallAccuracy}%
                        {effectivePerformance.trendDeltaPct !== 0
                          ? ` (${effectivePerformance.trendDeltaPct > 0 ? '+' : ''}${effectivePerformance.trendDeltaPct}%)`
                          : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {aiFeedRecommendations.map((item) => (
                  <div
                    key={item.quiz.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-mono-tabular text-blue-600 dark:text-sky-400 truncate">
                          {item.quiz.category} · <span className="capitalize">{item.quiz.difficulty}</span>
                        </p>
                        {item.isNew && (
                          <span className="text-[10px] font-mono-tabular uppercase tracking-wider text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                            New
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {item.quiz.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{item.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartQuiz(item.quiz.id)}
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white w-fit"
                    >
                      Close Gap Now
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Daily Challenges (3 curated daily quizzes with bonus XP rewards) */}
          {effectiveDailyChallenges.quizzes.length > 0 && (
            <section
              aria-label="Daily Challenges"
              data-testid="daily-challenges-section"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Flame className="w-4 h-4 text-amber-500" />
                    Daily Challenges
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Complete today&apos;s three selected quizzes for +{effectiveDailyChallenges.perQuizBonusXp} XP each and a +{effectiveDailyChallenges.completionBonusXp} XP completion bonus.
                  </p>
                </div>
                <div className="text-right font-mono-tabular text-xs">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {effectiveDailyChallenges.completedCount} / {effectiveDailyChallenges.targetCount} Completed
                  </p>
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {effectiveDailyChallenges.bonusAwardedXp > 0
                      ? `+${effectiveDailyChallenges.bonusAwardedXp} Bonus XP Earned Today`
                      : `Up to +${effectiveDailyChallenges.totalPotentialBonusXp} Bonus XP`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {effectiveDailyChallenges.quizzes.map((dq, idx) => (
                  <div
                    key={dq.quizId}
                    className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${
                      dq.completedToday
                        ? 'border-emerald-500/50 bg-emerald-500/5'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          Challenge 0{idx + 1} · {dq.category}
                        </span>
                        {dq.completedToday ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Done
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                            +{effectiveDailyChallenges.perQuizBonusXp} XP
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {dq.title}
                      </h3>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 capitalize">
                        {dq.difficulty} · {dq.questionCount} questions · {dq.durationMinutes} min
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartQuiz(dq.quizId)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold w-fit transition-colors ${
                        dq.completedToday
                          ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      {dq.completedToday ? 'Review / Retake' : 'Start Challenge'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Authenticated Interactive Modules: Daily Check-in, Weekly Challenges, Community Pulse, Recent Activity, 30-Day Mission Calendar */}
          {user && communityData && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Daily Check-in + Weekly Challenges + 30-Day Mission Calendar */}
              <div className="lg:col-span-7 space-y-6">
                {/* Daily Check-in */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <MessageSquareHeart className="w-4 h-4 text-blue-500" />
                      Daily Check-in Reflection
                    </h2>
                    {communityData.todayCheckIn && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Logged Today
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Share one sentence on what clicked today or which concept you want to master next.
                  </p>
                  <form onSubmit={handleDailyCheckInSubmit} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      minLength={5}
                      maxLength={280}
                      aria-label="Daily learning reflection"
                      value={reflectionInput}
                      onChange={(e) => setReflectionInput(e.target.value)}
                      placeholder="e.g., Mastered TCP sliding windows and ready to tackle DNS caching next."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={checkInSaving}
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      {checkInSaving ? 'Logging...' : 'Log Check-in'}
                    </button>
                  </form>
                  {checkInMsg && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{checkInMsg}</p>
                  )}
                </section>

                {/* Weekly Challenges */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Flame className="w-4 h-4 text-amber-500" />
                      Weekly Challenges
                    </h2>
                    <span className="text-[11px] font-mono-tabular text-slate-500">Synced with Firestore</span>
                  </div>
                  <div className="space-y-3">
                    {communityData.weeklyChallenges.map((wc) => {
                      const pct = Math.min(100, Math.round((wc.progress / Math.max(1, wc.target)) * 100));
                      return (
                        <div key={wc.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{wc.title}</span>
                            <span className="font-mono-tabular text-blue-600 dark:text-sky-400">
                              {wc.progress}/{wc.target} · +{wc.xpReward} XP
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">{wc.description}</p>
                          <div className="h-1.5 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full transition-all ${wc.completed ? 'bg-emerald-500' : 'bg-blue-600'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* 30-Day Daily Mission Calendar */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-blue-500" />
                      30-Day Daily Mission Calendar
                    </h2>
                    <span className="text-[11px] text-slate-500">Completed · Missed · Upcoming</span>
                  </div>
                  <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                    {missionCalendar.map((day) => {
                      const cls =
                        day.status === 'completed'
                          ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold'
                          : day.status === 'today_pending'
                            ? 'border-blue-600 bg-blue-500/10 text-blue-700 dark:text-sky-300 font-semibold ring-1 ring-blue-500'
                            : day.status === 'upcoming'
                              ? 'border-dashed border-slate-300 dark:border-slate-700 text-slate-400'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500';
                      return (
                        <div
                          key={day.dateIso}
                          title={`${day.label}: ${day.status.replace('_', ' ')}`}
                          className={`rounded border px-1.5 py-2 text-center text-[11px] font-mono-tabular ${cls}`}
                        >
                          {day.dayOfMonth}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Community Pulse Polls & Recent Activity Feed */}
              <div className="lg:col-span-5 space-y-6">
                {/* Community Pulse */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Community Pulse
                    </h2>
                    <p className="text-xs text-slate-500">
                      Vote on upcoming quiz topics and platform enhancements with live aggregated results.
                    </p>
                  </div>
                  {pollError && <p className="text-xs text-red-600 dark:text-red-400">{pollError}</p>}
                  <div className="space-y-4">
                    {communityData.polls.map((poll) => (
                      <div key={poll.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{poll.question}</p>
                        <div className="space-y-1.5">
                          {poll.options.map((opt) => {
                            const pct =
                              poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
                            const chosen = poll.userVoteOptionId === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => void handleVotePoll(poll.id, opt.id)}
                                className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                                  chosen
                                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 font-semibold'
                                    : 'border-slate-200 dark:border-slate-800 hover:border-blue-500/50'
                                }`}
                              >
                                <div
                                  className="absolute inset-y-0 left-0 bg-blue-500/10 pointer-events-none"
                                  style={{ width: `${pct}%` }}
                                />
                                <div className="relative flex items-center justify-between gap-2">
                                  <span>{opt.label}</span>
                                  <span className="font-mono-tabular text-[11px] text-slate-500">
                                    {pct}% ({opt.votes})
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Recent Activity Feed */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Recent Activity
                  </h2>
                  {communityData.recentActivity.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Complete quizzes or unlock badges to populate your chronological activity feed.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {communityData.recentActivity.map((act) => (
                        <div key={act.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {act.title}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{act.subtitle}</p>
                          </div>
                          <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                            {new Date(act.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* Observatory Spotlight Banner + Featured Quizzes */}
          <section className="space-y-6">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  Featured Assessments
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Server-scored examinations with detailed diagnostic feedback and verifiable completion credentials.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateExplore()}
                className="text-sm font-semibold text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
              >
                View all quizzes
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-5 relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[260px]">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/nexus_hero_banner_1795526151310.jpg"
                    alt="QuizVerse Nexus digital observatory"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-950" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-6 flex flex-col justify-end">
                  <p className="text-xs font-medium text-sky-300">Nexus AI Question Generator</p>
                  <h3 className="mt-1 font-display text-xl font-semibold text-white">
                    Turn study notes into vetted multi-format assessments.
                  </h3>
                  <button
                    type="button"
                    onClick={onNavigateStudio}
                    className="mt-4 self-start rounded-lg bg-white/95 hover:bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition-colors"
                  >
                    Launch AI Builder
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {featuredQuizzes.slice(0, 4).map((qz) => (
                  <article
                    key={qz.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 hover:border-blue-500/60 transition-colors"
                  >
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {qz.category} · <span className="capitalize">{qz.difficulty}</span> · {qz.durationMinutes} min
                      </p>
                      <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {qz.title}
                      </h3>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {qz.description}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-3">
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {qz.questionCount ?? 0} questions · Pass {qz.passingScore}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onStartQuiz(qz.id)}
                        className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                      >
                        Attempt
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* Public Global Activity Stream + Firestore Global Leaderboard */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section
              aria-label="Global Activity Stream"
              data-testid="global-activity-stream"
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800/80 pb-3">
                <div className="space-y-1">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-500" />
                    Global Activity Stream
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Public, anonymized assessment completions from learners across the platform.
                  </p>
                </div>
                <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
                  Anonymized
                </span>
              </div>

              {mergedPublicActivity.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                  No recent public completions logged yet. Complete a quiz to contribute to the community stream.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {mergedPublicActivity.map((ev) => (
                    <div key={ev.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {ev.actorAlias} · <span className="font-normal text-slate-600 dark:text-slate-300">{ev.quizTitle}</span>
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          {ev.category} · {ev.scorePct}% ·{' '}
                          <span className={ev.passed ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                            {ev.passed ? 'Passed' : 'Completed'}
                          </span>
                        </p>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                        {new Date(ev.timestamp).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="lg:col-span-7">
              <GlobalLeaderboard user={user} onRequireAuth={onRequireAuth} />
            </div>
          </div>
        </div>
      </div>

      <AchievementsShowcaseModal
        isOpen={showcaseOpen}
        onClose={() => setShowcaseOpen(false)}
        user={user}
        earnedRecords={mergedEarnedAchievements}
        reducedMotion={reducedMotion}
        onRequireAuth={onRequireAuth}
        onNavigateExplore={() => onNavigateExplore()}
        onNavigateIntelligence={onNavigateIntelligence}
      />
    </div>
  );
}
