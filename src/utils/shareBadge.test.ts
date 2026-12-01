import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBadgeShareText } from './shareBadge';
import type { EarnedBadgeShowcaseItem } from '../lib/achievementsCatalog';

test('buildBadgeShareText formats social caption and share intent URLs cleanly', () => {
  const badge: EarnedBadgeShowcaseItem = {
    badgeKey: 'perfect_score',
    title: 'Perfect Score',
    description: 'Achieved 100% accuracy on a verified assessment.',
    criteriaLabel: 'Score 100% on an assessment',
    howAchieved: 'Achieved 100% accuracy on a verified assessment. Earned by meeting the requirement: Score 100% on an assessment.',
    category: 'mastery',
    rarity: 'legendary',
    rarityRank: 4,
    awardedAt: '2026-11-27T01:00:00.000Z',
  };

  const res = buildBadgeShareText(badge, 'Ada Lovelace');
  assert.match(res.headline, /Perfect Score/);
  assert.match(res.headline, /LEGENDARY/);
  assert.match(res.caption, /Ada Lovelace unlocked/);
  assert.match(res.caption, /Perfect Score/);
  assert.ok(res.xUrl.startsWith('https://twitter.com/intent/tweet?'));
  assert.ok(res.linkedInUrl.startsWith('https://www.linkedin.com/sharing/share-offsite/?'));
});
