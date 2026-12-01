import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENT_MILESTONES,
  buildEarnedBadgeGallery,
  evaluateAchievementProgress,
  sortAndFilterEarnedBadges,
} from './achievementsCatalog';

test('evaluateAchievementProgress computes unlocked badges and live progress meters accurately', () => {
  const items = evaluateAchievementProgress({
    unlockedRecords: [
      {
        id: 'ach-1',
        badgeKey: 'first_quiz',
        title: 'First Assessment Complete',
        description: 'Submitted your first verified assessment.',
        awardedAt: '2026-11-25T08:00:00.000Z',
      },
      {
        id: 'ach-2',
        badgeKey: 'consistent_learner',
        title: 'Consistent Learner',
        description: 'Completed 3 verified assessments.',
        awardedAt: '2026-11-25T08:10:00.000Z',
      },
    ],
    completedCount: 3,
    overallAccuracy: 74,
    bestAttemptPct: 92,
    streakDays: 2,
    createdQuizCount: 0,
  });

  assert.equal(items.length, ACHIEVEMENT_MILESTONES.length);

  const first = items.find((i) => i.badgeKey === 'first_quiz')!;
  assert.equal(first.unlocked, true);
  assert.equal(first.progressPct, 100);

  const consistent = items.find((i) => i.badgeKey === 'consistent_learner')!;
  assert.equal(consistent.unlocked, true);
  assert.equal(consistent.awardedAt, '2026-11-25T08:10:00.000Z');

  const perfect = items.find((i) => i.badgeKey === 'perfect_score')!;
  assert.equal(perfect.unlocked, false);
  assert.equal(perfect.currentValue, 92);
  assert.equal(perfect.progressPct, 92);

  const mastery = items.find((i) => i.badgeKey === 'high_mastery')!;
  assert.equal(mastery.unlocked, false);
  assert.equal(mastery.currentValue, 74);
});

test('buildEarnedBadgeGallery deduplicates, enriches criteria/rarity, and sorts by date, rarity, or category', () => {
  const gallery = buildEarnedBadgeGallery([
    {
      id: 'local-1',
      badgeKey: 'first_quiz',
      title: 'First Assessment Complete',
      description: 'Submitted your first verified assessment.',
      awardedAt: '2026-11-20T08:00:00.000Z',
    },
    {
      id: 'fs-first',
      badgeKey: 'first_quiz',
      title: 'First Assessment Complete',
      description: 'Submitted your first verified assessment.',
      awardedAt: '2026-11-26T08:00:00.000Z',
    },
    {
      id: 'local-2',
      badgeKey: 'speed_master',
      title: 'Speed Master',
      description: 'Passed an assessment with rapid average response pace.',
      awardedAt: '2026-11-24T10:00:00.000Z',
    },
    {
      id: 'local-3',
      badgeKey: 'perfect_score',
      title: 'Perfect Score',
      description: 'Achieved 100% accuracy on a verified assessment.',
      awardedAt: '2026-11-22T10:00:00.000Z',
    },
  ]);

  assert.equal(gallery.length, 3);
  // Default sort: acquisition date descending
  assert.equal(gallery[0].badgeKey, 'first_quiz');
  assert.equal(gallery[0].rarity, 'common');
  assert.equal(gallery[1].badgeKey, 'speed_master');
  assert.equal(gallery[1].rarity, 'epic');

  // Sort by rarity descending (legendary -> epic -> common)
  const byRarity = sortAndFilterEarnedBadges(gallery, { sortBy: 'rarity' });
  assert.deepEqual(
    byRarity.map((b) => b.badgeKey),
    ['perfect_score', 'speed_master', 'first_quiz'],
  );

  // Sort by category (mastery -> speed) + filter
  const byCategory = sortAndFilterEarnedBadges(gallery, { sortBy: 'category' });
  assert.equal(byCategory[0].category, 'mastery');
  assert.equal(byCategory[0].badgeKey, 'perfect_score');
  assert.equal(byCategory[2].category, 'speed');

  const onlyLegendary = sortAndFilterEarnedBadges(gallery, {
    rarity: 'legendary',
    sortBy: 'date',
  });
  assert.equal(onlyLegendary.length, 1);
  assert.equal(onlyLegendary[0].badgeKey, 'perfect_score');
});
