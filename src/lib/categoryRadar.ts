export interface CategoryMasteryItem {
  category: string;
  masteryPct: number;
  attempts: number;
}

export interface CategoryRadarAxis {
  category: string;
  shortLabel: string;
  masteryPct: number;
  attempts: number;
  attempted: boolean;
  status: 'strength' | 'developing' | 'weakness' | 'unattempted';
}

export interface CategoryRadarSummary {
  axes: CategoryRadarAxis[];
  strengths: CategoryRadarAxis[];
  weaknesses: CategoryRadarAxis[];
  attemptedCount: number;
  overallCategoryAvg: number;
}

const DEFAULT_PLATFORM_CATEGORIES = [
  'Computer Science',
  'Cybersecurity',
  'Mathematics',
  'Physics',
];

function shortenCategoryLabel(label: string): string {
  const clean = label.trim();
  if (clean.length <= 16) return clean;
  if (clean.toLowerCase() === 'computer science') return 'Comp. Science';
  return `${clean.slice(0, 14).trimEnd()}…`;
}

export function classifyCategoryStatus(
  masteryPct: number,
  attempted: boolean,
): CategoryRadarAxis['status'] {
  if (!attempted) return 'unattempted';
  if (masteryPct >= 75) return 'strength';
  if (masteryPct >= 60) return 'developing';
  return 'weakness';
}

export function buildCategoryRadarSummary(
  categoryMastery: CategoryMasteryItem[],
  availableCategories: string[] = [],
  maxAxes = 8,
): CategoryRadarSummary {
  const byCategory = new Map<string, CategoryMasteryItem>();

  for (const item of categoryMastery) {
    const name = item.category.trim();
    if (!name) continue;
    byCategory.set(name.toLowerCase(), {
      category: name,
      masteryPct: Math.max(0, Math.min(100, Math.round(item.masteryPct))),
      attempts: Math.max(0, Math.round(item.attempts)),
    });
  }

  const orderedNames: string[] = [];
  const seenLower = new Set<string>();

  const pushUnique = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    orderedNames.push(byCategory.get(key)?.category ?? trimmed);
  };

  // Prioritize categories the user has actually attempted, sorted by mastery descending
  const sortedAttempted = Array.from(byCategory.values()).sort(
    (a, b) => b.masteryPct - a.masteryPct || b.attempts - a.attempts || a.category.localeCompare(b.category),
  );
  for (const item of sortedAttempted) {
    pushUnique(item.category);
  }

  // Fill remaining radar spokes with available platform categories so radar has >= 3 axes
  for (const cat of availableCategories) {
    if (orderedNames.length >= maxAxes) break;
    pushUnique(cat);
  }
  for (const cat of DEFAULT_PLATFORM_CATEGORIES) {
    if (orderedNames.length >= Math.max(4, Math.min(maxAxes, DEFAULT_PLATFORM_CATEGORIES.length))) {
      break;
    }
    pushUnique(cat);
  }

  const axes: CategoryRadarAxis[] = orderedNames.slice(0, maxAxes).map((name) => {
    const match = byCategory.get(name.toLowerCase());
    const attempted = Boolean(match && match.attempts > 0);
    const masteryPct = attempted ? match!.masteryPct : 0;
    const attempts = attempted ? match!.attempts : 0;
    return {
      category: name,
      shortLabel: shortenCategoryLabel(name),
      masteryPct,
      attempts,
      attempted,
      status: classifyCategoryStatus(masteryPct, attempted),
    };
  });

  const attemptedAxes = axes.filter((a) => a.attempted);
  const strengths = attemptedAxes
    .filter((a) => a.masteryPct >= 75)
    .sort((a, b) => b.masteryPct - a.masteryPct);

  // If user has attempts >= 60-74% and none >= 75%, surface their highest attempted category as relative strength
  if (strengths.length === 0 && attemptedAxes.length > 0) {
    const top = [...attemptedAxes].sort((a, b) => b.masteryPct - a.masteryPct)[0];
    if (top.masteryPct >= 50) {
      strengths.push(top);
    }
  }

  const weaknesses = attemptedAxes
    .filter((a) => a.masteryPct < 65)
    .sort((a, b) => a.masteryPct - b.masteryPct);

  const overallCategoryAvg =
    attemptedAxes.length > 0
      ? Math.round(
          (attemptedAxes.reduce((sum, a) => sum + a.masteryPct, 0) / attemptedAxes.length) * 10,
        ) / 10
      : 0;

  return {
    axes,
    strengths,
    weaknesses,
    attemptedCount: attemptedAxes.length,
    overallCategoryAvg,
  };
}
