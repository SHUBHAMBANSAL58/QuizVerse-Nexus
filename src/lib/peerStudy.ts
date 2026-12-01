export type StudyMaterialType = 'note' | 'excerpt' | 'link' | 'question_prompt';

export interface PeerStudyMaterial {
  id: string;
  title: string;
  type: StudyMaterialType;
  content: string;
  url: string;
  authorId: string;
  authorName: string;
  updatedAt: string;
}

export interface PeerStudyAnnotation {
  id: string;
  userId: string;
  userName: string;
  body: string;
  materialId: string | null;
  createdAt: string;
}

export interface PeerStudyParticipant {
  userId: string;
  userName: string;
  role: string;
  connected: boolean;
  joinedAt: string;
}

export interface PeerStudyRoomState {
  id: string;
  roomCode: string;
  title: string;
  topic: string;
  hostUserId: string;
  hostName: string;
  hasPasscode: boolean;
  expiresAt: string;
  status: 'active' | 'expired' | 'closed';
  activeMaterialId: string | null;
  materials: PeerStudyMaterial[];
  annotations: PeerStudyAnnotation[];
  participants: PeerStudyParticipant[];
  createdAt: string;
}

export interface PeerStudyRoomSummary {
  id: string;
  roomCode: string;
  title: string;
  topic: string;
  hostUserId: string;
  hostName: string;
  hasPasscode: boolean;
  expiresAt: string;
  status: 'active' | 'expired' | 'closed';
  materialCount: number;
  participantCount: number;
  createdAt: string;
}

export function sanitizeStudyHttpUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function normalizeStudyMaterialInput(input: {
  title?: unknown;
  type?: unknown;
  content?: unknown;
  url?: unknown;
}):
  | {
      ok: true;
      value: { title: string; type: StudyMaterialType; content: string; url: string };
    }
  | { ok: false; error: string } {
  const title = String(input.title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const rawType = String(input.type || 'note').trim();
  const type: StudyMaterialType =
    rawType === 'note' || rawType === 'excerpt' || rawType === 'link' || rawType === 'question_prompt'
      ? rawType
      : 'note';
  const content = String(input.content || '').trim().slice(0, 4000);
  const rawUrl = String(input.url || '').trim();
  const safeUrl = rawUrl ? sanitizeStudyHttpUrl(rawUrl) : '';

  if (title.length < 2) {
    return { ok: false, error: 'Material title must be at least 2 characters.' };
  }
  if (rawUrl && !safeUrl) {
    return { ok: false, error: 'Reference links must use a valid http:// or https:// URL.' };
  }
  if (type === 'link' && !safeUrl) {
    return { ok: false, error: 'Link materials require a valid http:// or https:// URL.' };
  }
  if (!content && !safeUrl) {
    return { ok: false, error: 'Provide study material content or a reference URL.' };
  }

  return {
    ok: true,
    value: {
      title,
      type,
      content: content || safeUrl,
      url: safeUrl,
    },
  };
}

export function computeRemainingSeconds(expiresAtIso: string, nowMs = Date.now()): number {
  const expMs = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(expMs)) return 0;
  return Math.max(0, Math.floor((expMs - nowMs) / 1000));
}

export function formatCountdownSeconds(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(remSec)}`;
  }
  return `${pad(mins)}:${pad(remSec)}`;
}

export function upsertStudyMaterial(
  materials: PeerStudyMaterial[],
  incoming: PeerStudyMaterial,
): PeerStudyMaterial[] {
  const idx = materials.findIndex((m) => m.id === incoming.id);
  if (idx === -1) {
    return [...materials, incoming];
  }
  const next = [...materials];
  next[idx] = incoming;
  return next;
}

export function appendStudyAnnotation(
  annotations: PeerStudyAnnotation[],
  incoming: PeerStudyAnnotation,
): PeerStudyAnnotation[] {
  if (annotations.some((a) => a.id === incoming.id)) {
    return annotations;
  }
  return [...annotations, incoming].slice(-120);
}
