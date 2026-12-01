export type RetentionUrgency = 'due_now' | 'review_soon' | 'stable';

export interface RetentionDecayInput {
  accuracyPct: number;
  daysSinceLastPractice: number;
  repeatMistakeCount?: number;
}

export interface RetentionDecayResult {
  retentionPct: number;
  halfLifeDays: number;
  urgency: RetentionUrgency;
}

export interface MemoryRetentionProfileInput {
  masteryHistory: Array<{
    topic?: string;
    category?: string;
    quizTitle?: string;
    percentage: number;
    recordedAt: string;
  }>;
  misconceptions: Array<{
    id: string;
    topic: string;
    content: string;
    occurrenceCount?: number;
    lastReviewedAt?: string | null;
    updatedAt: string;
  }>;
  referenceDateIso?: string;
}

export interface MemoryRevisionRecommendation {
  memoryId: string;
  topic: string;
  retentionPct: number;
  urgency: RetentionUrgency;
  occurrenceCount: number;
  lastReviewedAt: string | null;
  actionText: string;
}

export interface MemoryRetentionProfile {
  overallRetentionPct: number;
  estimatedHalfLifeDays: number;
  dueForReviewCount: number;
  recommendations: MemoryRevisionRecommendation[];
}

export function computeRetentionDecay(input: RetentionDecayInput): RetentionDecayResult {
  const accuracy = Math.max(0, Math.min(100, Number(input.accuracyPct) || 0));
  const days = Math.max(0, Number(input.daysSinceLastPractice) || 0);
  const repeatPenalty = Math.max(0, (Number(input.repeatMistakeCount) || 1) - 1);

  // Base Ebbinghaus half-life ranges from ~2.5 days on low accuracy up to ~21 days on mastery,
  // shortened when the learner keeps repeating the same misconception.
  const baseHalfLife = 2.5 + (accuracy / 100) * 18.5;
  const halfLifeDays = Number(
    Math.max(1.2, baseHalfLife * Math.pow(0.75, Math.min(5, repeatPenalty))).toFixed(1)
  );

  const rawRetention = 100 * Math.exp((-Math.LN2 * days) / halfLifeDays);
  // Modulate by initial mastery ceiling so low initial mastery doesn't claim 100% long-term stability
  const masteryFactor = 0.55 + 0.45 * (accuracy / 100);
  const retentionPct = Math.round(Math.max(5, Math.min(100, rawRetention * masteryFactor)));

  let urgency: RetentionUrgency = 'stable';
  if (retentionPct < 55 || repeatPenalty >= 2) {
    urgency = 'due_now';
  } else if (retentionPct < 78 || repeatPenalty >= 1) {
    urgency = 'review_soon';
  }

  return {
    retentionPct,
    halfLifeDays,
    urgency,
  };
}

export function analyzeMemoryRetentionProfile(input: MemoryRetentionProfileInput): MemoryRetentionProfile {
  const nowMs = input.referenceDateIso ? new Date(input.referenceDateIso).getTime() : Date.now();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();

  const history = [...(input.masteryHistory || [])].sort(
    (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
  );

  const avgAccuracy =
    history.length > 0
      ? history.reduce((sum, item) => sum + Math.max(0, Math.min(100, Number(item.percentage) || 0)), 0) /
        history.length
      : 72;

  const latestRecordedMs = history[0] ? new Date(history[0].recordedAt).getTime() : safeNowMs;
  const baselineDaysSince = Number.isFinite(latestRecordedMs)
    ? Math.max(0, (safeNowMs - latestRecordedMs) / (1000 * 60 * 60 * 24))
    : 0;

  const baselineDecay = computeRetentionDecay({
    accuracyPct: avgAccuracy,
    daysSinceLastPractice: baselineDaysSince,
    repeatMistakeCount: 1,
  });

  const urgencyWeight: Record<RetentionUrgency, number> = {
    due_now: 3,
    review_soon: 2,
    stable: 1,
  };

  const recommendations: MemoryRevisionRecommendation[] = (input.misconceptions || []).map((m) => {
    const occurrenceCount = Math.max(1, Number(m.occurrenceCount) || 1);
    const referenceStr = m.lastReviewedAt || m.updatedAt;
    const refMs = new Date(referenceStr).getTime();
    const daysSince = Number.isFinite(refMs)
      ? Math.max(0, (safeNowMs - refMs) / (1000 * 60 * 60 * 24))
      : 1;

    // If explicitly reviewed recently without new mistakes, boost effective accuracy estimate
    const recentlyReviewed =
      Boolean(m.lastReviewedAt) &&
      new Date(m.lastReviewedAt as string).getTime() >= new Date(m.updatedAt).getTime() - 1000;
    const topicAccuracy = recentlyReviewed ? Math.max(76, avgAccuracy) : Math.max(35, avgAccuracy - occurrenceCount * 9);

    const decay = computeRetentionDecay({
      accuracyPct: topicAccuracy,
      daysSinceLastPractice: daysSince,
      repeatMistakeCount: recentlyReviewed ? 1 : occurrenceCount,
    });

    const urgency: RetentionUrgency =
      recentlyReviewed && decay.retentionPct >= 72 ? 'stable' : decay.urgency;

    const actionText =
      urgency === 'due_now'
        ? occurrenceCount > 1
          ? `Repeated ${occurrenceCount}x — run targeted drill & review key concepts now.`
          : 'Retention is dropping below 55% — complete a quick 5-minute refresher.'
        : urgency === 'review_soon'
          ? 'Schedule a spaced-repetition check within the next 48 hours.'
          : 'Retention is solid; keep periodic spacing active.';

    return {
      memoryId: m.id,
      topic: m.topic,
      retentionPct: decay.retentionPct,
      urgency,
      occurrenceCount,
      lastReviewedAt: m.lastReviewedAt ?? null,
      actionText,
    };
  });

  recommendations.sort((a, b) => {
    const uDiff = urgencyWeight[b.urgency] - urgencyWeight[a.urgency];
    if (uDiff !== 0) return uDiff;
    if (b.occurrenceCount !== a.occurrenceCount) return b.occurrenceCount - a.occurrenceCount;
    return a.retentionPct - b.retentionPct;
  });

  const dueForReviewCount = recommendations.filter((r) => r.urgency !== 'stable').length;
  const overallRetentionPct =
    recommendations.length > 0
      ? Math.round(
          (baselineDecay.retentionPct +
            recommendations.reduce((sum, r) => sum + r.retentionPct, 0) / recommendations.length) /
            2
        )
      : baselineDecay.retentionPct;

  const estimatedHalfLifeDays =
    recommendations.length > 0
      ? Number(
          Math.max(
            1.5,
            baselineDecay.halfLifeDays - Math.min(4, dueForReviewCount * 0.6)
          ).toFixed(1)
        )
      : baselineDecay.halfLifeDays;

  return {
    overallRetentionPct,
    estimatedHalfLifeDays,
    dueForReviewCount,
    recommendations,
  };
}
