import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuizRecord } from '../types/quiz';
import { buildQuizComparison, toggleCompareQuizSelection } from './quizCompare';

function makeQuiz(overrides: Partial<QuizRecord>): QuizRecord {
  return {
    id: 'q-1',
    creatorId: 'u-1',
    creatorName: 'Instructor',
    orgId: null,
    title: 'Sample Assessment',
    description: 'Description',
    category: 'Computer Science',
    difficulty: 'beginner',
    instructions: '',
    durationMinutes: 15,
    passingScore: 60,
    maxAttempts: 0,
    isPublished: true,
    visibility: 'public',
    randomizeQuestions: false,
    randomizeOptions: false,
    extendedTime: false,
    negativeMarking: false,
    partialCredit: true,
    resultVisibility: 'immediate_with_answers',
    availableFrom: null,
    availableUntil: null,
    tags: [],
    resources: [],
    moderationStatus: 'approved',
    questionCount: 10,
    attemptCount: 5,
    avgScore: 78.4,
    avgRating: 4.5,
    ratingCount: 3,
    avgPerceivedDifficulty: 2.8,
    perceivedDifficultyCount: 4,
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

test('toggleCompareQuizSelection adds up to 2, toggles off, and slides window on 3rd pick', () => {
  let ids: string[] = [];
  ids = toggleCompareQuizSelection(ids, 'q-1');
  assert.deepEqual(ids, ['q-1']);

  ids = toggleCompareQuizSelection(ids, 'q-2');
  assert.deepEqual(ids, ['q-1', 'q-2']);

  ids = toggleCompareQuizSelection(ids, 'q-3');
  assert.deepEqual(ids, ['q-2', 'q-3']);

  ids = toggleCompareQuizSelection(ids, 'q-2');
  assert.deepEqual(ids, ['q-3']);
});

test('buildQuizComparison computes difficulty, question count, and mastery requirements accurately', () => {
  const starter = makeQuiz({
    id: 'q-easy',
    title: 'Foundations of Algorithms',
    difficulty: 'beginner',
    questionCount: 8,
    passingScore: 65,
    avgScore: 81.2,
    durationMinutes: 16,
  });

  const deep = makeQuiz({
    id: 'q-hard',
    title: 'Distributed Consensus Mastery',
    difficulty: 'advanced',
    questionCount: 18,
    passingScore: 80,
    avgScore: 72.5,
    durationMinutes: 30,
    extendedTime: true,
  });

  const result = buildQuizComparison(starter, deep);

  assert.equal(result.left.difficultyRank, 1);
  assert.equal(result.right.difficultyRank, 3);
  assert.equal(result.left.questionCount, 8);
  assert.equal(result.right.questionCount, 18);
  assert.equal(result.left.passingScorePct, 65);
  assert.equal(result.right.passingScorePct, 80);
  assert.equal(result.left.avgMasteryScorePct, 81.2);
  assert.equal(result.right.avgMasteryScorePct, 72.5);
  assert.equal(result.left.masteryDeltaFromPass, 16.2);
  assert.equal(result.right.masteryDeltaFromPass, -7.5);
  assert.equal(result.right.effectiveMinutes, 45);
  assert.equal(result.recommendedStarterQuizId, 'q-easy');
  assert.equal(result.recommendedDeepDiveQuizId, 'q-hard');
  assert.match(result.difficultyVerdict, /Foundations of Algorithms/);
  assert.match(result.questionCountVerdict, /10 more questions/);
  assert.match(result.masteryVerdict, /80% passing mastery/);
});
