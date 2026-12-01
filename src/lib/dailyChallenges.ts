export interface DailyQuizCandidate {
  id: string;
  title: string;
  category: string;
  difficulty: string;
  durationMinutes: number;
  questionCount?: number;
}

export interface DailyChallengeQuizItem {
  quizId: string;
  title: string;
  category: string;
  difficulty: string;
  durationMinutes: number;
  questionCount: number;
  completedToday: boolean;
}

export interface DailyChallengeSummary {
  dateIso: string;
  quizzes: DailyChallengeQuizItem[];
  completedCount: number;
  targetCount: number;
  allCompleted: boolean;
  perQuizBonusXp: number;
  completionBonusXp: number;
  totalPotentialBonusXp: number;
  bonusAwardedXp: number;
}

export const DAILY_CHALLENGE_PER_QUIZ_XP = 25;
export const DAILY_CHALLENGE_TRIO_BONUS_XP = 150;

function deterministicHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministically picks up to 3 specific daily quizzes for a given UTC date (YYYY-MM-DD),
 * encouraging diverse categories while guaranteeing identical picks across server and client.
 */
export function selectDailyChallengeQuizzes<T extends DailyQuizCandidate>(
  quizzes: T[],
  dateIso: string,
): T[] {
  if (quizzes.length <= 3) return [...quizzes];

  const scored = [...quizzes].sort((a, b) => {
    const ha = deterministicHash(`${dateIso}:${a.id}`);
    const hb = deterministicHash(`${dateIso}:${b.id}`);
    if (ha !== hb) return ha - hb;
    return a.id.localeCompare(b.id);
  });

  const picked: T[] = [];
  const usedCategories = new Set<string>();

  for (const q of scored) {
    if (picked.length >= 3) break;
    if (!usedCategories.has(q.category)) {
      picked.push(q);
      usedCategories.add(q.category);
    }
  }

  for (const q of scored) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === q.id)) {
      picked.push(q);
    }
  }

  return picked;
}

export function evaluateDailyChallengeStatus(params: {
  dailyQuizzes: DailyQuizCandidate[];
  completedQuizIdsToday: string[];
  dateIso: string;
  bonusAwardedXp?: number;
}): DailyChallengeSummary {
  const completedSet = new Set(params.completedQuizIdsToday);
  const items: DailyChallengeQuizItem[] = params.dailyQuizzes.map((q) => ({
    quizId: q.id,
    title: q.title,
    category: q.category,
    difficulty: q.difficulty,
    durationMinutes: q.durationMinutes,
    questionCount: Number(q.questionCount ?? 0),
    completedToday: completedSet.has(q.id),
  }));

  const targetCount = items.length;
  const completedCount = items.filter((i) => i.completedToday).length;
  const allCompleted = targetCount > 0 && completedCount >= targetCount;
  const totalPotentialBonusXp =
    targetCount * DAILY_CHALLENGE_PER_QUIZ_XP + (targetCount >= 3 ? DAILY_CHALLENGE_TRIO_BONUS_XP : 0);

  const computedEarned =
    completedCount * DAILY_CHALLENGE_PER_QUIZ_XP +
    (allCompleted && targetCount >= 3 ? DAILY_CHALLENGE_TRIO_BONUS_XP : 0);

  return {
    dateIso: params.dateIso,
    quizzes: items,
    completedCount,
    targetCount,
    allCompleted,
    perQuizBonusXp: DAILY_CHALLENGE_PER_QUIZ_XP,
    completionBonusXp: targetCount >= 3 ? DAILY_CHALLENGE_TRIO_BONUS_XP : 0,
    totalPotentialBonusXp,
    bonusAwardedXp:
      typeof params.bonusAwardedXp === 'number' ? params.bonusAwardedXp : computedEarned,
  };
}
