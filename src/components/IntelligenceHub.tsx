import * as d3 from 'd3';
import { BookOpen, CheckCircle2, ChevronRight, Flame, Layers, MapPin, Play, Sparkles, Swords, Target, TrendingUp, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildLearningPath } from '../lib/learningPath';
import { apiFetch } from '../utils/api';
import { loadOfflineQuizHistory, saveOfflineQuizHistory } from '../utils/offlineCache';
import { AchievementsModule } from './AchievementsModule';
import { CategoryMasteryRadar } from './CategoryMasteryRadar';
import { DailyStreakTracker } from './DailyStreakTracker';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import { NexusMemoryPanel } from './NexusMemoryPanel';
import { StudyLabPanel } from './StudyLabPanel';
import type {
  AchievementRecord,
  AttemptSummary,
  CertificateRecord,
  DuelRecord,
  QuizRecord,
  User,
} from '../types/quiz';

interface IntelligenceHubProps {
  user: User | null;
  quizzes?: QuizRecord[];
  availableCategories?: string[];
  onRequireAuth: () => void;
  onStartQuiz: (quizId: string) => void;
  onViewAttemptResult: (attemptId: string) => void;
  onExploreCategory?: (category: string) => void;
  onNavigateArena?: (roomCode?: string) => void;
  onUserLinked?: (user: User) => void;
  onProgressDetected?: (payload: {
    achievements: AchievementRecord[];
    overallAccuracy: number;
    completedCount: number;
    level: number;
    streakDays: number;
    xp: number;
  }) => void;
}

interface AnalyticsPayload {
  intelligence: {
    completedCount: number;
    overallAccuracy: number;
    avgResponseTimeSec: number;
    topicMastery: Array<{ topic: string; masteryPct: number; attempts: number }>;
    categoryMastery?: Array<{ category: string; masteryPct: number; attempts: number }>;
    strongTopics: Array<{ topic: string; masteryPct: number }>;
    weakTopics: Array<{ topic: string; masteryPct: number }>;
    accuracyTrend: Array<{ index: number; quizTitle: string; percentage: number; date: string }>;
  };
  levelInfo: {
    level: number;
    totalXp: number;
    currentLevelXp: number;
    nextLevelXp: number;
    progressPct: number;
  };
  streakDays: number;
  bestStreakDays?: number;
  lastActiveDate?: string;
  activeDates?: string[];
  achievements: AchievementRecord[];
  creatorStats: Array<{
    id: string;
    title: string;
    attempts: number;
    uniqueParticipants: number;
    avgScore: number | null;
    passCount: number;
  }>;
}

export function IntelligenceHub({
  user,
  quizzes = [],
  availableCategories = [],
  onRequireAuth,
  onStartQuiz,
  onViewAttemptResult,
  onExploreCategory,
  onNavigateArena,
  onUserLinked,
  onProgressDetected,
}: IntelligenceHubProps) {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [attempts, setAttempts] = useState<AttemptSummary[]>(() =>
    user ? loadOfflineQuizHistory(user.id).attempts : [],
  );
  const [historyOfflineCachedAt, setHistoryOfflineCachedAt] = useState<string | null>(null);
  const [duels, setDuels] = useState<DuelRecord[]>([]);
  const [selectedDuelSummary, setSelectedDuelSummary] = useState<DuelRecord | null>(null);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [leaders, setLeaders] = useState<Array<{ id: string; name: string; role: string; xp: number; streakDays: number; passedQuizzes: number }>>([]);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyResult, setVerifyResult] = useState<{ valid: boolean; certificate?: CertificateRecord; error?: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedPathCategory, setSelectedPathCategory] = useState<string | null>(null);
  const [practiceLoadingTopic, setPracticeLoadingTopic] = useState<string | null>(null);

  const trendSvgRef = useRef<SVGSVGElement | null>(null);
  const topicSvgRef = useRef<SVGSVGElement | null>(null);
  const onProgressDetectedRef = useRef(onProgressDetected);
  onProgressDetectedRef.current = onProgressDetected;

  useEffect(() => {
    apiFetch<{ leaders: typeof leaders }>('/api/leaderboard')
      .then((res) => setLeaders(res.leaders))
      .catch(() => {});

    if (!user) return;
    Promise.all([
      apiFetch<AnalyticsPayload>('/api/analytics/me'),
      apiFetch<{ attempts: AttemptSummary[] }>('/api/attempts/history/me'),
      apiFetch<{ certificates: CertificateRecord[] }>('/api/certificates/me'),
      apiFetch<{ duels: DuelRecord[] }>('/api/duels/me'),
    ])
      .then(([an, hist, certs, duelRes]) => {
        setAnalytics(an);
        setAttempts(hist.attempts);
        setHistoryOfflineCachedAt(null);
        saveOfflineQuizHistory(user.id, hist.attempts);
        setCertificates(certs.certificates);
        setDuels(duelRes.duels);

        // Notify shared milestone & achievement toast queue from IntelligenceHub progress
        onProgressDetectedRef.current?.({
          achievements: an.achievements || [],
          overallAccuracy: an.intelligence.overallAccuracy || 0,
          completedCount: an.intelligence.completedCount || 0,
          level: an.levelInfo?.level || 1,
          streakDays: an.streakDays || 0,
          xp: an.levelInfo?.totalXp || user.xp,
        });
      })
      .catch((err) => {
        const cached = loadOfflineQuizHistory(user.id);
        if (cached.attempts.length > 0) {
          setAttempts(cached.attempts);
          setHistoryOfflineCachedAt(cached.cachedAt);
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load analytics.');
        }
      });
  }, [user]);

  const learningPath = useMemo(
    () =>
      buildLearningPath({
        categoryMastery: analytics?.intelligence.categoryMastery ?? [],
        availableCategories,
        quizzes,
      }),
    [analytics?.intelligence.categoryMastery, availableCategories, quizzes],
  );

  const selectedPathNode = useMemo(
    () => learningPath.find((step) => step.category === selectedPathCategory) ?? null,
    [learningPath, selectedPathCategory],
  );

  // D3 Accuracy Trend Chart
  useEffect(() => {
    const svgEl = trendSvgRef.current;
    if (!svgEl || !analytics) return;
    const data = analytics.intelligence.accuracyTrend;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 520;
    const height = 200;
    const margin = { top: 18, right: 20, bottom: 28, left: 38 };

    svg.attr('viewBox', `0 0 ${width} ${height}`);

    if (data.length === 0) return;

    const x = d3
      .scaleLinear()
      .domain([1, Math.max(2, data.length)])
      .range([margin.left, width - margin.right]);

    const y = d3.scaleLinear().domain([0, 100]).range([height - margin.bottom, margin.top]);

    svg
      .append('g')
      .attr('transform', `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(4).tickFormat((d) => `${d}%`))
      .call((g) => g.selectAll('text').attr('fill', 'currentColor').style('font-size', '10px'))
      .call((g) => g.selectAll('line, path').attr('stroke', 'rgba(148, 163, 184, 0.35)'));

    const line = d3
      .line<(typeof data)[0]>()
      .x((d) => x(d.index))
      .y((d) => y(d.percentage))
      .curve(d3.curveMonotoneX);

    svg
      .append('path')
      .datum(data)
      .attr('fill', 'none')
      .attr('stroke', '#38bdf8')
      .attr('stroke-width', 2.5)
      .attr('d', line);

    svg
      .selectAll('circle')
      .data(data)
      .enter()
      .append('circle')
      .attr('cx', (d) => x(d.index))
      .attr('cy', (d) => y(d.percentage))
      .attr('r', 4)
      .attr('fill', '#2563eb')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 1.5);
  }, [analytics]);

  // D3 Topic Mastery Bar Chart
  useEffect(() => {
    const svgEl = topicSvgRef.current;
    if (!svgEl || !analytics) return;
    const data = analytics.intelligence.topicMastery.slice(0, 8);
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 520;
    const height = 200;
    const margin = { top: 12, right: 28, bottom: 20, left: 130 };
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    if (data.length === 0) return;

    const x = d3.scaleLinear().domain([0, 100]).range([margin.left, width - margin.right]);
    const y = d3
      .scaleBand()
      .domain(data.map((d) => d.topic))
      .range([margin.top, height - margin.bottom])
      .padding(0.28);

    svg
      .append('g')
      .attr('transform', `translate(${margin.left},0)`)
      .call(d3.axisLeft(y))
      .call((g) => g.selectAll('text').attr('fill', 'currentColor').style('font-size', '10px'))
      .call((g) => g.selectAll('line, path').attr('stroke', 'rgba(148, 163, 184, 0.35)'));

    svg
      .selectAll('rect')
      .data(data)
      .enter()
      .append('rect')
      .attr('x', margin.left)
      .attr('y', (d) => y(d.topic) || 0)
      .attr('width', (d) => Math.max(4, x(d.masteryPct) - margin.left))
      .attr('height', y.bandwidth())
      .attr('rx', 4)
      .attr('fill', (d) => (d.masteryPct >= 75 ? '#10b981' : d.masteryPct >= 50 ? '#3b82f6' : '#f59e0b'));

    svg
      .selectAll('text.val')
      .data(data)
      .enter()
      .append('text')
      .attr('class', 'val')
      .attr('x', (d) => x(d.masteryPct) + 6)
      .attr('y', (d) => (y(d.topic) || 0) + y.bandwidth() / 2 + 3)
      .attr('fill', 'currentColor')
      .style('font-size', '10px')
      .text((d) => `${d.masteryPct}%`);
  }, [analytics]);

  const handleGenerateRevision = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ quizId: string; questionCount: number }>('/api/intelligence/revision-quiz', {
        method: 'POST',
      });
      setStatusMsg(`Built a targeted ${res.questionCount}-question Smart Revision Sprint.`);
      onStartQuiz(res.quizId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to build revision quiz.');
    }
  };

  const handleLaunchAdaptivePractice = async (topic?: string) => {
    setErrorMsg('');
    setStatusMsg('');
    if (topic) setPracticeLoadingTopic(topic);
    try {
      const res = await apiFetch<{
        quizId: string;
        questionCount: number;
        estimatedTheta: number;
        targetDifficulty: string;
      }>('/api/intelligence/adaptive-practice', {
        method: 'POST',
        body: JSON.stringify(topic ? { topic } : {}),
      });
      setStatusMsg(
        topic
          ? `Prepared ${res.questionCount}-item ${topic} practice quiz for ${res.targetDifficulty} tier (estimated θ=${res.estimatedTheta}).`
          : `Calibrated ${res.questionCount} adaptive items for ${res.targetDifficulty} tier (estimated θ=${res.estimatedTheta}).`,
      );
      onStartQuiz(res.quizId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to launch adaptive practice.');
    } finally {
      setPracticeLoadingTopic(null);
    }
  };

  const handleVerifyCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyResult(null);
    if (!verifyCode.trim()) return;
    try {
      const res = await apiFetch<{ valid: boolean; certificate: CertificateRecord }>(
        `/api/certificates/verify/${encodeURIComponent(verifyCode.trim())}`,
      );
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        valid: false,
        error: err instanceof Error ? err.message : 'Certificate not found.',
      });
    }
  };

  const stageLabel = (stage: 'mastered' | 'active_focus' | 'next_up' | 'stretch') => {
    if (stage === 'mastered') return 'Mastered';
    if (stage === 'active_focus') return 'Active Focus';
    if (stage === 'stretch') return 'Stretch Track';
    return 'Next Up';
  };

  const stageColor = (stage: 'mastered' | 'active_focus' | 'next_up' | 'stretch') => {
    if (stage === 'mastered') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    if (stage === 'active_focus') return 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-sky-300';
    if (stage === 'stretch') return 'border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-300';
    return 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Nexus Learning Intelligence & History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Performance diagnostics, sequential Learning Path, D3 topic mastery maps, Quiz History, and Recent Duels.
          </p>
        </div>
        {user && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleLaunchAdaptivePractice()}
              className="inline-flex items-center gap-2 rounded-lg border border-blue-600 text-blue-600 dark:text-sky-400 hover:bg-blue-600 hover:text-white px-4 py-2 text-xs font-semibold transition-colors"
            >
              <Target className="w-4 h-4" />
              Launch Adaptive Practice
            </button>
            <button
              type="button"
              onClick={handleGenerateRevision}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <Sparkles className="w-4 h-4" />
              Generate Smart Revision Quiz
            </button>
          </div>
        )}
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

      {!user ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Sign in to view your personal Learning Path, Quiz History, XP progression, and Recent Duels.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Sign In / Register
          </button>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          {analytics && (
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120]">
              <div className="p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Overall Accuracy</p>
                <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                  {analytics.intelligence.overallAccuracy}%
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Completed Assessments</p>
                <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                  {analytics.intelligence.completedCount}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Level & XP</p>
                <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                  Lv.{analytics.levelInfo.level} · {analytics.levelInfo.totalXp} XP
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Active Learning Streak</p>
                <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Flame className="w-5 h-5 text-amber-500" />
                  {analytics.streakDays} {analytics.streakDays === 1 ? 'day' : 'days'}
                </p>
              </div>
            </div>
          )}

          {/* Interactive Learning Path Visualizer */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-blue-500" />
                  Personalized Learning Path
                </h2>
                <p className="text-xs text-slate-500">
                  Click any curriculum node to inspect its topic summary and launch a targeted practice quiz.
                </p>
              </div>
              {selectedPathNode && (
                <button
                  type="button"
                  onClick={() => setSelectedPathCategory(null)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear Selection
                </button>
              )}
            </div>

            {learningPath.length === 0 ? (
              <p className="text-xs text-slate-500">
                Explore published categories to generate your sequential academic path.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {learningPath.map((step, idx) => {
                    const isSelected = selectedPathCategory === step.category;
                    return (
                      <div key={step.category} className="relative flex items-stretch">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`Inspect ${step.category} topic node (Step ${step.stepNumber})`}
                          onClick={() =>
                            setSelectedPathCategory((prev) =>
                              prev === step.category ? null : step.category,
                            )
                          }
                          className={`w-full text-left rounded-lg border p-4 flex flex-col justify-between gap-3 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            isSelected
                              ? 'border-blue-500 bg-blue-500/10 dark:bg-blue-950/30 shadow-sm ring-1 ring-blue-500/40'
                              : 'border-slate-200 dark:border-slate-800 hover:border-blue-400/60 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-semibold text-slate-500">
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                                    step.stage === 'mastered'
                                      ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                                      : step.stage === 'active_focus'
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {step.stepNumber}
                                </span>
                                Step {step.stepNumber}
                              </span>
                              <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${stageColor(step.stage)}`}>
                                {stageLabel(step.stage)}
                              </span>
                            </div>
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {step.category}
                            </h3>
                            <div className="h-1.5 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  step.masteryPct >= 80 ? 'bg-emerald-500' : step.masteryPct > 0 ? 'bg-blue-600' : 'bg-slate-400'
                                }`}
                                style={{ width: `${Math.max(4, step.masteryPct)}%` }}
                              />
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                              {step.rationale}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                            <span className="font-mono-tabular text-slate-500">
                              {step.masteryPct}% · {step.quizCount} {step.quizCount === 1 ? 'quiz' : 'quizzes'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 font-semibold text-blue-600 dark:text-sky-400">
                              {isSelected ? 'Selected' : 'View Topic'}
                              <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </div>
                        </button>

                        {idx < learningPath.length - 1 && (
                          <div
                            aria-hidden="true"
                            className="hidden lg:flex items-center pl-1 -mr-2 text-slate-400 dark:text-slate-600"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Selected Node Topic Summary & Direct Practice Launcher */}
                <AnimatePresence mode="wait">
                  {selectedPathNode && (
                    <motion.div
                      key={selectedPathNode.category}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      aria-label={`${selectedPathNode.category} curriculum summary`}
                      className="rounded-xl border border-blue-500/40 bg-slate-50/90 dark:bg-[#0D162B] p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1.5 max-w-2xl">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono-tabular font-semibold uppercase tracking-wide text-blue-600 dark:text-sky-400">
                              Node {selectedPathNode.stepNumber} of {learningPath.length}
                            </span>
                            <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${stageColor(selectedPathNode.stage)}`}>
                              {stageLabel(selectedPathNode.stage)}
                            </span>
                            <span className="text-[11px] font-mono-tabular text-slate-500 capitalize">
                              Target Tier: {selectedPathNode.recommendedDifficulty}
                            </span>
                          </div>
                          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                            {selectedPathNode.category} — Topic Summary
                          </h3>
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {selectedPathNode.summary}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={practiceLoadingTopic === selectedPathNode.category}
                            onClick={() => void handleLaunchAdaptivePractice(selectedPathNode.category)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {practiceLoadingTopic === selectedPathNode.category
                              ? 'Starting Practice...'
                              : 'Start Practice Quiz'}
                          </button>
                          {selectedPathNode.recommendedQuizId ? (
                            <button
                              type="button"
                              onClick={() => onStartQuiz(selectedPathNode.recommendedQuizId!)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              Full Assessment
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onExploreCategory?.(selectedPathNode.category)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-blue-600 dark:text-sky-400"
                            >
                              Browse Topic
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs">
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                          <p className="text-[11px] text-slate-500">Current Mastery</p>
                          <p className="mt-0.5 font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            {selectedPathNode.masteryPct}%
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                          <p className="text-[11px] text-slate-500">Completed Attempts</p>
                          <p className="mt-0.5 font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            {selectedPathNode.attempts}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                          <p className="text-[11px] text-slate-500">Published Assessments</p>
                          <p className="mt-0.5 font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            {selectedPathNode.quizCount}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                          <p className="text-[11px] text-slate-500">Practice Bank Items</p>
                          <p className="mt-0.5 font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            {selectedPathNode.questionCount}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 mr-1">
                            <Layers className="w-3.5 h-3.5" />
                            Focus Topics:
                          </span>
                          {selectedPathNode.keySubtopics.length > 0 ? (
                            selectedPathNode.keySubtopics.map((tag) => (
                              <span
                                key={tag}
                                className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                              >
                                {tag}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-slate-500">Core fundamentals &amp; problem solving</span>
                          )}
                        </div>
                        {selectedPathNode.recommendedQuizTitle && (
                          <span className="text-[11px] text-slate-500">
                            Recommended: <strong className="text-slate-700 dark:text-slate-200">{selectedPathNode.recommendedQuizTitle}</strong>
                          </span>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </section>

          {/* Daily Streak Tracker */}
          <DailyStreakTracker
            user={user}
            streakDays={analytics?.streakDays ?? user.streakDays ?? 0}
            bestStreakDays={analytics?.bestStreakDays ?? 0}
            lastActiveDate={analytics?.lastActiveDate ?? ''}
            activeDates={analytics?.activeDates ?? []}
            onUserLinked={onUserLinked}
          />

          {/* D3 Visualizations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Accuracy Trend Across Attempts
                </h2>
                <TrendingUp className="w-4 h-4 text-blue-500" />
              </div>
              {analytics && analytics.intelligence.accuracyTrend.length > 0 ? (
                <svg ref={trendSvgRef} className="w-full h-52 text-slate-600 dark:text-slate-400" role="img" aria-label="Accuracy trend line chart" />
              ) : (
                <p className="py-12 text-center text-xs text-slate-500">
                  Complete at least one quiz to plot your accuracy trajectory.
                </p>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Topic Mastery Map
              </h2>
              {analytics && analytics.intelligence.topicMastery.length > 0 ? (
                <svg ref={topicSvgRef} className="w-full h-52 text-slate-600 dark:text-slate-400" role="img" aria-label="Topic mastery bar chart" />
              ) : (
                <p className="py-12 text-center text-xs text-slate-500">
                  Topic mastery metrics populate automatically after scored attempts.
                </p>
              )}
            </section>
          </div>

          {/* D3 Category Mastery Radar Chart */}
          <CategoryMasteryRadar
            categoryMastery={analytics?.intelligence.categoryMastery ?? []}
            availableCategories={availableCategories}
            onExploreCategory={onExploreCategory}
          />

          {/* Achievements Module */}
          <AchievementsModule
            user={user}
            achievements={analytics?.achievements ?? []}
            completedCount={analytics?.intelligence.completedCount ?? attempts.length}
            overallAccuracy={analytics?.intelligence.overallAccuracy ?? 0}
            bestAttemptPct={attempts.reduce((best, a) => Math.max(best, a.percentage), 0)}
            streakDays={analytics?.streakDays ?? user.streakDays ?? 0}
            createdQuizCount={analytics?.creatorStats.length ?? 0}
            onUserLinked={onUserLinked}
          />

          {/* Quiz History (offline cached) & Recent Duels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Quiz History ({attempts.length})
                </h2>
                {historyOfflineCachedAt && (
                  <span className="text-[11px] font-mono-tabular text-amber-600 dark:text-amber-300">
                    Offline cache · {new Date(historyOfflineCachedAt).toLocaleString()}
                  </span>
                )}
              </div>
              {attempts.length === 0 ? (
                <p className="text-xs text-slate-500">No submitted attempts yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Assessment</th>
                        <th className="py-2 pr-3 font-medium">Score</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 text-right font-medium">Review</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {attempts.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                            {a.quizTitle}
                          </td>
                          <td className="py-2.5 pr-3 font-mono-tabular">
                            {a.percentage}% ({a.earnedMarks}/{a.totalMarks})
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className={a.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                              {a.passed ? 'Passed' : 'Review'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono-tabular text-slate-500">
                            {new Date(a.submittedAt || a.startedAt).toLocaleDateString()}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => onViewAttemptResult(a.id)}
                              className="text-blue-600 dark:text-sky-400 font-semibold hover:underline"
                            >
                              Details
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Recent Duels */}
            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Swords className="w-4 h-4 text-blue-500" />
                  Recent Duels ({duels.length})
                </h2>
                {onNavigateArena && (
                  <button
                    type="button"
                    onClick={() => onNavigateArena()}
                    className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                  >
                    Open Arena
                  </button>
                )}
              </div>

              {duels.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No 1v1 Quiz Duels yet. Challenge a peer in Live Arena to record match outcomes here.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {duels.slice(0, 8).map((duel) => {
                    const isChallenger = duel.challengerId === user.id;
                    const opponentName = isChallenger ? duel.opponentName : duel.challengerName;
                    const myScore = isChallenger ? duel.challengerScore : duel.opponentScore;
                    const oppScore = isChallenger ? duel.opponentScore : duel.challengerScore;
                    const outcome =
                      duel.status !== 'completed'
                        ? duel.status
                        : duel.winnerId === null
                          ? 'Draw'
                          : duel.winnerId === user.id
                            ? 'Won'
                            : 'Lost';

                    return (
                      <div
                        key={duel.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            vs {opponentName} · {duel.quizTitle}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-slate-500">
                            {outcome} · {myScore} – {oppScore} pts
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedDuelSummary(duel)}
                          className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline shrink-0"
                        >
                          Match Summary
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedDuelSummary && (
                <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3.5 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Match Summary · {selectedDuelSummary.quizTitle}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedDuelSummary(null)}
                      className="text-slate-500 hover:underline"
                    >
                      Close
                    </button>
                  </div>
                  <p className="font-mono-tabular">
                    {selectedDuelSummary.challengerName}: {selectedDuelSummary.challengerScore} pts vs{' '}
                    {selectedDuelSummary.opponentName}: {selectedDuelSummary.opponentScore} pts
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Status: <span className="capitalize">{selectedDuelSummary.status}</span> · Room {selectedDuelSummary.roomCode}
                  </p>
                  {selectedDuelSummary.status !== 'completed' && onNavigateArena && (
                    <button
                      type="button"
                      onClick={() => onNavigateArena(selectedDuelSummary.roomCode)}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Enter Duel Room
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Nexus AI Study Lab & Cloud Notes */}
      <StudyLabPanel
        user={user}
        onRequireAuth={onRequireAuth}
        onUserLinked={onUserLinked}
        onStartQuiz={onStartQuiz}
      />

      {/* Nexus Memory Engine */}
      {user && <NexusMemoryPanel user={user} onStartQuiz={onStartQuiz} />}

      {/* Concept Knowledge Graph */}
      <KnowledgeGraphPanel onStartQuiz={onStartQuiz} />

      {/* Community Leaderboard & Certificate Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Community XP Leaderboard
          </h2>
          {leaders.length === 0 ? (
            <p className="text-xs text-slate-500">No participants ranked yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {leaders.slice(0, 10).map((l, idx) => (
                <div key={l.id} className="py-2 flex items-center justify-between text-xs">
                  <span>
                    <span className="font-mono-tabular text-slate-400 mr-2">#{idx + 1}</span>
                    <strong className="text-slate-900 dark:text-slate-100">{l.name}</strong> ·{' '}
                    <span className="capitalize text-slate-500">{l.role}</span>
                  </span>
                  <span className="font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                    {l.xp} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Verify Digital Certificate
          </h2>
          <form onSubmit={handleVerifyCert} className="flex gap-2">
            <input
              type="text"
              aria-label="Certificate Verification ID"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.toUpperCase())}
              placeholder="Enter ID (e.g. QVN-A1B2C3D4)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono-tabular uppercase"
            />
            <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
              Verify
            </button>
          </form>

          {verifyResult && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                verifyResult.valid
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              {verifyResult.valid && verifyResult.certificate ? (
                <div className="space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Authentic QuizVerse Nexus Credential
                  </p>
                  <p>
                    Recipient: <strong>{verifyResult.certificate.recipientName}</strong> · Assessment:{' '}
                    <strong>{verifyResult.certificate.quizTitle}</strong> · Score:{' '}
                    <span className="font-mono-tabular">{verifyResult.certificate.scorePct}%</span>
                  </p>
                </div>
              ) : (
                <p>{verifyResult.error}</p>
              )}
            </div>
          )}

          {certificates.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-500">Your Issued Certificates</p>
              {certificates.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-xs">
                  <span className="truncate pr-2">{c.quizTitle}</span>
                  <button
                    type="button"
                    onClick={() => setVerifyCode(c.certCode)}
                    className="font-mono-tabular text-blue-600 dark:text-sky-400 hover:underline shrink-0"
                  >
                    {c.certCode}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
