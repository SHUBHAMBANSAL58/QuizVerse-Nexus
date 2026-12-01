import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLearningPath, recommendLearningFeedQuizzes } from './learningPath';
import type { QuizRecord } from '../types/quiz';

function makeQuiz(overrides: Partial<QuizRecord>): QuizRecord {
  return {
    id: 'q1',
    creatorId: 'u1',
    orgId: null,
    title: 'Sample Quiz',
    description: 'General concepts',
    category: 'Computer Science',
    difficulty: 'intermediate',
    instructions: '',
    durationMinutes: 15,
    passingScore: 70,
    maxAttempts: 0,
    isPublished: true,
    visibility: 'public',
    randomizeQuestions: false,
    randomizeOptions: false,
    negativeMarking: false,
    partialCredit: false,
    resultVisibility: 'immediate_with_answers',
    availableFrom: null,
    availableUntil: null,
    tags: [],
    resources: [],
    moderationStatus: 'approved',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('buildLearningPath orders active focus categories ahead of next up and mastered tracks', () => {
  const quizzes = [
    makeQuiz({ id: 'cs-1', category: 'Computer Science', difficulty: 'beginner', title: 'CS Foundations', questionCount: 5, tags: ['Algorithms', 'Trees'] }),
    makeQuiz({ id: 'math-1', category: 'Mathematics', difficulty: 'intermediate', title: 'Linear Algebra', questionCount: 4, tags: ['Matrices', 'Eigenvalues'] }),
    makeQuiz({ id: 'sec-1', category: 'Cybersecurity', difficulty: 'advanced', title: 'Zero Trust', questionCount: 6, tags: ['TLS', 'IAM'] }),
  ];

  const path = buildLearningPath({
    categoryMastery: [
      { category: 'Computer Science', masteryPct: 92, attempts: 3 },
      { category: 'Mathematics', masteryPct: 55, attempts: 1 },
    ],
    availableCategories: ['Computer Science', 'Mathematics', 'Cybersecurity'],
    quizzes,
  });

  assert.equal(path.length, 3);
  assert.equal(path[0].category, 'Mathematics');
  assert.equal(path[0].stage, 'active_focus');
  assert.equal(path[0].quizCount, 1);
  assert.equal(path[0].questionCount, 4);
  assert.deepEqual(path[0].keySubtopics, ['Eigenvalues', 'Matrices']);
  assert.match(path[0].summary, /Mathematics includes 1 assessment/);
  assert.equal(path[1].category, 'Cybersecurity');
  assert.equal(path[1].stage, 'stretch');
  assert.equal(path[2].category, 'Computer Science');
  assert.equal(path[2].stage, 'mastered');
});

test('recommendLearningFeedQuizzes prioritizes weak topics and uncompleted quizzes', () => {
  const quizzes = [
    makeQuiz({ id: 'q-done', title: 'Old Completed Quiz', category: 'Physics' }),
    makeQuiz({ id: 'q-raft', title: 'Raft Consensus Deep Dive', category: 'Computer Science', tags: ['Raft'] }),
    makeQuiz({ id: 'q-math', title: 'Discrete Math Proofs', category: 'Mathematics' }),
    makeQuiz({ id: 'q-bio', title: 'Cell Biology', category: 'Biology' }),
  ];

  const feed = recommendLearningFeedQuizzes({
    quizzes,
    weakTopics: [{ topic: 'Raft', masteryPct: 40 }],
    categoryMastery: [{ category: 'Mathematics', masteryPct: 60, attempts: 1 }],
    completedQuizIds: ['q-done'],
    trendDeltaPct: -8,
    limit: 3,
  });

  assert.equal(feed.length, 3);
  assert.equal(feed[0].quiz.id, 'q-raft');
  assert.equal(feed[0].isNew, true);
  assert.equal(feed[1].quiz.id, 'q-math');
  assert.equal(feed[1].isNew, true);
  assert.match(feed[1].reason, /8% dip/);
  assert.equal(feed[2].quiz.id, 'q-bio');
  assert.equal(feed[2].isNew, true);
  assert.equal(feed.some((item) => item.quiz.id === 'q-done'), false);
});

test('recommendLearningFeedQuizzes prefers 3 new quizzes even when a completed quiz matches a weak topic', () => {
  const quizzes = [
    makeQuiz({ id: 'q-raft-done', title: 'Raft Consensus Master', category: 'Computer Science', tags: ['Raft'] }),
    makeQuiz({ id: 'q-1', title: 'SQL Indexing', category: 'Databases' }),
    makeQuiz({ id: 'q-2', title: 'Graph Traversal', category: 'Algorithms' }),
    makeQuiz({ id: 'q-3', title: 'Zero Trust Networks', category: 'Cybersecurity' }),
  ];

  const feed = recommendLearningFeedQuizzes({
    quizzes,
    weakTopics: [{ topic: 'Raft', masteryPct: 45 }],
    categoryMastery: [],
    completedQuizIds: ['q-raft-done'],
    limit: 3,
  });

  assert.equal(feed.length, 3);
  assert.equal(feed.every((item) => item.isNew), true);
  assert.equal(feed.some((item) => item.quiz.id === 'q-raft-done'), false);
});
