import type { BloomCognitiveLevel, DifficultyLevel, QuestionRecord } from '../types/quiz';

export interface BlueprintTopicQuota {
  topic: string;
  count: number;
}

export interface BlueprintConstraint {
  totalQuestions: number;
  durationBudgetMinutes?: number;
  topicQuotas?: BlueprintTopicQuota[];
  difficultyMix?: Partial<Record<DifficultyLevel, number>>;
  cognitiveMix?: Partial<Record<BloomCognitiveLevel, number>>;
}

export interface ComposedBlueprintResult {
  allocatedQuestions: QuestionRecord[];
  requestedCount: number;
  allocatedCount: number;
  estimatedDurationMinutes: number;
  deficits: string[];
  coverageReport: {
    byTopic: Record<string, number>;
    byDifficulty: Record<DifficultyLevel, number>;
    byCognitiveLevel: Record<string, number>;
  };
}

function estimateQuestionMinutes(q: QuestionRecord): number {
  if (q.timeLimitSec && q.timeLimitSec > 0) {
    return Math.max(0.5, q.timeLimitSec / 60);
  }
  if (q.type === 'long_answer' || q.type === 'scenario') return 2.5;
  if (q.type === 'matching' || q.type === 'ordering' || q.type === 'code_output') return 1.75;
  return 1.25;
}

/**
 * Deterministic constraint-based assessment composer.
 * Prioritizes explicit topic quotas, then difficulty mix, then Bloom cognitive mix,
 * while respecting optional time budget and reporting exact deficits if pool is short.
 */
export function composeAssessmentFromPool(
  pool: QuestionRecord[],
  constraints: BlueprintConstraint,
): ComposedBlueprintResult {
  const requestedCount = Math.max(1, Math.min(100, Math.round(constraints.totalQuestions || 5)));
  const uniquePool = Array.from(new Map(pool.map((q) => [q.id, q])).values());
  const selected: QuestionRecord[] = [];
  const selectedIds = new Set<string>();
  const deficits: string[] = [];

  const durationBudget =
    constraints.durationBudgetMinutes && constraints.durationBudgetMinutes > 0
      ? constraints.durationBudgetMinutes
      : null;

  let runningMinutes = 0;

  const canTake = (q: QuestionRecord): boolean => {
    if (selectedIds.has(q.id)) return false;
    if (selected.length >= requestedCount) return false;
    if (durationBudget !== null) {
      const nextCost = estimateQuestionMinutes(q);
      if (selected.length > 0 && runningMinutes + nextCost > durationBudget) {
        return false;
      }
    }
    return true;
  };

  const take = (q: QuestionRecord) => {
    selected.push(q);
    selectedIds.add(q.id);
    runningMinutes += estimateQuestionMinutes(q);
  };

  // 1. Satisfy explicit topic quotas first
  const topicQuotas = (constraints.topicQuotas || []).filter((tq) => tq.topic.trim() && tq.count > 0);
  for (const quota of topicQuotas) {
    const targetTopic = quota.topic.trim().toLowerCase();
    let takenForTopic = 0;
    for (const q of uniquePool) {
      if (takenForTopic >= quota.count) break;
      if (q.topic.trim().toLowerCase() === targetTopic && canTake(q)) {
        take(q);
        takenForTopic++;
      }
    }
    if (takenForTopic < quota.count) {
      deficits.push(
        `Topic "${quota.topic}": requested ${quota.count}, allocated ${takenForTopic} from available pool.`,
      );
    }
  }

  // 2. Allocate remaining slots using difficulty & cognitive targets
  const diffTargets: Record<DifficultyLevel, number> = {
    beginner: Math.max(0, Math.round(constraints.difficultyMix?.beginner ?? 0)),
    intermediate: Math.max(0, Math.round(constraints.difficultyMix?.intermediate ?? 0)),
    advanced: Math.max(0, Math.round(constraints.difficultyMix?.advanced ?? 0)),
  };

  const cogTargets: Partial<Record<BloomCognitiveLevel, number>> = {};
  if (constraints.cognitiveMix) {
    for (const [k, v] of Object.entries(constraints.cognitiveMix)) {
      if (typeof v === 'number' && v > 0) {
        cogTargets[k as BloomCognitiveLevel] = Math.round(v);
      }
    }
  }

  // Subtract already-taken items from difficulty & cognitive budgets
  for (const q of selected) {
    if (diffTargets[q.difficulty] > 0) diffTargets[q.difficulty]--;
    const cog = q.cognitiveLevel || 'understand';
    if ((cogTargets[cog] || 0) > 0) cogTargets[cog]! -= 1;
  }

  const scoreCandidate = (q: QuestionRecord): number => {
    let score = 0;
    if (diffTargets[q.difficulty] > 0) score += 4;
    const cog = (q.cognitiveLevel || 'understand') as BloomCognitiveLevel;
    if ((cogTargets[cog] || 0) > 0) score += 3;
    return score;
  };

  while (selected.length < requestedCount) {
    const candidates = uniquePool.filter(canTake);
    if (candidates.length === 0) break;
    candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const best = candidates[0];
    take(best);
    if (diffTargets[best.difficulty] > 0) diffTargets[best.difficulty]--;
    const cog = (best.cognitiveLevel || 'understand') as BloomCognitiveLevel;
    if ((cogTargets[cog] || 0) > 0) cogTargets[cog]! -= 1;
  }

  for (const level of ['beginner', 'intermediate', 'advanced'] as DifficultyLevel[]) {
    if (diffTargets[level] > 0) {
      deficits.push(`Difficulty "${level}" short by ${diffTargets[level]} item(s) in current pool.`);
    }
  }

  for (const [cog, rem] of Object.entries(cogTargets)) {
    if ((rem || 0) > 0) {
      deficits.push(`Cognitive level "${cog}" short by ${rem} item(s) in current pool.`);
    }
  }

  if (selected.length < requestedCount) {
    deficits.push(
      `Total item count: requested ${requestedCount}, composed ${selected.length}${
        durationBudget ? ` within ${durationBudget}m duration budget` : ''
      }.`,
    );
  }

  const byTopic: Record<string, number> = {};
  const byDifficulty: Record<DifficultyLevel, number> = { beginner: 0, intermediate: 0, advanced: 0 };
  const byCognitiveLevel: Record<string, number> = {};

  for (const q of selected) {
    byTopic[q.topic] = (byTopic[q.topic] || 0) + 1;
    byDifficulty[q.difficulty] = (byDifficulty[q.difficulty] || 0) + 1;
    const cog = q.cognitiveLevel || 'understand';
    byCognitiveLevel[cog] = (byCognitiveLevel[cog] || 0) + 1;
  }

  return {
    allocatedQuestions: selected,
    requestedCount,
    allocatedCount: selected.length,
    estimatedDurationMinutes: Math.max(1, Math.round(runningMinutes)),
    deficits,
    coverageReport: {
      byTopic,
      byDifficulty,
      byCognitiveLevel,
    },
  };
}

export interface ParsedScenarioBrief {
  context: string;
  constraints: string[];
  objective: string;
}

/**
 * Parses structured scenario descriptions (JSON or labeled lines) for rich QuizEngine display,
 * preserving backward compatibility with plain single-paragraph scenario descriptions.
 */
export function parseScenarioBrief(description: string): ParsedScenarioBrief {
  const raw = String(description || '').trim();
  if (!raw) {
    return { context: '', constraints: [], objective: '' };
  }

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        context: String(parsed.context || parsed.scenario || '').trim(),
        constraints: Array.isArray(parsed.constraints)
          ? parsed.constraints.map(String).map((s) => s.trim()).filter(Boolean)
          : [],
        objective: String(parsed.objective || parsed.decision || '').trim(),
      };
    } catch {
      // fall through to text parser
    }
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const constraints: string[] = [];
  const contextParts: string[] = [];
  let objective = '';

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith('constraint:') || lower.startsWith('constraints:')) {
      const body = line.replace(/^constraints?:/i, '').trim();
      body
        .split(/[;|]/)
        .map((c) => c.trim())
        .filter(Boolean)
        .forEach((c) => constraints.push(c));
    } else if (lower.startsWith('objective:') || lower.startsWith('goal:') || lower.startsWith('decision:')) {
      objective = line.replace(/^(objective|goal|decision):/i, '').trim();
    } else if (lower.startsWith('scenario:') || lower.startsWith('context:')) {
      contextParts.push(line.replace(/^(scenario|context):/i, '').trim());
    } else {
      contextParts.push(line);
    }
  }

  return {
    context: contextParts.join(' ').trim(),
    constraints,
    objective,
  };
}
