import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccuracyTrendDelta,
  diffNewProgressToasts,
  evaluateProgressMilestones,
} from './milestones';

test('computeAccuracyTrendDelta compares latest attempt against historical average', () => {
  assert.equal(computeAccuracyTrendDelta([]), 0);
  assert.equal(computeAccuracyTrendDelta([{ percentage: 75 }]), 0);
  assert.equal(
    computeAccuracyTrendDelta([{ percentage: 60 }, { percentage: 70 }, { percentage: 85 }]),
    20,
  );
  assert.equal(
    computeAccuracyTrendDelta([{ percentage: 90 }, { percentage: 70 }]),
    -20,
  );
});

test('evaluateProgressMilestones unlocks assessment, level, streak, and accuracy honors', () => {
  const milestones = evaluateProgressMilestones({
    overallAccuracy: 86,
    completedCount: 3,
    level: 2,
    streakDays: 3,
    xp: 420,
  });

  const keys = milestones.map((m) => m.key);
  assert.deepEqual(keys, [
    'milestone:assessments:1',
    'milestone:assessments:3',
    'milestone:level:2',
    'milestone:streak:3',
    'milestone:accuracy:80',
  ]);
});

test('diffNewProgressToasts returns only unseen achievements and milestones', () => {
  const milestones = evaluateProgressMilestones({
    overallAccuracy: 84,
    completedCount: 3,
    level: 2,
    streakDays: 1,
    xp: 300,
  });
  const achievements = [
    {
      badgeKey: 'first_pass',
      title: 'First Pass',
      description: 'Passed your first quiz.',
      awardedAt: '2026-01-01T00:00:00Z',
    },
    {
      badgeKey: 'perfect_score',
      title: 'Perfect 100',
      description: 'Scored 100% on a quiz.',
      awardedAt: '2026-01-02T00:00:00Z',
    },
  ];

  const seen = new Set<string>(['ach:first_pass', 'milestone:assessments:1']);
  const diff = diffNewProgressToasts({ achievements, milestones, seenKeys: seen });

  assert.equal(diff.newToasts.some((t) => t.id === 'ach:first_pass'), false);
  assert.equal(diff.newToasts.some((t) => t.id === 'milestone:assessments:1'), false);
  assert.equal(diff.newToasts.some((t) => t.id === 'ach:perfect_score'), true);
  assert.equal(diff.newToasts.some((t) => t.id === 'milestone:assessments:3'), true);
  assert.equal(diff.newToasts.some((t) => t.id === 'milestone:accuracy:80'), true);
});
