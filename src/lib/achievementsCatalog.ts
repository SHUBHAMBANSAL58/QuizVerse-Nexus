import type { AchievementRecord } from '../types/quiz';

export type BadgeRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type BadgeSortKey = 'date' | 'rarity' | 'category';

export const RARITY_RANK: Record<BadgeRarity, number> = {
  common: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

export interface AchievementMilestoneDef {
  badgeKey: string;
  title: string;
  description: string;
  criteriaLabel: string;
  category: 'mastery' | 'consistency' | 'speed' | 'creation';
  rarity: BadgeRarity;
  targetValue: number;
}

export interface AchievementProgressItem extends AchievementMilestoneDef {
  unlocked: boolean;
  awardedAt: string | null;
  currentValue: number;
  progressPct: number;
}

export const ACHIEVEMENT_MILESTONES: AchievementMilestoneDef[] = [
  {
    badgeKey: 'first_quiz',
    title: 'First Assessment Complete',
    description: 'Submitted your first verified assessment.',
    criteriaLabel: 'Complete 1 assessment',
    category: 'mastery',
    rarity: 'common',
    targetValue: 1,
  },
  {
    badgeKey: 'perfect_score',
    title: 'Perfect Score',
    description: 'Achieved 100% accuracy on a verified assessment.',
    criteriaLabel: 'Score 100% on an assessment',
    category: 'mastery',
    rarity: 'legendary',
    targetValue: 100,
  },
  {
    badgeKey: 'consistent_learner',
    title: 'Consistent Learner',
    description: 'Maintained a 3-day learning streak or completed at least 3 verified assessments.',
    criteriaLabel: '3 assessments or 3-day streak',
    category: 'consistency',
    rarity: 'rare',
    targetValue: 3,
  },
  {
    badgeKey: 'high_mastery',
    title: 'Mastery Scholar',
    description: 'Sustained an overall accuracy of 80% or higher across completed assessments.',
    criteriaLabel: '80% overall accuracy',
    category: 'mastery',
    rarity: 'epic',
    targetValue: 80,
  },
  {
    badgeKey: 'speed_master',
    title: 'Speed Master',
    description: 'Passed an assessment with rapid average response pace.',
    criteriaLabel: 'Pass under target pace',
    category: 'speed',
    rarity: 'epic',
    targetValue: 1,
  },
  {
    badgeKey: 'quiz_creator',
    title: 'Quiz Architect',
    description: 'Created your first assessment in Studio.',
    criteriaLabel: 'Author 1 quiz in Studio',
    category: 'creation',
    rarity: 'rare',
    targetValue: 1,
  },
  {
    badgeKey: 'seven_day_streak',
    title: 'Seven-Day Streak',
    description: 'Completed assessments across 7 consecutive days.',
    criteriaLabel: '7-day active streak',
    category: 'consistency',
    rarity: 'legendary',
    targetValue: 7,
  },
];

export function evaluateAchievementProgress(params: {
  unlockedRecords: AchievementRecord[];
  completedCount: number;
  overallAccuracy: number;
  bestAttemptPct: number;
  streakDays: number;
  createdQuizCount: number;
}): AchievementProgressItem[] {
  const byKey = new Map<string, AchievementRecord>();
  for (const r of params.unlockedRecords) {
    byKey.set(r.badgeKey, r);
  }

  return ACHIEVEMENT_MILESTONES.map((def) => {
    const earned = byKey.get(def.badgeKey);
    let currentValue = 0;

    switch (def.badgeKey) {
      case 'first_quiz':
        currentValue = Math.min(def.targetValue, params.completedCount);
        break;
      case 'perfect_score':
        currentValue = earned ? 100 : Math.min(100, Math.round(params.bestAttemptPct));
        break;
      case 'consistent_learner':
        currentValue = Math.min(
          def.targetValue,
          Math.max(params.completedCount, params.streakDays),
        );
        break;
      case 'high_mastery':
        currentValue = earned
          ? Math.max(80, Math.round(params.overallAccuracy))
          : Math.min(80, Math.round(params.overallAccuracy));
        break;
      case 'speed_master':
        currentValue = earned ? 1 : 0;
        break;
      case 'quiz_creator':
        currentValue = earned ? 1 : Math.min(1, params.createdQuizCount);
        break;
      case 'seven_day_streak':
        currentValue = Math.min(def.targetValue, params.streakDays);
        break;
    }

    const unlocked = Boolean(earned);
    const progressPct = unlocked
      ? 100
      : Math.max(0, Math.min(99, Math.round((currentValue / def.targetValue) * 100)));

    return {
      ...def,
      unlocked,
      awardedAt: earned?.awardedAt ?? null,
      currentValue,
      progressPct,
    };
  });
}

export interface EarnedBadgeShowcaseItem {
  badgeKey: string;
  title: string;
  description: string;
  criteriaLabel: string;
  howAchieved: string;
  category: 'mastery' | 'consistency' | 'speed' | 'creation';
  rarity: BadgeRarity;
  rarityRank: number;
  awardedAt: string;
}

export function buildEarnedBadgeGallery(records: AchievementRecord[]): EarnedBadgeShowcaseItem[] {
  const catalogByKey = new Map<string, AchievementMilestoneDef>();
  for (const def of ACHIEVEMENT_MILESTONES) {
    catalogByKey.set(def.badgeKey, def);
  }

  const deduped = new Map<string, AchievementRecord>();
  for (const record of records) {
    if (!record || !record.badgeKey) continue;
    const existing = deduped.get(record.badgeKey);
    if (!existing) {
      deduped.set(record.badgeKey, record);
      continue;
    }
    const existingMs = Date.parse(existing.awardedAt || '') || 0;
    const nextMs = Date.parse(record.awardedAt || '') || 0;
    if (nextMs > existingMs) {
      deduped.set(record.badgeKey, record);
    }
  }

  const gallery: EarnedBadgeShowcaseItem[] = [];
  for (const record of deduped.values()) {
    const def = catalogByKey.get(record.badgeKey);
    const title = def?.title || record.title || record.badgeKey;
    const description = record.description || def?.description || 'Verified platform milestone achieved.';
    const criteriaLabel = def?.criteriaLabel || 'Verified milestone';
    const category = def?.category || 'mastery';
    const rarity: BadgeRarity = def?.rarity || 'rare';
    const howAchieved = def
      ? `${def.description} Earned by meeting the requirement: ${def.criteriaLabel}.`
      : description;

    gallery.push({
      badgeKey: record.badgeKey,
      title,
      description,
      criteriaLabel,
      howAchieved,
      category,
      rarity,
      rarityRank: RARITY_RANK[rarity],
      awardedAt: record.awardedAt || '',
    });
  }

  return sortAndFilterEarnedBadges(gallery, { category: 'all', sortBy: 'date' });
}

export function sortAndFilterEarnedBadges(
  gallery: EarnedBadgeShowcaseItem[],
  opts: {
    category?: 'all' | EarnedBadgeShowcaseItem['category'];
    rarity?: 'all' | BadgeRarity;
    sortBy: BadgeSortKey;
  },
): EarnedBadgeShowcaseItem[] {
  const filtered = gallery.filter((item) => {
    if (opts.category && opts.category !== 'all' && item.category !== opts.category) {
      return false;
    }
    if (opts.rarity && opts.rarity !== 'all' && item.rarity !== opts.rarity) {
      return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    const msA = Date.parse(a.awardedAt || '') || 0;
    const msB = Date.parse(b.awardedAt || '') || 0;

    if (opts.sortBy === 'rarity') {
      if (b.rarityRank !== a.rarityRank) return b.rarityRank - a.rarityRank;
      if (msB !== msA) return msB - msA;
      return a.title.localeCompare(b.title);
    }

    if (opts.sortBy === 'category') {
      const catCmp = a.category.localeCompare(b.category);
      if (catCmp !== 0) return catCmp;
      if (b.rarityRank !== a.rarityRank) return b.rarityRank - a.rarityRank;
      return a.title.localeCompare(b.title);
    }

    if (msB !== msA) return msB - msA;
    return b.rarityRank - a.rarityRank;
  });
}
