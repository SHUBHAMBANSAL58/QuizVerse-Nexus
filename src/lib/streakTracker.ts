export interface DailyStreakDay {
  date: string;
  weekdayLabel: string;
  dayOfMonth: string;
  isToday: boolean;
  active: boolean;
  inCurrentStreak: boolean;
}

export interface StreakMilestoneTier {
  days: number;
  label: string;
  unlocked: boolean;
  progressPct: number;
}

export interface DailyStreakSummary {
  streakDays: number;
  bestStreakDays: number;
  lastActiveDate: string;
  activeDates: string[];
  completedToday: boolean;
  days: DailyStreakDay[];
  milestones: StreakMilestoneTier[];
  nextMilestone: { days: number; label: string; remainingDays: number } | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const STREAK_MILESTONES: Array<{ days: number; label: string }> = [
  { days: 3, label: '3-Day Spark' },
  { days: 7, label: '7-Day Momentum' },
  { days: 14, label: '14-Day Vanguard' },
  { days: 30, label: '30-Day Titan' },
];

export function normalizeIsoDate(input: string | null | undefined): string {
  const clean = String(input || '').trim().slice(0, 10);
  return ISO_DATE_RE.test(clean) ? clean : '';
}

export function addUtcDays(isoDate: string, deltaDays: number): string {
  const normalized = normalizeIsoDate(isoDate);
  if (!normalized) return '';
  const [y, m, d] = normalized.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function computeLongestConsecutiveRun(dates: string[]): number {
  const uniqueSorted = Array.from(
    new Set(dates.map(normalizeIsoDate).filter(Boolean)),
  ).sort();
  if (uniqueSorted.length === 0) return 0;

  let best = 1;
  let current = 1;
  for (let i = 1; i < uniqueSorted.length; i++) {
    const expectedNext = addUtcDays(uniqueSorted[i - 1], 1);
    if (uniqueSorted[i] === expectedNext) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 1;
    }
  }
  return best;
}

export function buildDailyStreakSummary(params: {
  streakDays: number;
  bestStreakDays?: number;
  lastActiveDate?: string | null;
  activeDates?: string[];
  referenceDate?: string;
  windowDays?: number;
}): DailyStreakSummary {
  const todayIso =
    normalizeIsoDate(params.referenceDate) || new Date().toISOString().slice(0, 10);
  const windowDays = Math.max(5, Math.min(14, Math.round(params.windowDays ?? 7)));

  const streakDays = Math.max(0, Math.min(3650, Math.round(Number(params.streakDays) || 0)));
  const lastActiveDate = normalizeIsoDate(params.lastActiveDate);

  const activeSet = new Set<string>();
  for (const raw of params.activeDates ?? []) {
    const normalized = normalizeIsoDate(raw);
    if (normalized) activeSet.add(normalized);
  }
  if (lastActiveDate) {
    activeSet.add(lastActiveDate);
  }

  // Synthesize consecutive streak days backwards from anchor date so visual streak markers always stay consistent
  const streakEndAnchor = lastActiveDate || (streakDays > 0 ? todayIso : '');
  const streakDateSet = new Set<string>();
  if (streakDays > 0 && streakEndAnchor) {
    const capped = Math.min(streakDays, 31);
    for (let offset = 0; offset < capped; offset++) {
      const d = addUtcDays(streakEndAnchor, -offset);
      if (d) {
        streakDateSet.add(d);
        activeSet.add(d);
      }
    }
  }

  const sanitizedActiveDates = Array.from(activeSet).sort().slice(-31);
  const longestFromDates = computeLongestConsecutiveRun(sanitizedActiveDates);
  const bestStreakDays = Math.max(
    streakDays,
    Math.max(0, Math.min(3650, Math.round(Number(params.bestStreakDays) || 0))),
    longestFromDates,
  );

  const completedToday = activeSet.has(todayIso);

  const days: DailyStreakDay[] = [];
  for (let i = windowDays - 1; i >= 0; i--) {
    const iso = addUtcDays(todayIso, -i);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const weekdayLabel = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    days.push({
      date: iso,
      weekdayLabel,
      dayOfMonth: String(d),
      isToday: iso === todayIso,
      active: activeSet.has(iso),
      inCurrentStreak: streakDateSet.has(iso),
    });
  }

  const milestones: StreakMilestoneTier[] = STREAK_MILESTONES.map((tier) => ({
    days: tier.days,
    label: tier.label,
    unlocked: bestStreakDays >= tier.days || streakDays >= tier.days,
    progressPct: Math.min(100, Math.round((streakDays / tier.days) * 100)),
  }));

  const nextTier = STREAK_MILESTONES.find((t) => streakDays < t.days) ?? null;
  const nextMilestone = nextTier
    ? {
        days: nextTier.days,
        label: nextTier.label,
        remainingDays: Math.max(1, nextTier.days - streakDays),
      }
    : null;

  return {
    streakDays,
    bestStreakDays,
    lastActiveDate: streakEndAnchor || '',
    activeDates: sanitizedActiveDates,
    completedToday,
    days,
    milestones,
    nextMilestone,
  };
}
