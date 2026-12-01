import type {
  BloomCognitiveLevel,
  DifficultyLevel,
  QuestionGenomeMetadata,
  QuestionRecord,
} from '../types/quiz';

export interface SimilarityMatch {
  questionId: string;
  title: string;
  topic: string;
  similarityPct: number;
  isLikelyDuplicate: boolean;
}

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'which', 'when',
  'where', 'how', 'why', 'are', 'was', 'were', 'has', 'have', 'into', 'following',
]);

export function tokenizeStem(text: string): Set<string> {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return new Set(words);
}

export function computeStemSimilarity(a: string, b: string): number {
  const setA = tokenizeStem(a);
  const setB = tokenizeStem(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return 0;
  return intersection / union;
}

export function findSimilarQuestions(
  candidateTitle: string,
  corpus: Array<{ id: string; title: string; topic?: string }>,
  threshold = 0.38,
): SimilarityMatch[] {
  const cleanCandidate = String(candidateTitle || '').trim();
  if (cleanCandidate.length < 4) return [];

  const matches: SimilarityMatch[] = [];
  for (const item of corpus) {
    const score = computeStemSimilarity(cleanCandidate, item.title);
    if (score >= threshold) {
      const similarityPct = Math.round(score * 100);
      matches.push({
        questionId: item.id,
        title: item.title,
        topic: item.topic || 'General',
        similarityPct,
        isLikelyDuplicate: similarityPct >= 65,
      });
    }
  }

  return matches.sort((a, b) => b.similarityPct - a.similarityPct).slice(0, 6);
}

export const BLOOM_COGNITIVE_LEVELS: BloomCognitiveLevel[] = [
  'remember',
  'understand',
  'apply',
  'analyze',
  'evaluate',
  'create',
];

export function normalizeBloomLevel(raw?: string | null): BloomCognitiveLevel {
  const normalized = String(raw || '').trim().toLowerCase();
  if ((BLOOM_COGNITIVE_LEVELS as string[]).includes(normalized)) {
    return normalized as BloomCognitiveLevel;
  }
  if (normalized.includes('recall') || normalized.includes('memory')) return 'remember';
  if (normalized.includes('comprehen') || normalized.includes('explain')) return 'understand';
  if (normalized.includes('analys') || normalized.includes('debug')) return 'analyze';
  if (normalized.includes('eval') || normalized.includes('critiq')) return 'evaluate';
  if (normalized.includes('synth') || normalized.includes('design') || normalized.includes('creat')) return 'create';
  return 'apply';
}

export function buildQuestionGenome(input: {
  difficulty?: DifficultyLevel;
  cognitiveLevel?: string;
  learningObjective?: string;
  sourceOrigin?: string;
  topic?: string;
  tags?: string[];
  isAiDraft?: boolean;
}): QuestionGenomeMetadata {
  const difficultyLevel: DifficultyLevel =
    input.difficulty === 'beginner' || input.difficulty === 'advanced'
      ? input.difficulty
      : 'intermediate';

  const cognitiveLevel = normalizeBloomLevel(input.cognitiveLevel);
  const learningObjectiveAlignment = String(input.learningObjective || '').trim();
  const sourceOrigin =
    String(input.sourceOrigin || '').trim() || (input.isAiDraft ? 'ai_draft' : 'manual');
  const topic = String(input.topic || 'General').trim() || 'General';
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
    : [];

  return {
    cognitiveLevel,
    difficultyLevel,
    learningObjectiveAlignment,
    sourceOrigin,
    topic,
    tags,
  };
}

export interface AssessmentGenomeReport {
  totalQuestions: number;
  bloomDistribution: Record<BloomCognitiveLevel, number>;
  difficultyDistribution: Record<DifficultyLevel, number>;
  objectiveAlignedCount: number;
  objectiveAlignmentPct: number;
  sourceOrigins: Record<string, number>;
}

export function summarizeAssessmentGenomeReport(
  questions: Array<Partial<QuestionRecord>>
): AssessmentGenomeReport {
  const bloomDistribution: Record<BloomCognitiveLevel, number> = {
    remember: 0,
    understand: 0,
    apply: 0,
    analyze: 0,
    evaluate: 0,
    create: 0,
  };
  const difficultyDistribution: Record<DifficultyLevel, number> = {
    beginner: 0,
    intermediate: 0,
    advanced: 0,
  };
  const sourceOrigins: Record<string, number> = {};
  let objectiveAlignedCount = 0;

  for (const q of questions) {
    const genome =
      q.questionGenome ||
      buildQuestionGenome({
        difficulty: q.difficulty,
        cognitiveLevel: q.cognitiveLevel,
        learningObjective: q.learningObjective,
        sourceOrigin: q.sourceOrigin,
        topic: q.topic,
        tags: q.tags,
        isAiDraft: q.isAiDraft,
      });
    bloomDistribution[genome.cognitiveLevel] = (bloomDistribution[genome.cognitiveLevel] || 0) + 1;
    difficultyDistribution[genome.difficultyLevel] = (difficultyDistribution[genome.difficultyLevel] || 0) + 1;
    if (genome.learningObjectiveAlignment.length >= 6) {
      objectiveAlignedCount += 1;
    }
    sourceOrigins[genome.sourceOrigin] = (sourceOrigins[genome.sourceOrigin] || 0) + 1;
  }

  const totalQuestions = questions.length;
  const objectiveAlignmentPct =
    totalQuestions > 0 ? Math.round((objectiveAlignedCount / totalQuestions) * 100) : 0;

  return {
    totalQuestions,
    bloomDistribution,
    difficultyDistribution,
    objectiveAlignedCount,
    objectiveAlignmentPct,
    sourceOrigins,
  };
}

