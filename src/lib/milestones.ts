export interface ProgressToastItem {
  id: string;
  kind: 'achievement' | 'milestone';
  title: string;
  description: string;
  badgeLabel: string;
}

export interface ProgressMilestone {
  key: string;
  title: string;
  description: string;
  badgeLabel: string;
}

export function computeAccuracyTrendDelta(
  accuracyTrend: Array<{ percentage: number }>,
): number {
  if (accuracyTrend.length < 2) return 0;
  const latest = Number(accuracyTrend[accuracyTrend.length - 1]?.percentage ?? 0);
  const previousSlice = accuracyTrend.slice(0, -1);
  const previousAvg =
    previousSlice.reduce((sum, item) => sum + Number(item.percentage || 0), 0) /
    previousSlice.length;
  return Math.max(-100, Math.min(100, Math.round(latest - previousAvg)));
}

export function evaluateProgressMilestones(params: {
  overallAccuracy: number;
  completedCount: number;
  level: number;
  streakDays: number;
  xp: number;
}): ProgressMilestone[] {
  const milestones: ProgressMilestone[] = [];
  const { overallAccuracy, completedCount, level, streakDays, xp } = params;

  if (completedCount >= 1) {
    milestones.push({
      key: 'milestone:assessments:1',
      title: 'First Assessment Milestone',
      description: 'Completed your first graded assessment in Intelligence Hub.',
      badgeLabel: '1 Assessment',
    });
  }
  if (completedCount >= 3) {
    milestones.push({
      key: 'milestone:assessments:3',
      title: 'Momentum Builder',
      description: 'Completed 3 assessments — your personalized Learning Feed is now calibrated.',
      badgeLabel: '3 Assessments',
    });
  }
  if (completedCount >= 5) {
    milestones.push({
      key: 'milestone:assessments:5',
      title: 'Curriculum Explorer',
      description: 'Reached 5 completed assessments across QuizVerse Nexus.',
      badgeLabel: '5 Assessments',
    });
  }
  if (completedCount >= 10) {
    milestones.push({
      key: 'milestone:assessments:10',
      title: 'Decathlon Scholar',
      description: 'Completed 10 verified assessments with full telemetry history.',
      badgeLabel: '10 Assessments',
    });
  }

  if (level >= 2) {
    milestones.push({
      key: 'milestone:level:2',
      title: 'Level 2 Practitioner',
      description: `Advanced to Level ${level} (${xp} XP) in your Intelligence Hub rank.`,
      badgeLabel: `Lv.${level}`,
    });
  }
  if (level >= 5) {
    milestones.push({
      key: 'milestone:level:5',
      title: 'Level 5 Strategist',
      description: `Reached Level ${level} mastery standing with ${xp} XP.`,
      badgeLabel: `Lv.${level}`,
    });
  }

  if (streakDays >= 3) {
    milestones.push({
      key: 'milestone:streak:3',
      title: '3-Day Consistency Streak',
      description: 'Sustained a 3-day active learning streak on your mission calendar.',
      badgeLabel: '3d Streak',
    });
  }
  if (streakDays >= 7) {
    milestones.push({
      key: 'milestone:streak:7',
      title: '7-Day Mission Mastery',
      description: 'Maintained a full week of daily learning consistency.',
      badgeLabel: '7d Streak',
    });
  }

  if (completedCount >= 2 && overallAccuracy >= 80) {
    milestones.push({
      key: 'milestone:accuracy:80',
      title: '80%+ Mastery Honors',
      description: `Achieved ${overallAccuracy}% overall accuracy across completed assessments.`,
      badgeLabel: `${overallAccuracy}% Mastery`,
    });
  }

  return milestones;
}

export interface AchievementToastInput {
  badgeKey: string;
  title: string;
  description: string;
  awardedAt?: string;
}

export function diffNewProgressToasts(params: {
  achievements: AchievementToastInput[];
  milestones: ProgressMilestone[];
  seenKeys: Set<string>;
}): { newToasts: ProgressToastItem[]; allKeys: string[] } {
  const newToasts: ProgressToastItem[] = [];
  const allKeys = new Set<string>(params.seenKeys);

  for (const ach of params.achievements) {
    const key = `ach:${ach.badgeKey}`;
    allKeys.add(key);
    if (!params.seenKeys.has(key)) {
      newToasts.push({
        id: key,
        kind: 'achievement',
        title: ach.title,
        description: ach.description,
        badgeLabel: 'Achievement',
      });
    }
  }

  for (const ms of params.milestones) {
    allKeys.add(ms.key);
    if (!params.seenKeys.has(ms.key)) {
      newToasts.push({
        id: ms.key,
        kind: 'milestone',
        title: ms.title,
        description: ms.description,
        badgeLabel: ms.badgeLabel,
      });
    }
  }

  return {
    newToasts,
    allKeys: Array.from(allKeys),
  };
}
