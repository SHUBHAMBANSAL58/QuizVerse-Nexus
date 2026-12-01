import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildThirtyDayMissionCalendar,
  evaluateWeeklyChallengeProgress,
} from './missionsAndChallenges';

test('buildThirtyDayMissionCalendar produces 30 days with accurate completed, missed, today_pending, and upcoming states', () => {
  const days = buildThirtyDayMissionCalendar({
    activeDates: ['2026-11-24', '2026-11-26'],
    todayIso: '2026-11-26',
  });

  assert.equal(days.length, 30);
  const nov24 = days.find((d) => d.dateIso === '2026-11-24');
  const nov25 = days.find((d) => d.dateIso === '2026-11-25');
  const nov26 = days.find((d) => d.dateIso === '2026-11-26');
  const nov27 = days.find((d) => d.dateIso === '2026-11-27');

  assert.equal(nov24?.status, 'completed');
  assert.equal(nov25?.status, 'missed');
  assert.equal(nov26?.status, 'completed');
  assert.equal(nov27?.status, 'upcoming');
});

test('evaluateWeeklyChallengeProgress caps progress and sets completed flags accurately', () => {
  const res = evaluateWeeklyChallengeProgress({
    completedAssessments: 5,
    highScoreAssessments: 1,
    duelsAndArenaCount: 2,
    deadlineIso: '2026-11-30T23:59:59.000Z',
  });

  assert.equal(res[0].progress, 3);
  assert.equal(res[0].completed, true);
  assert.equal(res[1].progress, 1);
  assert.equal(res[1].completed, false);
  assert.equal(res[2].progress, 2);
  assert.equal(res[2].completed, true);
});
