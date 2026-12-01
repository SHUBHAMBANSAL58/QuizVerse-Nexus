import type { AttemptSummary } from '../types/quiz';
import type { CloudStudyNote } from '../lib/firebase';

const HISTORY_CACHE_PREFIX = 'qvn_offline_history_';
const NOTES_CACHE_PREFIX = 'qvn_offline_notes_';

export function saveOfflineQuizHistory(userId: string, attempts: AttemptSummary[]) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${HISTORY_CACHE_PREFIX}${userId}`,
      JSON.stringify({
        cachedAt: new Date().toISOString(),
        attempts: attempts.slice(0, 50),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadOfflineQuizHistory(userId: string): {
  cachedAt: string | null;
  attempts: AttemptSummary[];
} {
  if (typeof window === 'undefined' || !userId) return { cachedAt: null, attempts: [] };
  try {
    const raw = window.localStorage.getItem(`${HISTORY_CACHE_PREFIX}${userId}`);
    if (!raw) return { cachedAt: null, attempts: [] };
    const parsed = JSON.parse(raw) as { cachedAt?: string; attempts?: AttemptSummary[] };
    return {
      cachedAt: parsed.cachedAt || null,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
    };
  } catch {
    return { cachedAt: null, attempts: [] };
  }
}

export function saveOfflineStudyNotes(userId: string, notes: CloudStudyNote[]) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${NOTES_CACHE_PREFIX}${userId}`,
      JSON.stringify({
        cachedAt: new Date().toISOString(),
        notes: notes.slice(0, 50),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadOfflineStudyNotes(userId: string): {
  cachedAt: string | null;
  notes: CloudStudyNote[];
} {
  if (typeof window === 'undefined' || !userId) return { cachedAt: null, notes: [] };
  try {
    const raw = window.localStorage.getItem(`${NOTES_CACHE_PREFIX}${userId}`);
    if (!raw) return { cachedAt: null, notes: [] };
    const parsed = JSON.parse(raw) as { cachedAt?: string; notes?: CloudStudyNote[] };
    return {
      cachedAt: parsed.cachedAt || null,
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    };
  } catch {
    return { cachedAt: null, notes: [] };
  }
}
