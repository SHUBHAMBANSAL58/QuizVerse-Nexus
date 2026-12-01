import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { requireAuth, type AuthedRequest } from '../auth';
import {
  computeNextFlashcardReview,
  type FlashcardConfidence,
  type FlashcardItem,
} from '../../src/lib/flashcards';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

function mapFlashcardRow(row: Record<string, unknown>): FlashcardItem {
  const rawRating = row.last_rating ? String(row.last_rating) : null;
  const lastRating: FlashcardConfidence | null =
    rawRating === 'again' || rawRating === 'hard' || rawRating === 'good' || rawRating === 'easy'
      ? rawRating
      : null;

  return {
    id: String(row.id),
    topic: String(row.topic || 'Study Notes'),
    front: String(row.front),
    back: String(row.back),
    hint: String(row.hint || ''),
    sourceNoteTitle: String(row.source_note_title || 'Manual Study Notes'),
    tags: safeJsonParse<string[]>(row.tags_json, []),
    masteryLevel: Number(row.mastery_level || 0),
    reviewCount: Number(row.review_count || 0),
    lastRating,
    nextReviewAt: String(row.next_review_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function sanitizeCardPayload(body: Record<string, unknown>) {
  const topic = String(body.topic || 'Study Notes').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Study Notes';
  const front = String(body.front || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  const back = String(body.back || '').trim().slice(0, 1200);
  const hint = String(body.hint || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const sourceNoteTitle =
    String(body.sourceNoteTitle || 'Manual Study Notes').replace(/\s+/g, ' ').trim().slice(0, 120) ||
    'Manual Study Notes';
  const rawTags = Array.isArray(body.tags) ? body.tags : [];
  const tags = rawTags
    .map((t) => String(t).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 8);
  return { topic, front, back, hint, sourceNoteTitle, tags };
}

export function createFlashcardsRouter() {
  const router = Router();

  router.get('/flashcards', requireAuth, (req: AuthedRequest, res: Response) => {
    const topicFilter = typeof req.query.topic === 'string' ? req.query.topic.trim() : '';
    const rows =
      topicFilter && topicFilter !== 'All'
        ? (db
            .prepare(
              'SELECT * FROM flashcards WHERE user_id = ? AND topic = ? ORDER BY next_review_at ASC, updated_at DESC LIMIT 300',
            )
            .all(req.user!.id, topicFilter) as Array<Record<string, unknown>>)
        : (db
            .prepare('SELECT * FROM flashcards WHERE user_id = ? ORDER BY next_review_at ASC, updated_at DESC LIMIT 300')
            .all(req.user!.id) as Array<Record<string, unknown>>);

    res.json({ flashcards: rows.map(mapFlashcardRow) });
  });

  router.post('/flashcards', requireAuth, (req: AuthedRequest, res: Response) => {
    const parsed = sanitizeCardPayload((req.body || {}) as Record<string, unknown>);
    if (parsed.front.length < 3 || parsed.back.length < 2) {
      return res.status(400).json({ error: 'Flashcard front (min 3 chars) and back (min 2 chars) are required.' });
    }

    const id = `fc-${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO flashcards (
        id, user_id, topic, front, back, hint, source_note_title, tags_json,
        mastery_level, review_count, last_rating, next_review_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      parsed.topic,
      parsed.front,
      parsed.back,
      parsed.hint,
      parsed.sourceNoteTitle,
      JSON.stringify(parsed.tags),
      nowIso,
      nowIso,
      nowIso,
    );

    const created = db.prepare('SELECT * FROM flashcards WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ flashcard: mapFlashcardRow(created) });
  });

  router.post('/flashcards/batch', requireAuth, (req: AuthedRequest, res: Response) => {
    const items = Array.isArray(req.body?.cards) ? req.body.cards : [];
    if (items.length === 0 || items.length > 40) {
      return res.status(400).json({ error: 'Provide between 1 and 40 flashcards to save.' });
    }

    const sanitized = items
      .map((raw: unknown) =>
        sanitizeCardPayload((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>),
      )
      .filter((c: ReturnType<typeof sanitizeCardPayload>) => c.front.length >= 3 && c.back.length >= 2);

    if (sanitized.length === 0) {
      return res.status(400).json({ error: 'No valid flashcards found in batch.' });
    }

    const nowIso = new Date().toISOString();
    const insertStmt = db.prepare(`
      INSERT INTO flashcards (
        id, user_id, topic, front, back, hint, source_note_title, tags_json,
        mastery_level, review_count, last_rating, next_review_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, ?)
    `);

    const createdIds: string[] = [];
    const tx = db.transaction(() => {
      for (const card of sanitized) {
        const id = `fc-${crypto.randomUUID().slice(0, 12)}`;
        insertStmt.run(
          id,
          req.user!.id,
          card.topic,
          card.front,
          card.back,
          card.hint,
          card.sourceNoteTitle,
          JSON.stringify(card.tags),
          nowIso,
          nowIso,
          nowIso,
        );
        createdIds.push(id);
      }
    });
    tx();

    const placeholders = createdIds.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT * FROM flashcards WHERE id IN (${placeholders})`)
      .all(...createdIds) as Array<Record<string, unknown>>;
    res.status(201).json({ flashcards: rows.map(mapFlashcardRow) });
  });

  router.patch('/flashcards/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Flashcard not found.' });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const parsed = sanitizeCardPayload({
      topic: body.topic ?? existing.topic,
      front: body.front ?? existing.front,
      back: body.back ?? existing.back,
      hint: body.hint ?? existing.hint,
      sourceNoteTitle: body.sourceNoteTitle ?? existing.source_note_title,
      tags: body.tags ?? safeJsonParse<string[]>(existing.tags_json, []),
    });

    if (parsed.front.length < 3 || parsed.back.length < 2) {
      return res.status(400).json({ error: 'Flashcard front and back cannot be empty.' });
    }

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE flashcards
      SET topic = ?, front = ?, back = ?, hint = ?, source_note_title = ?, tags_json = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      parsed.topic,
      parsed.front,
      parsed.back,
      parsed.hint,
      parsed.sourceNoteTitle,
      JSON.stringify(parsed.tags),
      nowIso,
      req.params.id,
      req.user!.id,
    );

    const updated = db.prepare('SELECT * FROM flashcards WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ flashcard: mapFlashcardRow(updated) });
  });

  router.post('/flashcards/:id/review', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Flashcard not found.' });
    }

    const ratingRaw = String(req.body?.rating || '').trim();
    if (ratingRaw !== 'again' && ratingRaw !== 'hard' && ratingRaw !== 'good' && ratingRaw !== 'easy') {
      return res.status(400).json({ error: 'Rating must be one of: again, hard, good, easy.' });
    }
    const rating = ratingRaw as FlashcardConfidence;

    const next = computeNextFlashcardReview(
      {
        masteryLevel: Number(existing.mastery_level || 0),
        reviewCount: Number(existing.review_count || 0),
      },
      rating,
    );
    const nowIso = new Date().toISOString();

    db.prepare(`
      UPDATE flashcards
      SET mastery_level = ?, review_count = ?, last_rating = ?, next_review_at = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      next.masteryLevel,
      next.reviewCount,
      rating,
      next.nextReviewAt,
      nowIso,
      req.params.id,
      req.user!.id,
    );

    const updated = db.prepare('SELECT * FROM flashcards WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ flashcard: mapFlashcardRow(updated), intervalHours: next.intervalHours });
  });

  router.delete('/flashcards/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const info = db
      .prepare('DELETE FROM flashcards WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Flashcard not found.' });
    }
    res.json({ ok: true });
  });

  return router;
}
