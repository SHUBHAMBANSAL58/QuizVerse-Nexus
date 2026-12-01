import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useState } from 'react';
import { AttemptResults } from './components/AttemptResults';
import { AuthModal } from './components/AuthModal';
import { CommandCenter } from './components/CommandCenter';
import { DeveloperConsolePanel } from './components/DeveloperConsolePanel';
import { ExploreMarketplace } from './components/ExploreMarketplace';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { GovernanceCenter } from './components/GovernanceCenter';
import { IntelligenceHub } from './components/IntelligenceHub';
import { LiveArena } from './components/LiveArena';
import { NexusLabsHub } from './components/NexusLabsHub';
import { NexusPrimeWorkspace } from './components/nexusPrime/NexusPrimeWorkspace';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OmniverseWorkspace } from './components/omniverse/OmniverseWorkspace';
import { PeerStudyHub } from './components/PeerStudyHub';
import { PrivacyCenterPanel } from './components/PrivacyCenterPanel';
import { QuizEngine } from './components/QuizEngine';
import { QuizStudio } from './components/QuizStudio';
import { ResearchHubPanel } from './components/ResearchHubPanel';
import { SharedResultView } from './components/SharedResultView';
import { TopNav, type AppRoute } from './components/TopNav';
import {
  getActiveFirebaseIdToken,
  publishPublicActivityToFirestore,
  syncAchievementsToUserDoc,
  syncLeaderboardScoreToFirestore,
  syncPerformanceSummaryToFirestore,
} from './lib/firebase';
import { anonymizeLearnerAlias } from './lib/communityActivity';
import {
  computeAccuracyTrendDelta,
  diffNewProgressToasts,
  evaluateProgressMilestones,
  type AchievementToastInput,
  type ProgressToastItem,
} from './lib/milestones';
import { apiFetch, setAuthToken } from './utils/api';
import { matchGlobalShortcut } from './utils/globalShortcuts';
import { playChime } from './utils/soundEffects';
import type {
  AchievementRecord,
  AttemptAnalysis,
  ConfidenceMap,
  QuestionRecord,
  QuizRecord,
  SubmittedResponseMap,
  User,
} from './types/quiz';

interface OverviewStats {
  publishedQuizzes: number;
  totalAttempts: number;
  totalQuestions: number;
  avgMasteryPct: number;
  adminClaimed?: boolean;
}

interface StartQuizOptions {
  shuffleQuestions?: boolean;
  expertMode?: boolean;
}

interface ActiveAttemptState {
  attemptId: string;
  quiz: QuizRecord;
  questions: QuestionRecord[];
  initialAnswers: SubmittedResponseMap;
  initialConfidenceMap?: ConfidenceMap;
  expiresAt: string;
  recovered: boolean;
  expertMode: boolean;
}

interface ActiveResultState {
  attempt: {
    id: string;
    quizTitle: string;
    category: string;
    timeTakenSec: number;
    totalMarks: number;
    earnedMarks: number;
    percentage: number;
    passed: boolean;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    answers: SubmittedResponseMap;
    analysis: AttemptAnalysis;
    certificateCode: string | null;
    submittedAt: string | null;
  };
  quiz: QuizRecord;
  questions: QuestionRecord[];
  showAnswers: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode; onRecover: () => void }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Workspace Recovery Mode
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {this.state.message}
          </p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onRecover();
              }}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Return to Command Center
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const KNOWN_PATH_MAP: Record<string, AppRoute> = {
  '/': 'command',
  '/explore': 'explore',
  '/studio': 'studio',
  '/arena': 'arena',
  '/intelligence': 'intelligence',
  '/governance': 'governance',
  '/labs': 'labs',
  '/prime': 'prime',
  '/omniverse': 'omniverse',
  '/peer-study': 'peer_study',
  '/research': 'research',
  '/developer': 'developer',
  '/privacy': 'privacy',
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [adminClaimed, setAdminClaimed] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [milestoneToasts, setMilestoneToasts] = useState<ProgressToastItem[]>([]);
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => {
    if (typeof window === 'undefined') return 'command';
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    return KNOWN_PATH_MAP[path] ?? 'not_found';
  });
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem('qvn_theme');
    return saved ? saved === 'dark' : true;
  });
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem('qvn_reduced_motion');
    if (saved === 'true' || saved === 'false') return saved === 'true';
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    if (typeof window === 'undefined') return 'comfortable';
    return window.localStorage.getItem('qvn_density') === 'compact' ? 'compact' : 'comfortable';
  });
  const [highContrast, setHighContrast] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('qvn_high_contrast') === 'true';
  });

  const [overview, setOverview] = useState<OverviewStats>({
    publishedQuizzes: 0,
    totalAttempts: 0,
    totalQuestions: 0,
    avgMasteryPct: 0,
  });
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [exploreCategory, setExploreCategory] = useState('All');
  const [arenaRoomCode, setArenaRoomCode] = useState('');
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttemptState | null>(null);
  const [activeResult, setActiveResult] = useState<ActiveResultState | null>(null);
  const [pendingQuizStart, setPendingQuizStart] = useState<{ quizId: string; options?: StartQuizOptions } | null>(null);
  const [sharedToken, setSharedToken] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('qvn_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    window.localStorage.setItem('qvn_reduced_motion', String(reducedMotion));
  }, [reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    window.localStorage.setItem('qvn_density', density);
  }, [density]);

  useEffect(() => {
    document.documentElement.dataset.contrast = highContrast ? 'high' : 'standard';
    window.localStorage.setItem('qvn_high_contrast', String(highContrast));
  }, [highContrast]);

  useEffect(() => {
    const loc = user?.locale || 'en-US';
    document.documentElement.lang = loc;
    document.documentElement.dir = loc.toLowerCase().startsWith('ar') ? 'rtl' : 'ltr';
  }, [user?.locale]);

  // Global keyboard shortcuts (Cmd/Ctrl+K -> GlobalSearchModal, Cmd/Ctrl+Enter -> submit active form, Esc -> close modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchGlobalShortcut(e);
      if (action === 'open-search') {
        e.preventDefault();
        setSearchModalOpen((prev) => !prev);
      } else if (action === 'close-modal') {
        if (searchModalOpen) setSearchModalOpen(false);
        if (authModalOpen) {
          setAuthModalOpen(false);
          setPendingQuizStart(null);
        }
      } else if (action === 'submit-active') {
        const activeEl = document.activeElement as HTMLElement | null;
        const form = activeEl?.closest('form');
        if (form) {
          e.preventDefault();
          form.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchModalOpen, authModalOpen]);

  const refreshCatalogAndOverview = useCallback(async () => {
    try {
      const [ov, qz] = await Promise.all([
        apiFetch<OverviewStats>('/api/overview'),
        apiFetch<{ quizzes: QuizRecord[] }>('/api/quizzes'),
      ]);
      setOverview(ov);
      setAdminClaimed(Boolean(ov.adminClaimed));
      setQuizzes(qz.quizzes);
    } catch {
      // ignore transient startup errors
    }
  }, []);

  const refreshUserSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: User | null }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refreshUserSession();
    refreshCatalogAndOverview();

    const params = new URLSearchParams(window.location.search);
    const share = params.get('share');
    const room = params.get('room');
    const autostart = params.get('autostart');
    if (share) {
      setSharedToken(share.trim());
      setActiveRoute('shared');
    } else if (room) {
      setArenaRoomCode(room.toUpperCase());
      setActiveRoute('arena');
    } else if (autostart === '1') {
      setActiveRoute('explore');
    }
    return () => {};
  }, [refreshUserSession, refreshCatalogAndOverview]);

  useEffect(() => {
    const onAuthExpired = () => {
      setAuthToken(null);
      void apiFetch<{ user: User | null }>('/api/auth/me')
        .then((res) => {
          setUser(res.user);
        })
        .catch(() => {
          setUser(null);
        });
    };
    window.addEventListener('qvn:auth-expired', onAuthExpired);
    return () => window.removeEventListener('qvn:auth-expired', onAuthExpired);
  }, []);

  const launchAttemptSession = useCallback(async (quizId: string, options?: StartQuizOptions) => {
    const res = await apiFetch<{
      attempt: {
        id: string;
        expiresAt: string;
        answers: SubmittedResponseMap;
        confidenceMap?: ConfidenceMap;
        recovered: boolean;
        expertMode?: boolean;
      };
      quiz: QuizRecord;
      questions: QuestionRecord[];
    }>('/api/attempts/start', {
      method: 'POST',
      body: JSON.stringify({
        quizId,
        shuffleQuestions: options?.shuffleQuestions,
        expertMode: options?.expertMode,
      }),
    });

    setActiveAttempt({
      attemptId: res.attempt.id,
      quiz: res.quiz,
      questions: res.questions,
      initialAnswers: res.attempt.answers || {},
      initialConfidenceMap: res.attempt.confidenceMap || {},
      expiresAt: res.attempt.expiresAt,
      recovered: res.attempt.recovered,
      expertMode: Boolean(res.attempt.expertMode ?? options?.expertMode),
    });
    setActiveRoute('take');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleStartQuiz = useCallback(
    async (quizId: string, options?: StartQuizOptions) => {
      setBannerError('');
      if (!user) {
        setPendingQuizStart({ quizId, options });
        setAuthModalOpen(true);
        return;
      }
      try {
        await launchAttemptSession(quizId, options);
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Unable to start assessment.');
      }
    },
    [user, launchAttemptSession],
  );

  const handleViewAttemptResult = useCallback(async (attemptId: string) => {
    setBannerError('');
    try {
      const res = await apiFetch<ActiveResultState>(`/api/attempts/${attemptId}/result`);
      setActiveResult(res);
      setActiveAttempt(null);
      setActiveRoute('result');
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load attempt results.');
    }
  }, []);

  const enqueueProgressToasts = useCallback((items: ProgressToastItem[]) => {
    if (items.length === 0) return;
    setMilestoneToasts((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const additions = items.filter((item) => !existingIds.has(item.id));
      if (additions.length === 0) return prev;
      return [...prev, ...additions].slice(-4);
    });
  }, []);

  const dismissMilestoneToast = useCallback((id: string) => {
    setMilestoneToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const emitUnseenProgressToasts = useCallback(
    (
      userId: string,
      payload: {
        achievements: AchievementToastInput[];
        overallAccuracy: number;
        completedCount: number;
        level: number;
        streakDays: number;
        xp: number;
      },
      options?: { baselineSilent?: boolean },
    ) => {
      if (typeof window === 'undefined') return;
      const seenStorageKey = `qvn_seen_progress_${userId}`;
      const legacyBadgeKey = `qvn_seen_badges_${userId}`;
      const raw = window.localStorage.getItem(seenStorageKey);
      const legacyRaw = window.localStorage.getItem(legacyBadgeKey);
      const initialKeys = new Set<string>();

      if (raw) {
        try {
          (JSON.parse(raw) as string[]).forEach((k) => initialKeys.add(String(k)));
        } catch {
          // ignore malformed storage
        }
      } else if (legacyRaw) {
        try {
          (JSON.parse(legacyRaw) as string[]).forEach((k) => initialKeys.add(`ach:${k}`));
        } catch {
          // ignore malformed legacy storage
        }
      }

      const milestones = evaluateProgressMilestones({
        overallAccuracy: payload.overallAccuracy,
        completedCount: payload.completedCount,
        level: payload.level,
        streakDays: payload.streakDays,
        xp: payload.xp,
      });

      const { newToasts, allKeys } = diffNewProgressToasts({
        achievements: payload.achievements,
        milestones,
        seenKeys: initialKeys,
      });

      window.localStorage.setItem(seenStorageKey, JSON.stringify(allKeys));
      window.localStorage.setItem(
        legacyBadgeKey,
        JSON.stringify(payload.achievements.map((a) => a.badgeKey)),
      );

      // On first-ever hydration for a pre-seeded account, stay silent unless triggerToasts is explicitly set
      if (raw === null && options?.baselineSilent) {
        return;
      }

      if (newToasts.length > 0) {
        enqueueProgressToasts(newToasts);
        playChime(newToasts.some((t) => t.kind === 'achievement') ? 'achievement' : 'milestone');
      }
    },
    [enqueueProgressToasts],
  );

  const syncUserMasteryToLeaderboard = useCallback(
    async (
      currentUser: User | null,
      options?: { triggerToasts?: boolean; recentCategory?: string; recentQuizTitle?: string },
    ) => {
      if (!currentUser) return;
      try {
        const [analytics, history] = await Promise.all([
          apiFetch<{
            intelligence: {
              overallAccuracy: number;
              completedCount: number;
              weakTopics?: Array<{ topic: string; masteryPct?: number; accuracyPct?: number }>;
              categoryMastery?: Array<{ category: string; masteryPct: number; attempts: number }>;
              accuracyTrend?: Array<{ percentage: number }>;
            };
            levelInfo?: { level?: number; totalXp: number };
            streakDays?: number;
            bestStreakDays?: number;
            lastActiveDate?: string;
            activeDates?: string[];
            achievements?: AchievementRecord[];
          }>('/api/analytics/me'),
          apiFetch<{ attempts: Array<{ quizId: string }> }>('/api/attempts/history/me'),
        ]);

        const achievements = analytics.achievements ?? [];
        const overallAccuracy = Number(analytics.intelligence?.overallAccuracy || 0);
        const completedCount = Number(analytics.intelligence?.completedCount || 0);
        const totalXp = analytics.levelInfo?.totalXp ?? currentUser.xp;
        const level = analytics.levelInfo?.level ?? Math.max(1, Math.floor(totalXp / 200) + 1);
        const streakDays = analytics.streakDays ?? currentUser.streakDays ?? 0;

        emitUnseenProgressToasts(
          currentUser.id,
          {
            achievements,
            overallAccuracy,
            completedCount,
            level,
            streakDays,
            xp: totalXp,
          },
          { baselineSilent: !options?.triggerToasts },
        );

        const fbToken = await getActiveFirebaseIdToken();
        if (!fbToken) return;

        const weakTopics = (analytics.intelligence?.weakTopics ?? []).map((w) => ({
          topic: w.topic,
          masteryPct: Number(w.masteryPct ?? w.accuracyPct ?? 0),
        }));
        const categoryMastery = analytics.intelligence?.categoryMastery ?? [];
        const completedQuizIds = Array.from(
          new Set((history.attempts ?? []).map((a) => a.quizId).filter(Boolean)),
        );
        const trendDeltaPct = computeAccuracyTrendDelta(
          analytics.intelligence?.accuracyTrend ?? [],
        );

        await Promise.all([
          syncLeaderboardScoreToFirestore({
            displayName: currentUser.name,
            role: currentUser.role,
            totalMasteryPct: overallAccuracy,
            completedAssessments: completedCount,
            xp: totalXp,
            recentCategory: options?.recentCategory,
            recentQuizTitle: options?.recentQuizTitle,
          }),
          syncAchievementsToUserDoc({
            displayName: currentUser.name,
            achievements,
            streak: {
              streakDays,
              bestStreakDays: analytics.bestStreakDays ?? streakDays,
              lastActiveDate: analytics.lastActiveDate ?? '',
              activeDates: analytics.activeDates ?? [],
            },
          }),
          syncPerformanceSummaryToFirestore({
            overallAccuracy,
            completedCount,
            trendDeltaPct,
            weakTopics,
            categoryMastery,
            completedQuizIds,
          }),
        ]);
      } catch {
        // Non-blocking sync when user lacks verified Google session or offline
      }
    },
    [emitUnseenProgressToasts],
  );

  const handleAttemptSubmitted = useCallback(
    async (attemptId: string) => {
      await handleViewAttemptResult(attemptId);
      await Promise.all([refreshUserSession(), refreshCatalogAndOverview()]);
      try {
        const [me, res] = await Promise.all([
          apiFetch<{ user: User | null }>('/api/auth/me'),
          apiFetch<ActiveResultState>(`/api/attempts/${attemptId}/result`),
        ]);
        if (me.user) {
          await syncUserMasteryToLeaderboard(me.user, {
            triggerToasts: true,
            recentCategory: res.attempt.category,
            recentQuizTitle: res.attempt.quizTitle,
          });
        }
        const fbToken = await getActiveFirebaseIdToken();
        if (fbToken) {
          await Promise.all([
            fetch('/api/cloudsql/sync-attempt', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${fbToken}`,
              },
              body: JSON.stringify({
                attemptId: res.attempt.id,
                quizId: res.quiz.id,
                quizTitle: res.attempt.quizTitle,
                percentage: res.attempt.percentage,
                passed: res.attempt.passed,
                earnedMarks: res.attempt.earnedMarks,
                totalMarks: res.attempt.totalMarks,
                xpBonus: res.attempt.passed ? 50 : 20,
              }),
            }),
            publishPublicActivityToFirestore({
              actorAlias: anonymizeLearnerAlias(me.user?.id || fbToken.slice(0, 12)),
              category: res.attempt.category,
              quizTitle: res.attempt.quizTitle,
              scorePct: res.attempt.percentage,
              passed: res.attempt.passed,
            }),
          ]);
        }
      } catch {
        // Cloud SQL / leaderboard sync is optional when offline or unlinked
      }
    },
    [handleViewAttemptResult, refreshUserSession, refreshCatalogAndOverview, syncUserMasteryToLeaderboard],
  );

  const handleAuthenticated = useCallback(
    async (authedUser: User) => {
      setUser(authedUser);
      await refreshCatalogAndOverview();
      void syncUserMasteryToLeaderboard(authedUser, { triggerToasts: false });
      if (pendingQuizStart) {
        const pending = pendingQuizStart;
        setPendingQuizStart(null);
        try {
          await launchAttemptSession(pending.quizId, pending.options);
        } catch (err) {
          setBannerError(err instanceof Error ? err.message : 'Unable to start assessment.');
        }
      }
    },
    [pendingQuizStart, refreshCatalogAndOverview, syncUserMasteryToLeaderboard, launchAttemptSession],
  );

  const handleNavigate = (route: AppRoute) => {
    setBannerError('');
    setActiveRoute(route);
    if ((window.location.pathname !== '/' || window.location.search.includes('share=')) && route !== 'not_found' && route !== 'shared') {
      window.history.replaceState(null, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060913] text-slate-900 dark:text-slate-100 transition-colors">
      <OfflineIndicator />

      <TopNav
        activeRoute={activeRoute}
        onNavigate={handleNavigate}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenSearch={() => setSearchModalOpen(true)}
      />

      {bannerError && (
        <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
          <div
            role="alert"
            className="flex items-center justify-between gap-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError('')}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <AppErrorBoundary onRecover={() => handleNavigate('command')}>
      <main>
        {activeRoute === 'command' && (
          <CommandCenter
            user={user}
            overview={overview}
            featuredQuizzes={quizzes}
            darkMode={darkMode}
            onToggleDark={() => setDarkMode((d) => !d)}
            reducedMotion={reducedMotion}
            onToggleReducedMotion={() => setReducedMotion((r) => !r)}
            density={density}
            onToggleDensity={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            highContrast={highContrast}
            onToggleHighContrast={() => setHighContrast((c) => !c)}
            onStartQuiz={handleStartQuiz}
            onViewAttemptResult={handleViewAttemptResult}
            onNavigateRoute={handleNavigate}
            onNavigateIntelligence={() => handleNavigate('intelligence')}
            onNavigateExplore={(cat) => {
              setExploreCategory(cat || 'All');
              handleNavigate('explore');
            }}
            onNavigateStudio={() => handleNavigate('studio')}
            onJoinArenaRoom={(code) => {
              setArenaRoomCode(code);
              handleNavigate('arena');
            }}
            onRequireAuth={() => setAuthModalOpen(true)}
            milestoneToasts={milestoneToasts}
            onDismissMilestoneToast={dismissMilestoneToast}
            onDetectProgress={(progressPayload) => {
              if (user) {
                emitUnseenProgressToasts(user.id, progressPayload, { baselineSilent: true });
              }
            }}
          />
        )}

        {activeRoute === 'explore' && (
          <ExploreMarketplace
            quizzes={quizzes}
            user={user}
            initialCategory={exploreCategory}
            onStartQuiz={handleStartQuiz}
            onRefresh={refreshCatalogAndOverview}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeRoute === 'studio' && (
          <QuizStudio
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onQuizCatalogChanged={refreshCatalogAndOverview}
          />
        )}

        {activeRoute === 'arena' && (
          <LiveArena
            user={user}
            quizzes={quizzes}
            initialRoomCode={arenaRoomCode}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeRoute === 'intelligence' && (
          <IntelligenceHub
            user={user}
            quizzes={quizzes}
            availableCategories={Array.from(new Set(quizzes.map((q) => q.category).filter(Boolean)))}
            onRequireAuth={() => setAuthModalOpen(true)}
            onStartQuiz={handleStartQuiz}
            onViewAttemptResult={handleViewAttemptResult}
            onExploreCategory={(cat) => {
              setExploreCategory(cat || 'All');
              handleNavigate('explore');
            }}
            onNavigateArena={(code) => {
              if (code) setArenaRoomCode(code);
              handleNavigate('arena');
            }}
            onUserLinked={(linkedUser) => void handleAuthenticated(linkedUser)}
            onProgressDetected={(progressPayload) => {
              if (user) {
                emitUnseenProgressToasts(user.id, progressPayload, { baselineSilent: false });
              }
            }}
          />
        )}

        {activeRoute === 'governance' && (
          <GovernanceCenter
            user={user}
            quizzes={quizzes}
            adminClaimed={adminClaimed}
            onUserUpdated={(nextUser) => {
              setUser(nextUser);
              refreshCatalogAndOverview();
            }}
            onStartQuiz={handleStartQuiz}
            onRequireAuth={() => setAuthModalOpen(true)}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'labs' && (
          <NexusLabsHub
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onStartQuiz={(quizId) => void handleStartQuiz(quizId)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'peer_study' && (
          <PeerStudyHub
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'prime' && (
          <NexusPrimeWorkspace
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateOmniverse={() => handleNavigate('omniverse')}
            onQuizCatalogChanged={refreshCatalogAndOverview}
          />
        )}

        {activeRoute === 'omniverse' && (
          <OmniverseWorkspace
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'research' && (
          <ResearchHubPanel
            user={user}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'developer' && (
          <DeveloperConsolePanel
            user={user}
            quizzes={quizzes}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
          />
        )}

        {activeRoute === 'privacy' && (
          <PrivacyCenterPanel
            user={user}
            density={density}
            onToggleDensity={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            highContrast={highContrast}
            onToggleHighContrast={() => setHighContrast((c) => !c)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onBackCommand={() => handleNavigate('command')}
            onNavigateRoute={handleNavigate}
            onAccountDeleted={() => {
              setUser(null);
              handleNavigate('command');
              void refreshCatalogAndOverview();
            }}
          />
        )}

        {activeRoute === 'take' && activeAttempt && (
          <QuizEngine
            attemptId={activeAttempt.attemptId}
            quiz={activeAttempt.quiz}
            questions={activeAttempt.questions}
            initialAnswers={activeAttempt.initialAnswers}
            initialConfidenceMap={activeAttempt.initialConfidenceMap}
            expiresAt={activeAttempt.expiresAt}
            recovered={activeAttempt.recovered}
            initialExpertMode={activeAttempt.expertMode}
            onRestartWithMode={(opts) => {
              void handleStartQuiz(activeAttempt.quiz.id, opts);
            }}
            onSubmitted={handleAttemptSubmitted}
            onExit={() => {
              setActiveAttempt(null);
              handleNavigate('explore');
            }}
          />
        )}

        {activeRoute === 'result' && activeResult && (
          <AttemptResults
            attempt={activeResult.attempt}
            quiz={activeResult.quiz}
            questions={activeResult.questions}
            showAnswers={activeResult.showAnswers}
            recipientName={user?.name || 'Participant'}
            preferredExplanationStyle={user?.preferredExplanationStyle}
            onRetake={(quizId) => handleStartQuiz(quizId)}
            onBackExplore={() => handleNavigate('explore')}
            onPreviewSharedPage={(token) => {
              setSharedToken(token);
              window.history.replaceState(null, '', `/?share=${encodeURIComponent(token)}`);
              setActiveRoute('shared');
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
          />
        )}

        {activeRoute === 'shared' && sharedToken && (
          <SharedResultView
            shareToken={sharedToken}
            onStartQuiz={(quizId) => {
              window.history.replaceState(null, '', '/');
              void handleStartQuiz(quizId);
            }}
            onExplore={() => handleNavigate('explore')}
          />
        )}

        {activeRoute === 'not_found' && (
          <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
            <p className="font-mono-tabular text-xs font-semibold text-blue-600 dark:text-sky-400">404 · Route Not Found</p>
            <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
              Page Outside Workspace
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              The requested address does not match an active QuizVerse Nexus module.
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('command')}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Return to Command Center
            </button>
          </div>
        )}
      </main>
      </AppErrorBoundary>

      <GlobalSearchModal
        isOpen={searchModalOpen}
        quizzes={quizzes}
        density={density}
        onToggleDensity={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
        highContrast={highContrast}
        onToggleHighContrast={() => setHighContrast((c) => !c)}
        onClose={() => setSearchModalOpen(false)}
        onStartQuiz={(quizId) => void handleStartQuiz(quizId)}
        onNavigate={handleNavigate}
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingQuizStart(null);
        }}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
