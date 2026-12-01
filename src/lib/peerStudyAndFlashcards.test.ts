import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextFlashcardReview,
  extractFlashcardsFromStudyNotes,
  filterAndOrderFlashcards,
  summarizeDeckStats,
  type FlashcardItem,
} from './flashcards';
import {
  appendStudyAnnotation,
  computeRemainingSeconds,
  formatCountdownSeconds,
  normalizeStudyMaterialInput,
  sanitizeStudyHttpUrl,
  upsertStudyMaterial,
} from './peerStudy';

test('extractFlashcardsFromStudyNotes parses headings, colon definitions, Q/A pairs, and skips duplicate prompts', () => {
  const notes = `
# Distributed Systems
- CAP Theorem: Choose consistency or availability during a network partition.
- CAP Theorem: Duplicate entry that should not repeat.
Raft Quorum :: Minimum floor(N/2) + 1 nodes needed to elect a leader.

## Cryptography
Q: Why use scrypt over plain SHA-256 for passwords?
A: scrypt is memory-hard and salted, resisting GPU brute-force attacks.
Check docs at https://example.com/security for details
`;

  const drafts = extractFlashcardsFromStudyNotes(notes, 'Computer Science', 'Lecture 4 Notes');
  assert.equal(drafts.length, 3);
  assert.equal(drafts[0].topic, 'Distributed Systems');
  assert.match(drafts[0].front, /CAP Theorem/);
  assert.match(drafts[0].back, /network partition/);
  assert.equal(drafts[1].front, 'What is Raft Quorum?');
  assert.equal(drafts[2].topic, 'Cryptography');
  assert.equal(drafts[2].front, 'Why use scrypt over plain SHA-256 for passwords?');
  assert.match(drafts[2].back, /memory-hard/);
});

test('computeNextFlashcardReview updates mastery and scheduled intervals deterministically', () => {
  const baseNow = Date.parse('2026-11-30T12:00:00.000Z');
  const easy = computeNextFlashcardReview({ masteryLevel: 20, reviewCount: 0 }, 'easy', baseNow);
  assert.equal(easy.masteryLevel, 48);
  assert.equal(easy.reviewCount, 1);
  assert.equal(easy.intervalHours, 72);

  const again = computeNextFlashcardReview({ masteryLevel: 60, reviewCount: 2 }, 'again', baseNow);
  assert.equal(again.masteryLevel, 35);
  assert.equal(again.reviewCount, 3);
  assert.equal(again.intervalHours, 0.25);
});

test('filterAndOrderFlashcards and summarizeDeckStats filter due cards and aggregate deck telemetry', () => {
  const nowMs = Date.parse('2026-11-30T12:00:00.000Z');
  const cards: FlashcardItem[] = [
    {
      id: 'c1',
      topic: 'Physics',
      front: 'Born rule',
      back: '|psi|^2 probability density',
      hint: '',
      sourceNoteTitle: 'QM Notes',
      tags: ['Physics'],
      masteryLevel: 85,
      reviewCount: 3,
      lastRating: 'easy',
      nextReviewAt: '2026-12-01T12:00:00.000Z',
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    },
    {
      id: 'c2',
      topic: 'Calculus',
      front: 'Gradient direction',
      back: 'Direction of steepest ascent',
      hint: '',
      sourceNoteTitle: 'Calc Notes',
      tags: ['Calculus'],
      masteryLevel: 35,
      reviewCount: 1,
      lastRating: 'hard',
      nextReviewAt: '2026-11-30T11:00:00.000Z',
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    },
  ];

  const stats = summarizeDeckStats(cards, nowMs);
  assert.equal(stats.total, 2);
  assert.equal(stats.mastered, 1);
  assert.equal(stats.due, 1);
  assert.equal(stats.avgMasteryPct, 60);
  assert.deepEqual(stats.topics, ['Calculus', 'Physics']);

  const dueOnly = filterAndOrderFlashcards(cards, { dueOnly: true, nowMs });
  assert.equal(dueOnly.length, 1);
  assert.equal(dueOnly[0].id, 'c2');
});

test('peerStudy URL sanitization and material validation block unsafe protocols', () => {
  assert.equal(sanitizeStudyHttpUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeStudyHttpUrl('data:text/html,<script>'), '');
  assert.equal(sanitizeStudyHttpUrl('https://arxiv.org/abs/1234.5678'), 'https://arxiv.org/abs/1234.5678');

  const badLink = normalizeStudyMaterialInput({
    title: 'Malicious Link',
    type: 'link',
    url: 'javascript:alert(1)',
  });
  assert.equal(badLink.ok, false);

  const validNote = normalizeStudyMaterialInput({
    title: 'Raft Leader Election Summary',
    type: 'note',
    content: 'Majority quorum avoids split-brain.',
  });
  assert.equal(validNote.ok, true);
});

test('peerStudy TTL countdown and idempotent material/annotation reducers work cleanly', () => {
  const nowMs = Date.parse('2026-11-30T12:00:00.000Z');
  assert.equal(computeRemainingSeconds('2026-11-30T13:05:30.000Z', nowMs), 3930);
  assert.equal(formatCountdownSeconds(3930), '1:05:30');
  assert.equal(formatCountdownSeconds(125), '02:05');

  const mat = {
    id: 'm1',
    title: 'Notes',
    type: 'note' as const,
    content: 'V1',
    url: '',
    authorId: 'u1',
    authorName: 'Alice',
    updatedAt: '2026-11-30T12:00:00.000Z',
  };
  const added = upsertStudyMaterial([], mat);
  const updated = upsertStudyMaterial(added, { ...mat, content: 'V2' });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].content, 'V2');

  const ann = {
    id: 'a1',
    userId: 'u1',
    userName: 'Alice',
    body: 'Check theorem 2',
    materialId: 'm1',
    createdAt: '2026-11-30T12:00:00.000Z',
  };
  const anns = appendStudyAnnotation(appendStudyAnnotation([], ann), ann);
  assert.equal(anns.length, 1);
});
