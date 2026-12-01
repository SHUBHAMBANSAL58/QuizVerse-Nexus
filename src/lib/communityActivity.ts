export interface TrendingActivityInput {
  category: string;
  actorId?: string;
  weight?: number;
}

export interface TrendingLeaderboardInput {
  uid: string;
  recentCategory?: string;
  completedAssessments?: number;
}

export interface TrendingCatalogInput {
  category: string;
  attemptCount?: number;
}

export interface TrendingTopicItem {
  category: string;
  activeLearners: number;
  activityCount: number;
  score: number;
  source: 'live_leaderboard' | 'community_activity' | 'catalog';
}

export interface PublicActivityStreamEntry {
  id: string;
  actorAlias: string;
  category: string;
  quizTitle: string;
  scorePct: number;
  passed: boolean;
  timestamp: string;
  source: 'firestore' | 'community';
}

const HEX_CHARS = '0123456789ABCDEF';

/**
 * Generates a deterministic, zero-PII public learner handle (e.g. "Scholar #4F9A")
 * so emails, display names, and raw UIDs are never leaked into public streams.
 */
export function anonymizeLearnerAlias(seed: string): string {
  const clean = String(seed || 'anonymous').trim() || 'anonymous';
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unsigned = h >>> 0;
  const code =
    HEX_CHARS[(unsigned >>> 12) & 0xf] +
    HEX_CHARS[(unsigned >>> 8) & 0xf] +
    HEX_CHARS[(unsigned >>> 4) & 0xf] +
    HEX_CHARS[unsigned & 0xf];
  return `Scholar #${code}`;
}

export function computeTrendingCategories(params: {
  leaderboardEntries?: TrendingLeaderboardInput[];
  activityItems?: TrendingActivityInput[];
  quizzes?: TrendingCatalogInput[];
  limit?: number;
}): TrendingTopicItem[] {
  const maxItems = Math.max(1, params.limit ?? 3);
  const buckets = new Map<
    string,
    {
      learners: Set<string>;
      activityCount: number;
      catalogWeight: number;
      hasLeaderboard: boolean;
      hasActivity: boolean;
    }
  >();

  const ensureBucket = (rawCategory: string) => {
    const category = String(rawCategory || '').trim();
    if (!category || category.toLowerCase() === 'all') return null;
    let bucket = buckets.get(category);
    if (!bucket) {
      bucket = {
        learners: new Set<string>(),
        activityCount: 0,
        catalogWeight: 0,
        hasLeaderboard: false,
        hasActivity: false,
      };
      buckets.set(category, bucket);
    }
    return bucket;
  };

  for (const entry of params.leaderboardEntries ?? []) {
    if (!entry.recentCategory) continue;
    const bucket = ensureBucket(entry.recentCategory);
    if (!bucket) continue;
    bucket.hasLeaderboard = true;
    bucket.learners.add(`lb:${entry.uid}`);
    bucket.activityCount += Math.max(1, Math.min(10, Math.round(entry.completedAssessments ?? 1)));
  }

  for (let i = 0; i < (params.activityItems ?? []).length; i++) {
    const item = params.activityItems![i];
    const bucket = ensureBucket(item.category);
    if (!bucket) continue;
    bucket.hasActivity = true;
    bucket.learners.add(item.actorId ? `act:${item.actorId}` : `anon:${i}`);
    bucket.activityCount += Math.max(1, Math.round(item.weight ?? 1));
  }

  for (const quiz of params.quizzes ?? []) {
    const bucket = ensureBucket(quiz.category);
    if (!bucket) continue;
    const count = Math.max(0, Math.round(quiz.attemptCount ?? 0));
    bucket.catalogWeight += 1 + count;
  }

  const ranked: TrendingTopicItem[] = Array.from(buckets.entries()).map(([category, b]) => {
    const activeLearners = b.learners.size;
    // Prioritize real-time leaderboard learners & recent completions, breaking cold ties via catalog activity
    const score = activeLearners * 100 + b.activityCount * 15 + b.catalogWeight;
    const source: TrendingTopicItem['source'] = b.hasLeaderboard
      ? 'live_leaderboard'
      : b.hasActivity
        ? 'community_activity'
        : 'catalog';
    return {
      category,
      activeLearners,
      activityCount: b.activityCount,
      score,
      source,
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.activeLearners !== a.activeLearners) return b.activeLearners - a.activeLearners;
    return a.category.localeCompare(b.category);
  });

  return ranked.slice(0, maxItems);
}

export function mergePublicActivityStreams(
  firestoreEvents: PublicActivityStreamEntry[],
  serverEvents: PublicActivityStreamEntry[],
  limitCount = 8,
): PublicActivityStreamEntry[] {
  const seen = new Set<string>();
  const combined: PublicActivityStreamEntry[] = [];

  for (const ev of [...firestoreEvents, ...serverEvents]) {
    if (!ev || !ev.id) continue;
    const dedupeKey = `${ev.actorAlias}|${ev.quizTitle}|${Math.round(ev.scorePct)}|${ev.timestamp.slice(0, 16)}`;
    if (seen.has(ev.id) || seen.has(dedupeKey)) continue;
    seen.add(ev.id);
    seen.add(dedupeKey);
    combined.push(ev);
  }

  combined.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
  return combined.slice(0, Math.max(1, limitCount));
}
