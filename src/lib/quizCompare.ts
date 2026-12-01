import type { DifficultyLevel, QuizRecord } from '../types/quiz';

const DIFFICULTY_RANK: Record<DifficultyLevel, number> = {
  beginner: 1,
  intermediate: 2,
  advanced: 3,
};

export function toggleCompareQuizSelection(currentIds: string[], quizId: string): string[] {
  if (currentIds.includes(quizId)) {
    return currentIds.filter((id) => id !== quizId);
  }
  if (currentIds.length >= 2) {
    return [currentIds[1], quizId];
  }
  return [...currentIds, quizId];
}

export interface QuizComparisonColumn {
  quiz: QuizRecord;
  difficultyLabel: string;
  difficultyRank: number;
  perceivedDifficultyLabel: string;
  questionCount: number;
  passingScorePct: number;
  avgMasteryScorePct: number | null;
  masteryDeltaFromPass: number | null;
  durationMinutes: number;
  effectiveMinutes: number;
  minutesPerQuestion: number | null;
  attemptCount: number;
  ratingLabel: string;
}

export interface QuizComparisonSummary {
  left: QuizComparisonColumn;
  right: QuizComparisonColumn;
  difficultyVerdict: string;
  questionCountVerdict: string;
  masteryVerdict: string;
  recommendationSummary: string;
  recommendedStarterQuizId: string;
  recommendedDeepDiveQuizId: string;
}

function buildColumn(quiz: QuizRecord): QuizComparisonColumn {
  const rank = DIFFICULTY_RANK[quiz.difficulty] ?? 2;
  const difficultyLabel =
    quiz.difficulty.charAt(0).toUpperCase() + quiz.difficulty.slice(1);
  const questionCount = Math.max(0, Number(quiz.questionCount ?? 0));
  const passingScorePct = Math.max(0, Math.min(100, Number(quiz.passingScore ?? 60)));
  const avgMasteryScorePct =
    typeof quiz.avgScore === 'number' && Number.isFinite(quiz.avgScore)
      ? Math.round(quiz.avgScore * 10) / 10
      : null;
  const masteryDeltaFromPass =
    avgMasteryScorePct !== null
      ? Math.round((avgMasteryScorePct - passingScorePct) * 10) / 10
      : null;
  const durationMinutes = Math.max(1, Number(quiz.durationMinutes ?? 15));
  const effectiveMinutes = quiz.extendedTime
    ? Math.round(durationMinutes * 1.5)
    : durationMinutes;
  const minutesPerQuestion =
    questionCount > 0
      ? Math.round((effectiveMinutes / questionCount) * 10) / 10
      : null;

  const perceivedDifficultyLabel =
    typeof quiz.avgPerceivedDifficulty === 'number' && Number.isFinite(quiz.avgPerceivedDifficulty)
      ? `${quiz.avgPerceivedDifficulty}/5 (${quiz.perceivedDifficultyCount ?? 0})`
      : 'Unrated';

  const ratingLabel =
    typeof quiz.avgRating === 'number' && Number.isFinite(quiz.avgRating)
      ? `${quiz.avgRating}/5 (${quiz.ratingCount ?? 0})`
      : 'No ratings yet';

  return {
    quiz,
    difficultyLabel,
    difficultyRank: rank,
    perceivedDifficultyLabel,
    questionCount,
    passingScorePct,
    avgMasteryScorePct,
    masteryDeltaFromPass,
    durationMinutes,
    effectiveMinutes,
    minutesPerQuestion,
    attemptCount: Math.max(0, Number(quiz.attemptCount ?? 0)),
    ratingLabel,
  };
}

export function buildQuizComparison(quizA: QuizRecord, quizB: QuizRecord): QuizComparisonSummary {
  const left = buildColumn(quizA);
  const right = buildColumn(quizB);

  let difficultyVerdict = 'Both assessments share the same official difficulty tier.';
  if (left.difficultyRank < right.difficultyRank) {
    difficultyVerdict = `${quizA.title} (${left.difficultyLabel}) is more approachable than ${quizB.title} (${right.difficultyLabel}).`;
  } else if (right.difficultyRank < left.difficultyRank) {
    difficultyVerdict = `${quizB.title} (${right.difficultyLabel}) is more approachable than ${quizA.title} (${left.difficultyLabel}).`;
  }

  let questionCountVerdict = `Both assessments contain ${left.questionCount} questions.`;
  if (left.questionCount !== right.questionCount) {
    const diff = Math.abs(left.questionCount - right.questionCount);
    const longer = left.questionCount > right.questionCount ? quizA.title : quizB.title;
    questionCountVerdict = `${longer} covers ${diff} more question${diff === 1 ? '' : 's'} for broader topic depth.`;
  }

  let masteryVerdict = `Both require ${left.passingScorePct}% passing mastery.`;
  if (left.passingScorePct !== right.passingScorePct) {
    const stricter = left.passingScorePct > right.passingScorePct ? left : right;
    const gentler = left.passingScorePct > right.passingScorePct ? right : left;
    masteryVerdict = `${stricter.quiz.title} requires a stricter ${stricter.passingScorePct}% passing mastery compared to ${gentler.passingScorePct}% on ${gentler.quiz.title}.`;
  }

  // Score each quiz for "approachable starter" vs "deeper rigor"
  const scoreRigor = (col: QuizComparisonColumn) =>
    col.difficultyRank * 30 + col.passingScorePct * 0.6 + col.questionCount * 1.2;

  const leftRigor = scoreRigor(left);
  const rightRigor = scoreRigor(right);

  const recommendedStarterQuizId = leftRigor <= rightRigor ? quizA.id : quizB.id;
  const recommendedDeepDiveQuizId = leftRigor > rightRigor ? quizA.id : quizB.id;
  const starterTitle = leftRigor <= rightRigor ? quizA.title : quizB.title;
  const deepTitle = leftRigor > rightRigor ? quizA.title : quizB.title;

  const recommendationSummary =
    recommendedStarterQuizId === recommendedDeepDiveQuizId
      ? `${quizA.title} and ${quizB.title} offer balanced challenge—choose based on your preferred topic (${quizA.category} vs ${quizB.category}).`
      : `Choose ${starterTitle} for a faster, more approachable warm-up, or ${deepTitle} for higher mastery rigor and deeper assessment coverage.`;

  return {
    left,
    right,
    difficultyVerdict,
    questionCountVerdict,
    masteryVerdict,
    recommendationSummary,
    recommendedStarterQuizId,
    recommendedDeepDiveQuizId,
  };
}
