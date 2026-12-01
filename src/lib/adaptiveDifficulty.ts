import type { DifficultyLevel, QuestionRecord } from '../types/quiz';

export interface IntelligencePerformanceProfile {
  completedCount: number;
  overallAccuracy: number;
  topicMastery: Array<{ topic: string; masteryPct: number; attempts: number }>;
  strongTopics: Array<{ topic: string; masteryPct: number }>;
  weakTopics: Array<{ topic: string; masteryPct: number }>;
}

export interface AdaptiveBaselineState {
  baselineTheta: number;
  targetDifficulty: DifficultyLevel;
  baselineAccuracy: number;
  completedAttempts: number;
  topicThetaMap: Record<string, number>;
  weakTopics: string[];
  strongTopics: string[];
  baselineRationale: string;
}

export interface SessionEvaluationSignal {
  topic: string;
  difficulty: DifficultyLevel;
  isCorrect: boolean;
}

export interface AdaptiveSelectionResult {
  nextQuestionId: string | null;
  estimatedTheta: number;
  targetDifficulty: DifficultyLevel;
  rationale: string;
  answeredCount: number;
  remainingCount: number;
}

export function clampTheta(theta: number): number {
  if (!Number.isFinite(theta)) return 0;
  return Math.round(Math.max(-2, Math.min(2, theta)) * 100) / 100;
}

export function difficultyToTheta(difficulty: DifficultyLevel): number {
  switch (difficulty) {
    case 'beginner':
      return -1.0;
    case 'advanced':
      return 1.1;
    case 'intermediate':
    default:
      return 0.0;
  }
}

export function thetaToDifficulty(theta: number): DifficultyLevel {
  if (theta < -0.45) return 'beginner';
  if (theta > 0.65) return 'advanced';
  return 'intermediate';
}

export function computeBaselineAdaptiveState(
  profile: IntelligencePerformanceProfile | null | undefined,
): AdaptiveBaselineState {
  if (!profile || profile.completedCount <= 0) {
    return {
      baselineTheta: 0,
      targetDifficulty: 'intermediate',
      baselineAccuracy: 0,
      completedAttempts: 0,
      topicThetaMap: {},
      weakTopics: [],
      strongTopics: [],
      baselineRationale:
        'No prior completed assessments in Intelligence Hub — starting at Intermediate baseline (θ=0.00).',
    };
  }

  const baselineAccuracy = Math.max(0, Math.min(100, Number(profile.overallAccuracy) || 0));
  const baselineTheta = clampTheta((baselineAccuracy - 55) / 25);
  const targetDifficulty = thetaToDifficulty(baselineTheta);

  const topicThetaMap: Record<string, number> = {};
  for (const tm of profile.topicMastery || []) {
    const mastery = Math.max(0, Math.min(100, Number(tm.masteryPct) || 0));
    topicThetaMap[tm.topic] = clampTheta((mastery - 55) / 25);
  }

  const weakTopics = (profile.weakTopics || []).map((w) => w.topic);
  const strongTopics = (profile.strongTopics || []).map((s) => s.topic);

  const tierLabel = targetDifficulty.charAt(0).toUpperCase() + targetDifficulty.slice(1);
  const weakHint = weakTopics.length > 0 ? ` Prioritizing gap reinforcement in ${weakTopics.slice(0, 2).join(', ')}.` : '';

  return {
    baselineTheta,
    targetDifficulty,
    baselineAccuracy,
    completedAttempts: profile.completedCount,
    topicThetaMap,
    weakTopics,
    strongTopics,
    baselineRationale: `Calibrated from ${profile.completedCount} Intelligence Hub assessment${
      profile.completedCount === 1 ? '' : 's'
    } (${baselineAccuracy}% mastery) to ${tierLabel} tier (θ=${baselineTheta.toFixed(2)}).${weakHint}`,
  };
}

export function computeSessionAdjustedTheta(
  baselineTheta: number,
  sessionSignals: SessionEvaluationSignal[],
): number {
  let theta = clampTheta(baselineTheta);
  for (const sig of sessionSignals) {
    if (sig.isCorrect) {
      const gain =
        sig.difficulty === 'advanced' ? 0.42 : sig.difficulty === 'intermediate' ? 0.32 : 0.24;
      theta = clampTheta(theta + gain);
    } else {
      const drop =
        sig.difficulty === 'beginner' ? 0.44 : sig.difficulty === 'intermediate' ? 0.34 : 0.24;
      theta = clampTheta(theta - drop);
    }
  }
  return theta;
}

export function selectAdaptiveNextQuestion(
  questions: QuestionRecord[],
  answeredIds: Set<string>,
  baseline: AdaptiveBaselineState,
  sessionSignals: SessionEvaluationSignal[],
  currentQuestionId?: string | null,
  hideDirectionalHint = false,
): AdaptiveSelectionResult {
  const estimatedTheta = computeSessionAdjustedTheta(baseline.baselineTheta, sessionSignals);
  const targetDifficulty = thetaToDifficulty(estimatedTheta);

  const unanswered = questions.filter((q) => !answeredIds.has(q.id));
  const candidates =
    unanswered.filter((q) => q.id !== currentQuestionId).length > 0
      ? unanswered.filter((q) => q.id !== currentQuestionId)
      : unanswered;

  if (candidates.length === 0) {
    return {
      nextQuestionId: null,
      estimatedTheta,
      targetDifficulty,
      rationale: `All ${questions.length} items answered (calibrated θ=${estimatedTheta.toFixed(2)}). Ready for final review.`,
      answeredCount: answeredIds.size,
      remainingCount: 0,
    };
  }

  let bestQuestion = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;

  for (const q of candidates) {
    const topicPrior = baseline.topicThetaMap[q.topic];
    const effectiveTheta =
      topicPrior !== undefined ? estimatedTheta * 0.68 + topicPrior * 0.32 : estimatedTheta;
    const itemTheta = difficultyToTheta(q.difficulty);
    let distance = Math.abs(effectiveTheta - itemTheta);

    // Slight priority bonus for weak topics identified in Intelligence Hub
    if (topicPrior !== undefined && topicPrior < -0.2) {
      distance -= 0.16;
    }

    if (distance < bestScore) {
      bestScore = distance;
      bestQuestion = q;
    }
  }

  const tierLabel = targetDifficulty.charAt(0).toUpperCase() + targetDifficulty.slice(1);
  const pickedTierLabel =
    bestQuestion.difficulty.charAt(0).toUpperCase() + bestQuestion.difficulty.slice(1);
  const shiftDelta = Math.round((estimatedTheta - baseline.baselineTheta) * 100) / 100;
  const shiftNote = hideDirectionalHint
    ? 'live session calibration'
    : sessionSignals.length === 0
      ? 'initial calibration'
      : shiftDelta > 0
        ? `stepped up +${shiftDelta.toFixed(2)}θ in session`
        : shiftDelta < 0
          ? `remediated ${shiftDelta.toFixed(2)}θ in session`
          : 'holding steady in session';

  const topicPrior = baseline.topicThetaMap[bestQuestion.topic];
  const topicNote =
    topicPrior !== undefined && topicPrior < -0.2
      ? ` Targeting weak topic "${bestQuestion.topic}".`
      : '';

  return {
    nextQuestionId: bestQuestion.id,
    estimatedTheta,
    targetDifficulty,
    rationale: `Target ${tierLabel} · Selected ${pickedTierLabel} item in ${bestQuestion.topic} (θ=${estimatedTheta.toFixed(2)}, ${shiftNote}).${topicNote}`,
    answeredCount: answeredIds.size,
    remainingCount: unanswered.length,
  };
}
