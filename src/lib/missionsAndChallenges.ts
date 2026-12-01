import type { WeeklyChallengeRecord } from '../types/quiz';

export interface MissionCalendarDay {
  dateIso: string;
  dayOfMonth: number;
  label: string;
  status: 'completed' | 'missed' | 'today_pending' | 'upcoming';
}

export function buildThirtyDayMissionCalendar(params: {
  activeDates: string[];
  todayIso?: string;
}): MissionCalendarDay[] {
  const todayStr =
    params.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(params.todayIso)
      ? params.todayIso
      : new Date().toISOString().slice(0, 10);

  const [y, m, d] = todayStr.split('-').map(Number);
  const todayUtc = Date.UTC(y, m - 1, d);
  const activeSet = new Set(params.activeDates);

  const days: MissionCalendarDay[] = [];
  // 24 past days + today + 5 upcoming days = 30-day window
  for (let offset = -24; offset <= 5; offset++) {
    const dt = new Date(todayUtc + offset * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    let status: MissionCalendarDay['status'];
    if (offset > 0) {
      status = 'upcoming';
    } else if (offset === 0) {
      status = activeSet.has(iso) ? 'completed' : 'today_pending';
    } else {
      status = activeSet.has(iso) ? 'completed' : 'missed';
    }
    days.push({
      dateIso: iso,
      dayOfMonth: dt.getUTCDate(),
      label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      status,
    });
  }
  return days;
}

export interface WeeklyChallengeTemplate {
  id: string;
  title: string;
  description: string;
  target: number;
  metric: WeeklyChallengeRecord['metric'];
  xpReward: number;
}

export const WEEKLY_CHALLENGES_CATALOG: WeeklyChallengeTemplate[] = [
  {
    id: 'wc-sprint-3',
    title: 'Triple Assessment Sprint',
    description: 'Complete 3 verified assessments across any category this week.',
    target: 3,
    metric: 'attempts',
    xpReward: 150,
  },
  {
    id: 'wc-mastery-80',
    title: 'Precision Mastery Club',
    description: 'Score 80% or higher on 2 distinct assessments.',
    target: 2,
    metric: 'high_scores',
    xpReward: 200,
  },
  {
    id: 'wc-arena-duel',
    title: 'Live Collaborative Challenger',
    description: 'Participate in 2 Live Arena, Study Room, or Quiz Duel sessions.',
    target: 2,
    metric: 'duels_or_arena',
    xpReward: 175,
  },
];

export function evaluateWeeklyChallengeProgress(params: {
  completedAssessments: number;
  highScoreAssessments: number;
  duelsAndArenaCount: number;
  deadlineIso: string;
}): WeeklyChallengeRecord[] {
  return WEEKLY_CHALLENGES_CATALOG.map((item) => {
    const rawProgress =
      item.metric === 'attempts'
        ? params.completedAssessments
        : item.metric === 'high_scores'
          ? params.highScoreAssessments
          : params.duelsAndArenaCount;
    const progress = Math.min(item.target, Math.max(0, rawProgress));
    return {
      ...item,
      progress,
      deadlineIso: params.deadlineIso,
      completed: progress >= item.target,
    };
  });
}
