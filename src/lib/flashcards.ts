export type FlashcardConfidence = 'again' | 'hard' | 'good' | 'easy';

export interface FlashcardItem {
  id: string;
  topic: string;
  front: string;
  back: string;
  hint: string;
  sourceNoteTitle: string;
  tags: string[];
  masteryLevel: number;
  reviewCount: number;
  lastRating: FlashcardConfidence | null;
  nextReviewAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardDraft {
  tempId: string;
  topic: string;
  front: string;
  back: string;
  hint: string;
  sourceNoteTitle: string;
  tags: string[];
}

function cleanText(raw: string, maxLen: number): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function stripBulletPrefix(line: string): string {
  return line
    .replace(/^\s*[-*•+]\s+/, '')
    .replace(/^\s*\d+[.)]\s+/, '')
    .trim();
}

export function extractFlashcardsFromStudyNotes(
  rawNotes: string,
  defaultTopic = 'Study Notes',
  sourceNoteTitle = 'Manual Study Notes',
): FlashcardDraft[] {
  const normalizedTopic = cleanText(defaultTopic, 80) || 'Study Notes';
  const normalizedSource = cleanText(sourceNoteTitle, 120) || 'Manual Study Notes';
  const lines = String(rawNotes || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  const drafts: FlashcardDraft[] = [];
  const seenFronts = new Set<string>();
  let currentHeading = normalizedTopic;
  let pendingQuestion: string | null = null;

  const pushCard = (frontRaw: string, backRaw: string, hintRaw = '', topicRaw = currentHeading) => {
    const front = cleanText(frontRaw, 280);
    const back = cleanText(backRaw, 1200);
    const hint = cleanText(hintRaw, 200);
    const topic = cleanText(topicRaw, 80) || normalizedTopic;
    if (front.length < 3 || back.length < 2) return;
    const key = front.toLowerCase();
    if (seenFronts.has(key)) return;
    seenFronts.add(key);
    drafts.push({
      tempId: `draft-${drafts.length + 1}`,
      topic,
      front,
      back,
      hint,
      sourceNoteTitle: normalizedSource,
      tags: topic !== normalizedTopic ? [normalizedTopic, topic] : [topic],
    });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) {
      pendingQuestion = null;
      continue;
    }

    // Markdown heading updates active topic context
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      currentHeading = cleanText(headingMatch[1].replace(/[*_`]/g, ''), 80) || normalizedTopic;
      pendingQuestion = null;
      continue;
    }

    const stripped = stripBulletPrefix(line);

    // Explicit Q: / A: pairs
    const qMatch = stripped.match(/^(?:Q|Question)\s*[:\-]\s*(.+)$/i);
    if (qMatch) {
      pendingQuestion = qMatch[1].trim();
      continue;
    }
    const aMatch = stripped.match(/^(?:A|Answer)\s*[:\-]\s*(.+)$/i);
    if (aMatch && pendingQuestion) {
      pushCard(pendingQuestion, aMatch[1].trim(), `Topic: ${currentHeading}`);
      pendingQuestion = null;
      continue;
    }

    // Double-colon or arrow flashcard syntax: "Term :: Definition" or "Term => Definition"
    const explicitSepMatch = stripped.match(/^([^:=>]{2,110}?)\s*(?:::|=>|->|—|–)\s*(.{3,})$/);
    if (explicitSepMatch) {
      const term = explicitSepMatch[1].replace(/[*_`]/g, '').trim();
      const definition = explicitSepMatch[2].trim();
      if (term.length >= 2 && definition.length >= 3) {
        pushCard(`What is ${term}?`, definition, `Context: ${currentHeading}`);
        continue;
      }
    }

    // Colon definition syntax: "Term: Definition" (avoiding URLs like http:// or https://)
    const colonMatch = stripped.match(/^([A-Za-z0-9][A-Za-z0-9\s/().,'+\-]{1,95}?):\s+(.{4,})$/);
    if (colonMatch && !/^https?$/i.test(colonMatch[1].trim())) {
      const term = colonMatch[1].replace(/[*_`]/g, '').trim();
      const definition = colonMatch[2].trim();
      pushCard(
        term.endsWith('?') ? term : `Define or explain: ${term}`,
        definition,
        `Topic: ${currentHeading}`,
      );
      continue;
    }

    // Prose sentence fallback with structural relational verb
    const proseMatch = stripped.match(
      /^([A-Z][A-Za-z0-9\s\-()]{2,70}?)\s+(is defined as|refers to|means|guarantees|computes|prevents|enforces)\s+(.{6,})$/,
    );
    if (proseMatch) {
      const subject = proseMatch[1].trim();
      const predicate = `${proseMatch[2].trim()} ${proseMatch[3].trim()}`;
      pushCard(`How does ${subject} work / what does it mean?`, predicate, `Topic: ${currentHeading}`);
    }
  }

  return drafts.slice(0, 40);
}

export function computeNextFlashcardReview(
  current: { masteryLevel: number; reviewCount: number },
  rating: FlashcardConfidence,
  nowMs = Date.now(),
): {
  masteryLevel: number;
  reviewCount: number;
  nextReviewAt: string;
  intervalHours: number;
} {
  const prevMastery = Math.max(0, Math.min(100, Number(current.masteryLevel) || 0));
  const prevCount = Math.max(0, Math.floor(Number(current.reviewCount) || 0));
  const nextCount = prevCount + 1;

  let masteryLevel = prevMastery;
  let intervalHours = 24;

  switch (rating) {
    case 'again':
      masteryLevel = Math.max(0, prevMastery - 25);
      intervalHours = 0.25;
      break;
    case 'hard':
      masteryLevel = Math.min(100, prevMastery + 8);
      intervalHours = 6;
      break;
    case 'good':
      masteryLevel = Math.min(100, Math.max(25, prevMastery + 18));
      intervalHours = nextCount <= 1 ? 24 : nextCount === 2 ? 48 : 72;
      break;
    case 'easy':
      masteryLevel = Math.min(100, Math.max(45, prevMastery + 28));
      intervalHours = nextCount <= 1 ? 72 : 168;
      break;
  }

  const nextReviewAt = new Date(nowMs + intervalHours * 3600 * 1000).toISOString();
  return {
    masteryLevel,
    reviewCount: nextCount,
    nextReviewAt,
    intervalHours,
  };
}

export function filterAndOrderFlashcards(
  cards: FlashcardItem[],
  options: { topic?: string; query?: string; dueOnly?: boolean; nowMs?: number } = {},
): FlashcardItem[] {
  const topicFilter = (options.topic || 'All').trim();
  const query = (options.query || '').trim().toLowerCase();
  const nowMs = options.nowMs ?? Date.now();

  return cards
    .filter((card) => {
      if (topicFilter && topicFilter !== 'All' && card.topic !== topicFilter) {
        return false;
      }
      if (options.dueOnly) {
        const dueMs = new Date(card.nextReviewAt).getTime();
        if (Number.isFinite(dueMs) && dueMs > nowMs) {
          return false;
        }
      }
      if (query) {
        const hay = `${card.topic} ${card.front} ${card.back} ${card.sourceNoteTitle} ${card.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aDue = new Date(a.nextReviewAt).getTime();
      const bDue = new Date(b.nextReviewAt).getTime();
      if (aDue !== bDue) return aDue - bDue;
      return a.masteryLevel - b.masteryLevel;
    });
}

export function summarizeDeckStats(
  cards: FlashcardItem[],
  nowMs = Date.now(),
): {
  total: number;
  mastered: number;
  due: number;
  avgMasteryPct: number;
  topics: string[];
} {
  if (cards.length === 0) {
    return { total: 0, mastered: 0, due: 0, avgMasteryPct: 0, topics: [] };
  }
  let mastered = 0;
  let due = 0;
  let masterySum = 0;
  const topicSet = new Set<string>();

  for (const card of cards) {
    masterySum += card.masteryLevel;
    if (card.masteryLevel >= 80) mastered += 1;
    const dueMs = new Date(card.nextReviewAt).getTime();
    if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
      due += 1;
    }
    if (card.topic) topicSet.add(card.topic);
  }

  return {
    total: cards.length,
    mastered,
    due,
    avgMasteryPct: Math.round(masterySum / cards.length),
    topics: Array.from(topicSet).sort(),
  };
}
