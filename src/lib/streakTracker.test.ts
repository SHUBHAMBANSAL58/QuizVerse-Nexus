import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addUtcDays,
  buildDailyStreakSummary,
  computeLongestConsecutiveRun,
} from './streakTracker';

test('computeLongestConsecutiveRun finds longest unbroken daily chain', () => {
  assert.equal(computeLongestConsecutiveRun([]), 0);
  assert.equal(
    computeLongestConsecutiveRun([
      '2026-11-18',
      '2026-11-19',
      '2026-11-21',
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
    ]),
    4,
  );
  assert.equal(addUtcDays('2026-11-25', -1), '2026-11-24');
});

test('buildDailyStreakSummary marks 7-day timeline and next milestone accurately', () => {
  const summary = buildDailyStreakSummary({
    streakDays: 3,
    bestStreakDays: 5,
    lastActiveDate: '2026-11-25',
    activeDates: ['2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25'],
    referenceDate: '2026-11-25',
  });

  assert.equal(summary.streakDays, 3);
  assert.equal(summary.bestStreakDays, 5);
  assert.equal(summary.completedToday, true);
  assert.equal(summary.days.length, 7);
  assert.equal(summary.days[6].isToday, true);
  assert.equal(summary.days[6].active, true);
  assert.equal(summary.days[5].inCurrentStreak, true);
  assert.equal(summary.days[4].inCurrentStreak, true);
  assert.equal(summary.days[3].active, false);
  assert.equal(summary.milestones[0].unlocked, true);
  assert.equal(summary.milestones[1].unlocked, false);
  assert.deepEqual(summary.nextMilestone, {
    days: 7,
    label: '7-Day Momentum',
    remainingDays: 4,
  });
});

test('buildDailyStreakSummary handles 0-day streak cleanly', () => {
  const summary = buildDailyStreakSummary({
    streakDays: 0,
    referenceDate: '2026-11-25',
  });

  assert.equal(summary.streakDays, 0);
  assert.equal(summary.completedToday, false);
  assert.equal(summary.days.filter((d) => d.active).length, 0);
  assert.deepEqual(summary.nextMilestone, {
    days: 3,
    label: '3-Day Spark',
    remainingDays: 3,
  });
});
