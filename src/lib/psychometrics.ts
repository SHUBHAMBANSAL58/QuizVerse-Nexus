import type { DifficultyLevel, QuestionRecord } from '../types/quiz';

export interface ItemPsychometricStat {
  questionId: string;
  title: string;
  topic: string;
  difficultyLabel: DifficultyLevel;
  responseCount: number;
  pValueDifficulty: number; // proportion answering correctly (0..1)
  discriminationIndex: number; // Upper 27% - Lower 27% (-1..1)
  distractorCounts: Record<string, number>;
  qualityFlag: 'nominal' | 'too_easy' | 'too_hard' | 'low_discrimination' | 'insufficient_sample';
}

export interface QuizQualityReport {
  quizId: string;
  sampleSize: number;
  sufficientForCalibration: boolean;
  minimumRecommendedSample: number;
  meanScorePct: number;
  stdDevPct: number;
  kr20Reliability: number | null;
  statisticalNotice: string;
  items: ItemPsychometricStat[];
}

export function computeClassicalTestTheory(
  quizId: string,
  questions: QuestionRecord[],
  submittedAttempts: Array<{
    percentage: number;
    answers: Record<string, unknown>;
    evaluations: Array<{ questionId: string; isCorrect: boolean }>;
  }>,
): QuizQualityReport {
  const n = submittedAttempts.length;
  const minSample = 10;
  const sufficient = n >= minSample;

  if (n === 0) {
    return {
      quizId,
      sampleSize: 0,
      sufficientForCalibration: false,
      minimumRecommendedSample: minSample,
      meanScorePct: 0,
      stdDevPct: 0,
      kr20Reliability: null,
      statisticalNotice: `No submitted attempts yet. At least ${minSample} completed attempts are required before interpreting reliability or discrimination metrics.`,
      items: questions.map((q) => ({
        questionId: q.id,
        title: q.title,
        topic: q.topic,
        difficultyLabel: q.difficulty,
        responseCount: 0,
        pValueDifficulty: 0,
        discriminationIndex: 0,
        distractorCounts: {},
        qualityFlag: 'insufficient_sample',
      })),
    };
  }

  const scores = submittedAttempts.map((a) => a.percentage);
  const meanScorePct = Math.round((scores.reduce((s, v) => s + v, 0) / n) * 10) / 10;
  const variancePct = scores.reduce((s, v) => s + (v - meanScorePct) ** 2, 0) / n;
  const stdDevPct = Math.round(Math.sqrt(variancePct) * 10) / 10;

  // Sort attempts by total score for Upper-Lower 27% discrimination
  const sorted = [...submittedAttempts].sort((a, b) => b.percentage - a.percentage);
  const groupSize = Math.max(1, Math.round(n * 0.27));
  const upperGroup = sorted.slice(0, groupSize);
  const lowerGroup = sorted.slice(Math.max(0, n - groupSize));

  let sumPq = 0;
  const totalCorrectPerAttempt = submittedAttempts.map(
    (a) => a.evaluations.filter((e) => e.isCorrect).length,
  );
  const meanCorrect = totalCorrectPerAttempt.reduce((s, v) => s + v, 0) / n;
  const totalVar = totalCorrectPerAttempt.reduce((s, v) => s + (v - meanCorrect) ** 2, 0) / n;

  const items: ItemPsychometricStat[] = questions.map((q) => {
    let correctTotal = 0;
    const distractorCounts: Record<string, number> = {};

    for (const att of submittedAttempts) {
      const ev = att.evaluations.find((e) => e.questionId === q.id);
      if (ev?.isCorrect) correctTotal += 1;
      const rawAns = att.answers[q.id];
      if (rawAns !== undefined && rawAns !== null && rawAns !== '') {
        const key = Array.isArray(rawAns) ? rawAns.join(',') : String(rawAns);
        distractorCounts[key] = (distractorCounts[key] || 0) + 1;
      }
    }

    const p = correctTotal / n;
    sumPq += p * (1 - p);

    const upperCorrect = upperGroup.filter((a) =>
      a.evaluations.some((e) => e.questionId === q.id && e.isCorrect),
    ).length;
    const lowerCorrect = lowerGroup.filter((a) =>
      a.evaluations.some((e) => e.questionId === q.id && e.isCorrect),
    ).length;

    const dIndex = Math.round(((upperCorrect / upperGroup.length) - (lowerCorrect / lowerGroup.length)) * 100) / 100;
    const pRounded = Math.round(p * 100) / 100;

    let qualityFlag: ItemPsychometricStat['qualityFlag'] = 'nominal';
    if (!sufficient) {
      qualityFlag = 'insufficient_sample';
    } else if (pRounded > 0.9) {
      qualityFlag = 'too_easy';
    } else if (pRounded < 0.2) {
      qualityFlag = 'too_hard';
    } else if (dIndex < 0.15) {
      qualityFlag = 'low_discrimination';
    }

    return {
      questionId: q.id,
      title: q.title,
      topic: q.topic,
      difficultyLabel: q.difficulty,
      responseCount: n,
      pValueDifficulty: pRounded,
      discriminationIndex: dIndex,
      distractorCounts,
      qualityFlag,
    };
  });

  // KR-20 internal consistency reliability when k > 1 and totalVar > 0 and n >= 5
  const k = questions.length;
  let kr20Reliability: number | null = null;
  if (n >= 5 && k > 1 && totalVar > 0) {
    const rawKr20 = (k / (k - 1)) * (1 - sumPq / totalVar);
    kr20Reliability = Math.round(Math.max(-1, Math.min(1, rawKr20)) * 100) / 100;
  }

  const statisticalNotice = sufficient
    ? 'Sample meets minimum exploratory threshold (N >= 10). Use alongside instructor review; not a high-stakes standardized calibration.'
    : `Exploratory statistics only (N = ${n} < ${minSample}). Collect at least ${minSample} submissions before retiring or recalibrating items.`;

  return {
    quizId,
    sampleSize: n,
    sufficientForCalibration: sufficient,
    minimumRecommendedSample: minSample,
    meanScorePct,
    stdDevPct,
    kr20Reliability,
    statisticalNotice,
    items,
  };
}

/**
 * Bayesian Knowledge Tracing (BKT) single-step mastery posterior update.
 * Standard parameters: P(L0)=0.3, P(T)=0.15, P(G)=0.2, P(S)=0.1
 */
export function updateBayesianKnowledgeMastery(
  priorMastery: number,
  isCorrect: boolean,
  params = { transit: 0.15, guess: 0.2, slip: 0.1 },
): number {
  const pL = Math.max(0.01, Math.min(0.99, priorMastery));
  const { transit, guess, slip } = params;

  let posteriorGivenObs: number;
  if (isCorrect) {
    const num = pL * (1 - slip);
    const den = num + (1 - pL) * guess;
    posteriorGivenObs = den > 0 ? num / den : pL;
  } else {
    const num = pL * slip;
    const den = num + (1 - pL) * (1 - guess);
    posteriorGivenObs = den > 0 ? num / den : pL;
  }

  const nextMastery = posteriorGivenObs + (1 - posteriorGivenObs) * transit;
  return Math.round(Math.max(0.01, Math.min(0.99, nextMastery)) * 1000) / 1000;
}

/**
 * Safe deterministic arithmetic evaluator (no eval / Function constructor).
 * Evaluates expressions like "12 + 4 * 3" or "(8 + 4) / 2" for AI math verification.
 */
export function evaluateSafeArithmetic(expr: string): number | null {
  const cleaned = expr.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(cleaned) || cleaned.length === 0 || cleaned.length > 80) {
    return null;
  }

  let pos = 0;
  function parseExpression(): number {
    let left = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/')) {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (op === '/' && right === 0) throw new Error('DIV_ZERO');
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parseFactor(): number {
    if (cleaned[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (cleaned[pos] !== ')') throw new Error('PAREN');
      pos++;
      return val;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) {
      pos++;
    }
    if (start === pos) throw new Error('NUM');
    const num = Number(cleaned.slice(start, pos));
    if (Number.isNaN(num)) throw new Error('NAN');
    return num;
  }

  try {
    const val = parseExpression();
    if (pos !== cleaned.length || !Number.isFinite(val)) return null;
    return Math.round(val * 1e6) / 1e6;
  } catch {
    return null;
  }
}

/**
 * Selects the next adaptive question matching current estimated theta (-2..+2)
 * while respecting exposure control (excluding already-answered questions).
 */
export function selectNextAdaptiveQuestion(
  pool: QuestionRecord[],
  answeredIds: Set<string>,
  theta: number,
): QuestionRecord | null {
  const remaining = pool.filter((q) => !answeredIds.has(q.id));
  if (remaining.length === 0) return null;

  const targetDiff: DifficultyLevel =
    theta < -0.5 ? 'beginner' : theta > 0.75 ? 'advanced' : 'intermediate';

  const exactMatch = remaining.find((q) => q.difficulty === targetDiff);
  return exactMatch || remaining[0];
}

export interface IrtItemParameter {
  questionId: string;
  title: string;
  topic: string;
  responseCount: number;
  pValue: number;
  pointBiserial: number;
  discriminationA: number; // 2PL slope a in [0.25, 2.8]
  difficultyB: number; // 2PL location b in [-3, +3]
  standardErrorB: number;
  calibrationNote: string;
}

export interface IrtQuizSummary {
  quizId: string;
  sampleSize: number;
  minimumRecommendedSample: number;
  sufficientForIrt: boolean;
  meanDiscriminationA: number | null;
  meanDifficultyB: number | null;
  statisticalNotice: string;
  items: IrtItemParameter[];
}

/**
 * Empirical 2-Parameter Logistic (2PL) IRT calibration summary.
 * Strictly gated at N >= 15 submitted attempts; returns an explicit insufficiency
 * warning with zero fabricated item slopes/difficulties when N < 15.
 */
export function computeTwoParameterIrtSummary(
  quizId: string,
  questions: QuestionRecord[],
  submittedAttempts: Array<{
    percentage: number;
    evaluations: Array<{ questionId: string; isCorrect: boolean }>;
  }>,
): IrtQuizSummary {
  const n = submittedAttempts.length;
  const minSample = 15;

  if (n < minSample) {
    return {
      quizId,
      sampleSize: n,
      minimumRecommendedSample: minSample,
      sufficientForIrt: false,
      meanDiscriminationA: null,
      meanDifficultyB: null,
      statisticalNotice: `Insufficient sample for 2PL IRT calibration (N = ${n} < ${minSample}). Collect at least ${minSample} submitted attempts before estimating logistic item parameters.`,
      items: [],
    };
  }

  const totalScores = submittedAttempts.map((a) => a.percentage);
  const meanScore = totalScores.reduce((s, v) => s + v, 0) / n;
  const scoreVar = totalScores.reduce((s, v) => s + (v - meanScore) ** 2, 0) / n;
  const scoreSd = Math.sqrt(Math.max(1e-6, scoreVar));

  const items: IrtItemParameter[] = questions.map((q) => {
    const outcomes: number[] = [];
    const matchedScores: number[] = [];

    for (let i = 0; i < submittedAttempts.length; i++) {
      const ev = submittedAttempts[i].evaluations.find((e) => e.questionId === q.id);
      if (ev) {
        outcomes.push(ev.isCorrect ? 1 : 0);
        matchedScores.push(submittedAttempts[i].percentage);
      }
    }

    const count = outcomes.length;
    if (count === 0) {
      return {
        questionId: q.id,
        title: q.title,
        topic: q.topic,
        responseCount: 0,
        pValue: 0,
        pointBiserial: 0,
        discriminationA: 0.25,
        difficultyB: 0,
        standardErrorB: 2.5,
        calibrationNote: 'No recorded responses for this item yet.',
      };
    }

    const pRaw = outcomes.reduce((s, v) => s + v, 0) / count;
    const pClamped = Math.max(0.03, Math.min(0.97, pRaw));
    const qClamped = 1 - pClamped;

    // Point-biserial correlation between item outcome (0/1) and total percentage score
    let rpb = 0;
    if (pRaw > 0 && pRaw < 1 && scoreSd > 0.01) {
      let mean1 = 0;
      let count1 = 0;
      for (let i = 0; i < count; i++) {
        if (outcomes[i] === 1) {
          mean1 += matchedScores[i];
          count1++;
        }
      }
      mean1 = count1 > 0 ? mean1 / count1 : meanScore;
      rpb = ((mean1 - meanScore) / scoreSd) * Math.sqrt((pRaw * (1 - pRaw)) / 1);
      rpb = Math.max(-0.95, Math.min(0.95, rpb));
    }

    // Standard IRT approximation from rpb and logit(p):
    // a ≈ rpb / sqrt(1 - rpb^2), scaled to logistic metric and bounded [0.25, 2.8]
    const safeR = Math.max(0.12, Math.min(0.92, rpb));
    const aEst = Math.max(0.25, Math.min(2.8, (safeR / Math.sqrt(1 - safeR * safeR)) * 1.15));
    const logitDiff = Math.log(qClamped / pClamped); // positive when p < 0.5 (harder)
    const bEst = Math.max(-3.0, Math.min(3.0, logitDiff / Math.max(0.4, aEst)));
    const infoAtB = Math.max(0.05, aEst * aEst * pClamped * qClamped * count);
    const seB = Math.min(3.0, 1 / Math.sqrt(infoAtB));

    let calibrationNote = 'Well-calibrated logistic response curve.';
    if (rpb < 0.15) {
      calibrationNote = 'Low point-biserial slope; review stem clarity or distractor plausibility.';
    } else if (bEst > 1.75) {
      calibrationNote = 'High empirical difficulty (b > +1.75).';
    } else if (bEst < -1.75) {
      calibrationNote = 'Low empirical difficulty (b < -1.75).';
    }

    return {
      questionId: q.id,
      title: q.title,
      topic: q.topic,
      responseCount: count,
      pValue: Math.round(pRaw * 100) / 100,
      pointBiserial: Math.round(rpb * 100) / 100,
      discriminationA: Math.round(aEst * 100) / 100,
      difficultyB: Math.round(bEst * 100) / 100,
      standardErrorB: Math.round(seB * 100) / 100,
      calibrationNote,
    };
  });

  const meanDiscriminationA =
    items.length > 0
      ? Math.round((items.reduce((s, it) => s + it.discriminationA, 0) / items.length) * 100) / 100
      : null;
  const meanDifficultyB =
    items.length > 0
      ? Math.round((items.reduce((s, it) => s + it.difficultyB, 0) / items.length) * 100) / 100
      : null;

  return {
    quizId,
    sampleSize: n,
    minimumRecommendedSample: minSample,
    sufficientForIrt: true,
    meanDiscriminationA,
    meanDifficultyB,
    statisticalNotice: `Empirical 2PL logistic calibration active (N = ${n} >= ${minSample}). Interpret high standard errors carefully on boundary items.`,
    items,
  };
}

