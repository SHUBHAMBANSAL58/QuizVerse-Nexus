import type { QuizRecord } from '../types/quiz';

export interface LearningPathStep {
  stepNumber: number;
  category: string;
  masteryPct: number;
  attempts: number;
  stage: 'mastered' | 'active_focus' | 'next_up' | 'stretch';
  recommendedQuizId: string | null;
  recommendedQuizTitle: string | null;
  rationale: string;
  quizCount: number;
  questionCount: number;
  recommendedDifficulty: 'beginner' | 'intermediate' | 'advanced';
  keySubtopics: string[];
  summary: string;
}

export function buildLearningPath(params: {
  categoryMastery: Array<{ category: string; masteryPct: number; attempts: number }>;
  availableCategories: string[];
  quizzes: QuizRecord[];
}): LearningPathStep[] {
  const masteryMap = new Map(
    params.categoryMastery.map((m) => [m.category, { masteryPct: m.masteryPct, attempts: m.attempts }]),
  );

  const categorySet = new Set<string>();
  params.availableCategories.forEach((c) => {
    if (c && c !== 'All') categorySet.add(c);
  });
  params.quizzes.forEach((q) => {
    if (q.category) categorySet.add(q.category);
  });
  params.categoryMastery.forEach((m) => {
    if (m.category) categorySet.add(m.category);
  });

  const categories = Array.from(categorySet);
  if (categories.length === 0) return [];

  const entries = categories.map((category) => {
    const stat = masteryMap.get(category) || { masteryPct: 0, attempts: 0 };
    const matchingQuizzes = params.quizzes.filter((q) => q.category === category);
    let stage: LearningPathStep['stage'] = 'next_up';
    if (stat.attempts > 0 && stat.masteryPct >= 80) {
      stage = 'mastered';
    } else if (stat.attempts > 0) {
      stage = 'active_focus';
    } else if (matchingQuizzes.some((q) => q.difficulty === 'advanced') && !matchingQuizzes.some((q) => q.difficulty === 'beginner')) {
      stage = 'stretch';
    }

    const sortedQuiz = [...matchingQuizzes].sort((a, b) => {
      const diffRank = (d: string) => (d === 'beginner' ? 0 : d === 'intermediate' ? 1 : 2);
      if (stage === 'mastered' || stage === 'stretch') {
        return diffRank(b.difficulty) - diffRank(a.difficulty);
      }
      return diffRank(a.difficulty) - diffRank(b.difficulty);
    })[0];

    let rationale = 'Start foundational assessment to unlock baseline telemetry.';
    if (stage === 'mastered') {
      rationale = `Strong ${stat.masteryPct}% mastery achieved. Challenge yourself with advanced drills.`;
    } else if (stage === 'active_focus') {
      rationale = `Current ${stat.masteryPct}% mastery — reinforce core concepts to pass the 80% threshold.`;
    } else if (stage === 'stretch') {
      rationale = 'Advanced track ready once you solidify core category foundations.';
    }

    const tagCounts = new Map<string, number>();
    let questionCount = 0;
    for (const q of matchingQuizzes) {
      questionCount += Number(q.questionCount || 0);
      for (const tag of q.tags || []) {
        const clean = tag.trim();
        if (clean) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
      }
    }
    const keySubtopics = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
      .map(([tag]) => tag);

    const recommendedDifficulty: 'beginner' | 'intermediate' | 'advanced' =
      stage === 'mastered' || stage === 'stretch'
        ? 'advanced'
        : stat.masteryPct >= 60
          ? 'intermediate'
          : sortedQuiz?.difficulty || 'beginner';

    const quizCount = matchingQuizzes.length;
    const subtopicPreview =
      keySubtopics.length > 0
        ? ` Covers ${keySubtopics.slice(0, 3).join(', ')}.`
        : '';
    const summary =
      quizCount > 0
        ? `${category} includes ${quizCount} ${quizCount === 1 ? 'assessment' : 'assessments'}${questionCount > 0 ? ` (${questionCount} vetted questions)` : ''}.${subtopicPreview} ${rationale}`
        : `${category} curriculum track. ${rationale}`;

    return {
      category,
      masteryPct: stat.masteryPct,
      attempts: stat.attempts,
      stage,
      recommendedQuizId: sortedQuiz?.id ?? null,
      recommendedQuizTitle: sortedQuiz?.title ?? null,
      rationale,
      quizCount,
      questionCount,
      recommendedDifficulty,
      keySubtopics,
      summary,
    };
  });

  const stageOrder: Record<LearningPathStep['stage'], number> = {
    active_focus: 0,
    next_up: 1,
    stretch: 2,
    mastered: 3,
  };

  entries.sort((a, b) => {
    if (stageOrder[a.stage] !== stageOrder[b.stage]) {
      return stageOrder[a.stage] - stageOrder[b.stage];
    }
    return a.masteryPct - b.masteryPct || a.category.localeCompare(b.category);
  });

  return entries.map((entry, idx) => ({
    stepNumber: idx + 1,
    ...entry,
  }));
}

export interface RecommendedFeedQuiz {
  quiz: QuizRecord;
  reason: string;
  priorityScore: number;
  isNew: boolean;
}

export function recommendLearningFeedQuizzes(params: {
  quizzes: QuizRecord[];
  weakTopics: Array<{ topic: string; masteryPct: number }>;
  categoryMastery: Array<{ category: string; masteryPct: number; attempts: number }>;
  completedQuizIds: string[];
  trendDeltaPct?: number;
  limit?: number;
}): RecommendedFeedQuiz[] {
  const {
    quizzes,
    weakTopics,
    categoryMastery,
    completedQuizIds,
    trendDeltaPct = 0,
    limit = 3,
  } = params;
  const completedSet = new Set(completedQuizIds);
  const categoryMasteryMap = new Map(
    categoryMastery.map((c) => [c.category.toLowerCase(), c]),
  );
  const weakTopicMap = new Map(
    weakTopics.map((w) => [w.topic.toLowerCase(), w]),
  );
  const weakTopicNames = Array.from(weakTopicMap.keys());

  const scored: RecommendedFeedQuiz[] = quizzes.map((quiz) => {
    const isNew = !completedSet.has(quiz.id);
    let score = 10;
    let reason = `Expand mastery in ${quiz.category} (${quiz.difficulty}) with fresh practice.`;

    const hay = `${quiz.title} ${quiz.description} ${quiz.category} ${quiz.tags.join(' ')}`.toLowerCase();
    const matchedTopicKey = weakTopicNames.find((t) => hay.includes(t));
    const catStat = categoryMasteryMap.get(quiz.category.toLowerCase());

    if (matchedTopicKey) {
      const topicStat = weakTopicMap.get(matchedTopicKey);
      const gapBoost = Math.max(0, Math.round((80 - (topicStat?.masteryPct ?? 50)) * 0.4));
      score += 48 + gapBoost;
      reason = `Targets your "${topicStat?.topic ?? matchedTopicKey}" knowledge gap (${topicStat?.masteryPct ?? 0}% mastery).`;
    } else if (catStat && catStat.attempts > 0 && catStat.masteryPct < 75) {
      score += 36 + Math.max(0, Math.round((75 - catStat.masteryPct) * 0.3));
      reason =
        trendDeltaPct < 0
          ? `Counteracts recent ${Math.abs(trendDeltaPct)}% dip by reinforcing ${quiz.category} (${catStat.masteryPct}% mastery).`
          : `Strengthens ${quiz.category} where mastery is ${catStat.masteryPct}% (<75% target).`;
    } else if (!catStat || catStat.attempts === 0) {
      score += 22;
      reason = `Unexplored ${quiz.category} assessment to broaden your curriculum baseline.`;
    } else if (trendDeltaPct > 0 && quiz.difficulty === 'advanced') {
      score += 18;
      reason = `Builds on your +${trendDeltaPct}% upward mastery trend with an advanced ${quiz.category} challenge.`;
    }

    if ((quiz.avgRating ?? 0) >= 4) {
      score += 5;
    }

    return { quiz, reason, priorityScore: score, isNew };
  });

  const sorter = (a: RecommendedFeedQuiz, b: RecommendedFeedQuiz) =>
    b.priorityScore - a.priorityScore || a.quiz.title.localeCompare(b.quiz.title);

  const unseen = scored.filter((item) => item.isNew).sort(sorter);
  const completed = scored.filter((item) => !item.isNew).sort(sorter);

  return [...unseen, ...completed].slice(0, limit);
}
