import type {
  AiDraftValidation,
  AttemptAnalysis,
  AttemptSummary,
  ConfidenceCalibrationSummary,
  ConfidenceLevel,
  ConfidenceMap,
  DifficultyBreakdown,
  DifficultyLevel,
  QuestionEvaluation,
  QuestionRecord,
  SubmittedResponseMap,
  TopicBreakdown,
} from '../types/quiz';

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isEmptyAnswer(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

export function evaluateQuestionResponse(
  question: Pick<
    QuestionRecord,
    'id' | 'type' | 'correctAnswer' | 'marks' | 'negativeMarks' | 'partialCredit' | 'topic' | 'difficulty'
  >,
  submitted: unknown,
  quizNegativeMarking: boolean,
  quizPartialCredit: boolean,
): QuestionEvaluation {
  const maxMarks = Math.max(0.5, Number(question.marks) || 1);
  const allowPartial = Boolean(question.partialCredit || quizPartialCredit);
  const penalty = quizNegativeMarking ? Math.max(0, Number(question.negativeMarks) || 0) : 0;

  if (isEmptyAnswer(submitted)) {
    return {
      questionId: question.id,
      isAnswered: false,
      isCorrect: false,
      isPartial: false,
      earnedMarks: 0,
      maxMarks,
      topic: question.topic || 'General',
      difficulty: question.difficulty || 'intermediate',
    };
  }

  let isCorrect = false;
  let isPartial = false;
  let earnedMarks = 0;

  switch (question.type) {
    case 'multiple_choice':
    case 'true_false':
    case 'image_based':
    case 'audio_based':
    case 'video_based':
    case 'scenario': {
      isCorrect = normalizeText(submitted) === normalizeText(question.correctAnswer);
      earnedMarks = isCorrect ? maxMarks : -penalty;
      break;
    }

    case 'multiple_select': {
      const expected = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(normalizeText).filter(Boolean)
        : [normalizeText(question.correctAnswer)].filter(Boolean);
      const actual = Array.isArray(submitted)
        ? Array.from(new Set(submitted.map(normalizeText).filter(Boolean)))
        : [];
      const expectedSet = new Set(expected);
      const actualSet = new Set(actual);

      const hits = actual.filter((a) => expectedSet.has(a)).length;
      const wrong = actual.filter((a) => !expectedSet.has(a)).length;

      if (hits === expectedSet.size && wrong === 0 && actualSet.size === expectedSet.size) {
        isCorrect = true;
        earnedMarks = maxMarks;
      } else if (allowPartial && expectedSet.size > 0 && hits > 0) {
        const netRatio = Math.max(0, (hits - wrong) / expectedSet.size);
        if (netRatio > 0) {
          isPartial = true;
          earnedMarks = Math.round(maxMarks * netRatio * 100) / 100;
        } else {
          earnedMarks = -penalty;
        }
      } else {
        earnedMarks = -penalty;
      }
      break;
    }

    case 'numeric': {
      const expectedObj =
        typeof question.correctAnswer === 'object' && question.correctAnswer !== null
          ? (question.correctAnswer as { value: number; tolerance?: number })
          : { value: Number(question.correctAnswer), tolerance: 0.01 };
      const parsed = Number(submitted);
      const tol = Math.max(0, Number(expectedObj.tolerance ?? 0.01));
      if (!Number.isNaN(parsed) && !Number.isNaN(expectedObj.value)) {
        isCorrect = Math.abs(parsed - expectedObj.value) <= tol;
      }
      earnedMarks = isCorrect ? maxMarks : -penalty;
      break;
    }

    case 'ordering': {
      const expected = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(normalizeText)
        : [];
      const actual = Array.isArray(submitted) ? submitted.map(normalizeText) : [];
      if (expected.length > 0 && actual.length === expected.length) {
        const exactPositions = expected.filter((item, idx) => item === actual[idx]).length;
        if (exactPositions === expected.length) {
          isCorrect = true;
          earnedMarks = maxMarks;
        } else if (allowPartial && exactPositions > 0) {
          isPartial = true;
          earnedMarks = Math.round(maxMarks * (exactPositions / expected.length) * 100) / 100;
        } else {
          earnedMarks = -penalty;
        }
      } else {
        earnedMarks = -penalty;
      }
      break;
    }

    case 'matching': {
      const expected =
        typeof question.correctAnswer === 'object' && question.correctAnswer !== null
          ? (question.correctAnswer as Record<string, string>)
          : {};
      const actual =
        typeof submitted === 'object' && submitted !== null
          ? (submitted as Record<string, string>)
          : {};
      const keys = Object.keys(expected);
      if (keys.length > 0) {
        const matched = keys.filter((k) => normalizeText(actual[k]) === normalizeText(expected[k])).length;
        if (matched === keys.length) {
          isCorrect = true;
          earnedMarks = maxMarks;
        } else if (allowPartial && matched > 0) {
          isPartial = true;
          earnedMarks = Math.round(maxMarks * (matched / keys.length) * 100) / 100;
        } else {
          earnedMarks = -penalty;
        }
      }
      break;
    }

    case 'fill_blank':
    case 'short_answer':
    case 'formula':
    case 'code_output': {
      const candidates = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(normalizeText)
        : [normalizeText(question.correctAnswer)];
      const normSub = normalizeText(submitted);
      isCorrect = candidates.some((c) => c.length > 0 && c === normSub);
      earnedMarks = isCorrect ? maxMarks : -penalty;
      break;
    }

    case 'long_answer': {
      // Long answers look for keyword coverage when an array of key terms is supplied, or non-empty rubric match
      const keywords = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(normalizeText).filter(Boolean)
        : String(question.correctAnswer ?? '')
            .split(',')
            .map(normalizeText)
            .filter(Boolean);
      const normSub = normalizeText(submitted);
      if (keywords.length === 0) {
        isCorrect = normSub.length >= 20;
        earnedMarks = isCorrect ? maxMarks : 0;
      } else {
        const matched = keywords.filter((kw) => normSub.includes(kw)).length;
        if (matched === keywords.length) {
          isCorrect = true;
          earnedMarks = maxMarks;
        } else if (matched > 0) {
          isPartial = true;
          earnedMarks = Math.round(maxMarks * (matched / keywords.length) * 100) / 100;
        } else {
          earnedMarks = 0;
        }
      }
      break;
    }
  }

  return {
    questionId: question.id,
    isAnswered: true,
    isCorrect,
    isPartial,
    earnedMarks: Math.round(earnedMarks * 100) / 100,
    maxMarks,
    topic: question.topic || 'General',
    difficulty: question.difficulty || 'intermediate',
  };
}

export function computeConfidenceCalibration(
  evaluations: QuestionEvaluation[],
  confidenceMap?: ConfidenceMap | null,
): ConfidenceCalibrationSummary | null {
  if (!confidenceMap || typeof confidenceMap !== 'object') return null;

  const buckets: Record<ConfidenceLevel, { total: number; correct: number }> = {
    high: { total: 0, correct: 0 },
    medium: { total: 0, correct: 0 },
    low: { total: 0, correct: 0 },
  };
  let overconfidentMissCount = 0;
  let underconfidentHitCount = 0;
  let brierPenaltySum = 0;

  for (const ev of evaluations) {
    if (!ev.isAnswered) continue;
    const conf = confidenceMap[ev.questionId];
    if (conf !== 'low' && conf !== 'medium' && conf !== 'high') continue;
    buckets[conf].total += 1;
    if (ev.isCorrect) buckets[conf].correct += 1;

    if (conf === 'high' && !ev.isCorrect) overconfidentMissCount += 1;
    if (conf === 'low' && ev.isCorrect) underconfidentHitCount += 1;

    const p = conf === 'high' ? 0.9 : conf === 'medium' ? 0.6 : 0.25;
    const y = ev.isCorrect ? 1 : 0;
    brierPenaltySum += (p - y) * (p - y);
  }

  const totalRated = buckets.high.total + buckets.medium.total + buckets.low.total;
  if (totalRated === 0) return null;

  const pctOrNull = (b: { total: number; correct: number }) =>
    b.total > 0 ? Math.round((b.correct / b.total) * 100) : null;

  const avgBrier = brierPenaltySum / totalRated;
  const calibrationScore = Math.max(0, Math.min(100, Math.round((1 - avgBrier) * 100)));

  let summary = `Confidence rated on ${totalRated} answered question${totalRated === 1 ? '' : 's'} (calibration index ${calibrationScore}/100).`;
  if (overconfidentMissCount > 0) {
    summary = `${overconfidentMissCount} high-confidence miss${overconfidentMissCount === 1 ? '' : 'es'} detected — prioritize targeted review on blind-spot items.`;
  } else if (underconfidentHitCount > 0) {
    summary = `${underconfidentHitCount} low-confidence hit${underconfidentHitCount === 1 ? '' : 's'} — your mastery exceeds your self-estimate.`;
  }

  return {
    answeredWithConfidenceCount: totalRated,
    highConfidenceCount: buckets.high.total,
    highConfidenceAccuracyPct: pctOrNull(buckets.high),
    mediumConfidenceCount: buckets.medium.total,
    mediumConfidenceAccuracyPct: pctOrNull(buckets.medium),
    lowConfidenceCount: buckets.low.total,
    lowConfidenceAccuracyPct: pctOrNull(buckets.low),
    overconfidentMissCount,
    underconfidentHitCount,
    calibrationScore,
    summary,
  };
}

export function scoreAttempt(
  questions: QuestionRecord[],
  responses: SubmittedResponseMap,
  config: {
    passingScore: number;
    negativeMarking: boolean;
    partialCredit: boolean;
    confidenceMap?: ConfidenceMap;
  },
): AttemptAnalysis {
  const evaluations = questions.map((q) =>
    evaluateQuestionResponse(q, responses[q.id], config.negativeMarking, config.partialCredit),
  );

  const totalMarks =
    Math.round(evaluations.reduce((sum, ev) => sum + ev.maxMarks, 0) * 100) / 100;
  const rawEarned = evaluations.reduce((sum, ev) => sum + ev.earnedMarks, 0);
  const earnedMarks = Math.max(0, Math.round(rawEarned * 100) / 100);
  const percentage =
    totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 1000) / 10 : 0;
  const passed = percentage >= (Number(config.passingScore) || 60);

  const correctCount = evaluations.filter((e) => e.isCorrect).length;
  const unansweredCount = evaluations.filter((e) => !e.isAnswered).length;
  const incorrectCount = evaluations.length - correctCount - unansweredCount;

  const gradeLabel =
    percentage >= 90
      ? 'Distinction'
      : percentage >= 75
        ? 'Merit'
        : passed
          ? 'Pass'
          : 'Needs Review';

  const topicMap = new Map<string, TopicBreakdown>();
  const diffMap = new Map<DifficultyLevel, DifficultyBreakdown>();

  for (const ev of evaluations) {
    const t = topicMap.get(ev.topic) ?? {
      topic: ev.topic,
      earnedMarks: 0,
      totalMarks: 0,
      correctCount: 0,
      questionCount: 0,
      accuracyPct: 0,
    };
    t.earnedMarks += Math.max(0, ev.earnedMarks);
    t.totalMarks += ev.maxMarks;
    t.questionCount += 1;
    if (ev.isCorrect) t.correctCount += 1;
    t.accuracyPct = t.totalMarks > 0 ? Math.round((t.earnedMarks / t.totalMarks) * 100) : 0;
    topicMap.set(ev.topic, t);

    const d = diffMap.get(ev.difficulty) ?? {
      difficulty: ev.difficulty,
      earnedMarks: 0,
      totalMarks: 0,
      correctCount: 0,
      questionCount: 0,
      accuracyPct: 0,
    };
    d.earnedMarks += Math.max(0, ev.earnedMarks);
    d.totalMarks += ev.maxMarks;
    d.questionCount += 1;
    if (ev.isCorrect) d.correctCount += 1;
    d.accuracyPct = d.totalMarks > 0 ? Math.round((d.earnedMarks / d.totalMarks) * 100) : 0;
    diffMap.set(ev.difficulty, d);
  }

  const topicBreakdown = Array.from(topicMap.values());
  const difficultyBreakdown = Array.from(diffMap.values());
  const confidenceCalibration = computeConfidenceCalibration(evaluations, config.confidenceMap);

  const recommendations: string[] = [];
  const weakTopics = topicBreakdown.filter((t) => t.accuracyPct < 65);
  if (weakTopics.length > 0) {
    recommendations.push(
      `Focus revision on ${weakTopics.map((t) => t.topic).join(', ')} where accuracy fell below 65%.`,
    );
  }
  if (confidenceCalibration && confidenceCalibration.overconfidentMissCount > 0) {
    recommendations.push(confidenceCalibration.summary);
  }
  if (unansweredCount > 0) {
    recommendations.push(
      `You left ${unansweredCount} question${unansweredCount > 1 ? 's' : ''} unanswered — practice pacing with timed sprints.`,
    );
  }
  if (passed && percentage >= 90) {
    recommendations.push('Strong command of this material. Advance to higher-difficulty assessments or live multiplayer rounds.');
  } else if (recommendations.length === 0) {
    recommendations.push('Review the explanations for missed items and generate a smart revision quiz to reinforce retention.');
  }

  return {
    totalMarks,
    earnedMarks,
    percentage,
    passed,
    correctCount,
    incorrectCount,
    unansweredCount,
    gradeLabel,
    evaluations,
    topicBreakdown,
    difficultyBreakdown,
    recommendations,
    confidenceCalibration,
  };
}

export function validateAiDraftQuestion(
  draft: Partial<QuestionRecord>,
  existingTitles: string[],
): AiDraftValidation {
  const warnings: string[] = [];
  const title = normalizeText(draft.title);

  if (title.length < 10) {
    warnings.push('Question prompt is too short to be clear.');
  }

  if (isEmptyAnswer(draft.correctAnswer)) {
    warnings.push('Missing a verified correct answer.');
  }

  if (
    draft.type === 'multiple_choice' ||
    draft.type === 'multiple_select' ||
    draft.type === 'true_false'
  ) {
    const opts = draft.options ?? [];
    if (opts.length < 2) {
      warnings.push('Objective question requires at least 2 answer options.');
    }
    const uniqueOpts = new Set(opts.map((o) => normalizeText(o.text)));
    if (uniqueOpts.size < opts.length) {
      warnings.push('Duplicate answer options detected.');
    }
    const optIds = new Set(opts.map((o) => normalizeText(o.id)));
    const optTexts = new Set(opts.map((o) => normalizeText(o.text)));
    const ansList = Array.isArray(draft.correctAnswer)
      ? draft.correctAnswer.map(normalizeText)
      : [normalizeText(draft.correctAnswer)];
    if (
      ansList.some((a) => !optIds.has(a) && !optTexts.has(a))
    ) {
      warnings.push('Correct answer does not match any provided option.');
    }
  }

  if (/\b(all of the above|none of the above)\b/i.test(draft.title ?? '') ||
      (draft.options ?? []).some((o) => /\b(maybe|sometimes both)\b/i.test(o.text))) {
    warnings.push('Potential ambiguity detected in phrasing.');
  }

  let isDuplicate = false;
  const draftWords = new Set(title.split(' ').filter((w) => w.length > 3));
  for (const existing of existingTitles) {
    const normExisting = normalizeText(existing);
    if (!normExisting) continue;
    if (normExisting === title) {
      isDuplicate = true;
      break;
    }
    const exWords = new Set(normExisting.split(' ').filter((w) => w.length > 3));
    if (draftWords.size > 0 && exWords.size > 0) {
      let overlap = 0;
      for (const w of draftWords) {
        if (exWords.has(w)) overlap += 1;
      }
      const union = new Set([...draftWords, ...exWords]).size;
      if (union > 0 && overlap / union >= 0.72) {
        isDuplicate = true;
        break;
      }
    }
  }
  if (isDuplicate) {
    warnings.push('Closely matches an existing question in the bank.');
  }

  const hasFatal =
    title.length < 10 ||
    isEmptyAnswer(draft.correctAnswer) ||
    warnings.some((w) => w.includes('does not match') || w.includes('at least 2'));

  return {
    valid: !hasFatal,
    warnings,
    isDuplicate,
  };
}

export function computeLearningIntelligence(attempts: AttemptSummary[]) {
  const submitted = attempts.filter(
    (a) => (a.status === 'submitted' || a.status === 'expired') && a.analysis,
  );
  const topicTotals = new Map<string, { earned: number; total: number; attempts: number }>();
  const categoryTotals = new Map<
    string,
    { label: string; pctSum: number; earned: number; total: number; attempts: number }
  >();

  let totalTimeSec = 0;
  let totalQuestions = 0;
  const missedQuestionIds: string[] = [];

  for (const attempt of submitted) {
    totalTimeSec += attempt.timeTakenSec || 0;
    const analysis = attempt.analysis!;
    totalQuestions += analysis.evaluations.length;

    const categoryName = (attempt.category || 'General').trim() || 'General';
    const catKey = categoryName.toLowerCase();
    const prevCat = categoryTotals.get(catKey) ?? {
      label: categoryName,
      pctSum: 0,
      earned: 0,
      total: 0,
      attempts: 0,
    };
    prevCat.pctSum += attempt.percentage || 0;
    prevCat.earned += attempt.earnedMarks || 0;
    prevCat.total += attempt.totalMarks || 0;
    prevCat.attempts += 1;
    categoryTotals.set(catKey, prevCat);

    for (const ev of analysis.evaluations) {
      if (!ev.isCorrect) {
        missedQuestionIds.push(ev.questionId);
      }
    }

    for (const tb of analysis.topicBreakdown) {
      const prev = topicTotals.get(tb.topic) ?? { earned: 0, total: 0, attempts: 0 };
      prev.earned += tb.earnedMarks;
      prev.total += tb.totalMarks;
      prev.attempts += 1;
      topicTotals.set(tb.topic, prev);
    }
  }

  const topicMastery = Array.from(topicTotals.entries()).map(([topic, stats]) => ({
    topic,
    masteryPct: stats.total > 0 ? Math.round((stats.earned / stats.total) * 100) : 0,
    attempts: stats.attempts,
  }));

  topicMastery.sort((a, b) => b.masteryPct - a.masteryPct);

  const categoryMastery = Array.from(categoryTotals.values()).map((stats) => ({
    category: stats.label,
    masteryPct:
      stats.total > 0
        ? Math.max(0, Math.min(100, Math.round((stats.earned / stats.total) * 100)))
        : Math.max(0, Math.min(100, Math.round(stats.pctSum / Math.max(1, stats.attempts)))),
    attempts: stats.attempts,
  }));
  categoryMastery.sort((a, b) => b.masteryPct - a.masteryPct || b.attempts - a.attempts);

  const strongTopics = topicMastery.filter((t) => t.masteryPct >= 75);
  const weakTopics = topicMastery.filter((t) => t.masteryPct < 65);
  const avgResponseTimeSec =
    totalQuestions > 0 ? Math.round((totalTimeSec / totalQuestions) * 10) / 10 : 0;

  const accuracyTrend = submitted
    .slice()
    .reverse()
    .map((a, index) => ({
      index: index + 1,
      quizTitle: a.quizTitle,
      percentage: a.percentage,
      date: a.submittedAt || a.startedAt,
    }));

  const overallAccuracy =
    submitted.length > 0
      ? Math.round(
          (submitted.reduce((sum, a) => sum + a.percentage, 0) / submitted.length) * 10,
        ) / 10
      : 0;

  return {
    completedCount: submitted.length,
    overallAccuracy,
    avgResponseTimeSec,
    topicMastery,
    categoryMastery,
    strongTopics,
    weakTopics,
    missedQuestionIds: Array.from(new Set(missedQuestionIds)),
    accuracyTrend,
  };
}

export function calculateLevelAndXp(totalXp: number) {
  const safeXp = Math.max(0, Math.floor(totalXp || 0));
  const xpPerLevel = 250;
  const level = Math.floor(safeXp / xpPerLevel) + 1;
  const currentLevelXp = safeXp % xpPerLevel;
  const progressPct = Math.round((currentLevelXp / xpPerLevel) * 100);
  return {
    level,
    totalXp: safeXp,
    currentLevelXp,
    nextLevelXp: xpPerLevel,
    progressPct,
  };
}
