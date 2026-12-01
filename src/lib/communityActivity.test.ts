import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anonymizeLearnerAlias,
  computeTrendingCategories,
  mergePublicActivityStreams,
} from './communityActivity';

test('anonymizeLearnerAlias produces deterministic non-PII handles', () => {
  const aliasA1 = anonymizeLearnerAlias('alice@example.com');
  const aliasA2 = anonymizeLearnerAlias('alice@example.com');
  const aliasB = anonymizeLearnerAlias('bob@example.com');

  assert.match(aliasA1, /^Scholar #[0-9A-F]{4}$/);
  assert.equal(aliasA1, aliasA2);
  assert.notEqual(aliasA1, aliasB);
  assert.equal(aliasA1.includes('alice'), false);
  assert.equal(aliasA1.includes('@'), false);
});

test('computeTrendingCategories ranks top 3 categories from real-time leaderboard & activity', () => {
  const trending = computeTrendingCategories({
    leaderboardEntries: [
      { uid: 'u1', recentCategory: 'Algorithms', completedAssessments: 4 },
      { uid: 'u2', recentCategory: 'Algorithms', completedAssessments: 3 },
      { uid: 'u3', recentCategory: 'Systems Architecture', completedAssessments: 2 },
      { uid: 'u4', recentCategory: 'Mathematics', completedAssessments: 1 },
    ],
    activityItems: [
      { category: 'Security', actorId: 'a1' },
      { category: 'Security', actorId: 'a2' },
      { category: 'Security', actorId: 'a3' },
    ],
    quizzes: [
      { category: 'Web Engineering', attemptCount: 1 },
      { category: 'Algorithms', attemptCount: 2 },
    ],
    limit: 3,
  });

  assert.equal(trending.length, 3);
  assert.equal(trending[0].category, 'Security');
  assert.equal(trending[1].category, 'Algorithms');
  assert.equal(trending[2].category, 'Systems Architecture');
  assert.equal(trending[1].source, 'live_leaderboard');
});

test('computeTrendingCategories falls back gracefully to catalog popularity when live events are empty', () => {
  const trending = computeTrendingCategories({
    quizzes: [
      { category: 'Cloud Native', attemptCount: 12 },
      { category: 'Databases', attemptCount: 8 },
      { category: 'Computer Science', attemptCount: 20 },
      { category: 'Ethics', attemptCount: 2 },
    ],
    limit: 3,
  });

  assert.deepEqual(
    trending.map((t) => t.category),
    ['Computer Science', 'Cloud Native', 'Databases'],
  );
  assert.equal(trending[0].source, 'catalog');
});

test('mergePublicActivityStreams deduplicates and sorts descending by timestamp', () => {
  const merged = mergePublicActivityStreams(
    [
      {
        id: 'fs-1',
        actorAlias: 'Scholar #1A2B',
        category: 'Algorithms',
        quizTitle: 'Graphs & Shortest Paths',
        scorePct: 92,
        passed: true,
        timestamp: '2026-11-27T10:05:00.000Z',
        source: 'firestore',
      },
    ],
    [
      {
        id: 'srv-1',
        actorAlias: 'Scholar #1A2B',
        category: 'Algorithms',
        quizTitle: 'Graphs & Shortest Paths',
        scorePct: 92,
        passed: true,
        timestamp: '2026-11-27T10:05:30.000Z',
        source: 'community',
      },
      {
        id: 'srv-2',
        actorAlias: 'Scholar #9C4E',
        category: 'Physics',
        quizTitle: 'Electromagnetism Core',
        scorePct: 84,
        passed: true,
        timestamp: '2026-11-27T10:08:00.000Z',
        source: 'community',
      },
    ],
    5,
  );

  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'srv-2');
  assert.equal(merged[1].id, 'fs-1');
});
