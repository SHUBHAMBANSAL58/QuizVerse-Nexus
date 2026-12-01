import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_CHALLENGE_PER_QUIZ_XP,
  DAILY_CHALLENGE_TRIO_BONUS_XP,
  evaluateDailyChallengeStatus,
  selectDailyChallengeQuizzes,
  type DailyQuizCandidate,
} from './dailyChallenges';

const SAMPLE_QUIZZES: DailyQuizCandidate[] = [
  { id: 'qz-1', title: 'Algorithms Foundations', category: 'Computer Science', difficulty: 'beginner', durationMinutes: 15, questionCount: 5 },
  { id: 'qz-2', title: 'Quantum Mechanics Intro', category: 'Physics', difficulty: 'intermediate', durationMinutes: 20, questionCount: 6 },
  { id: 'qz-3', title: 'Linear Algebra Matrices', category: 'Mathematics', difficulty: 'intermediate', durationMinutes: 20, questionCount: 5 },
  { id: 'qz-4', title: 'Network Security Lab', category: 'Cybersecurity', difficulty: 'advanced', durationMinutes: 25, questionCount: 7 },
  { id: 'qz-5', title: 'Distributed Systems Core', category: 'Computer Science', difficulty: 'advanced', durationMinutes: 25, questionCount: 6 },
];

test('selectDailyChallengeQuizzes deterministically picks 3 diverse quizzes for a given date', () => {
  const picksA = selectDailyChallengeQuizzes(SAMPLE_QUIZZES, '2026-11-27');
  const picksB = selectDailyChallengeQuizzes(SAMPLE_QUIZZES, '2026-11-27');

  assert.equal(picksA.length, 3);
  assert.deepEqual(
    picksA.map((q) => q.id),
    picksB.map((q) => q.id),
  );
  // Distinct categories preferred when >= 3 categories exist
  assert.equal(new Set(picksA.map((q) => q.category)).size, 3);
});

test('evaluateDailyChallengeStatus computes completion count and bonus XP awards accurately', () => {
  const picks = selectDailyChallengeQuizzes(SAMPLE_QUIZZES, '2026-11-27');
  const partial = evaluateDailyChallengeStatus({
    dailyQuizzes: picks,
    completedQuizIdsToday: [picks[0].id, picks[1].id],
    dateIso: '2026-11-27',
  });

  assert.equal(partial.completedCount, 2);
  assert.equal(partial.targetCount, 3);
  assert.equal(partial.allCompleted, false);
  assert.equal(partial.bonusAwardedXp, 2 * DAILY_CHALLENGE_PER_QUIZ_XP);

  const complete = evaluateDailyChallengeStatus({
    dailyQuizzes: picks,
    completedQuizIdsToday: picks.map((p) => p.id),
    dateIso: '2026-11-27',
  });

  assert.equal(complete.completedCount, 3);
  assert.equal(complete.allCompleted, true);
  assert.equal(
    complete.bonusAwardedXp,
    3 * DAILY_CHALLENGE_PER_QUIZ_XP + DAILY_CHALLENGE_TRIO_BONUS_XP,
  );
});
