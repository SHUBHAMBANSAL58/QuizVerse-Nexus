import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { requireAuth, type AuthedRequest } from '../auth';
import { isFeatureEnabled } from '../observability';
import { analyzeMemoryRetentionProfile } from '../../src/lib/memoryRetention';
import type { ExplanationStyle } from '../../src/types/quiz';

export type MemoryType = 'goal' | 'topic_note' | 'misconception' | 'preference' | 'revision_plan';

const ALLOWED_MEMORY_TYPES: MemoryType[] = [
  'goal',
  'topic_note',
  'misconception',
  'preference',
  'revision_plan',
];

const ALLOWED_EXPLANATION_STYLES: ExplanationStyle[] = [
  'beginner',
  'simple',
  'detailed',
  'exam_prep',
  'technical',
  'example_based',
];

function mapMemoryRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    memoryType: String(r.memory_type) as MemoryType,
    topic: String(r.topic || 'General'),
    content: String(r.content),
    source: String(r.source || 'user'),
    privateOnly: Boolean(r.private_only),
    occurrenceCount: Number(r.occurrence_count || 1),
    lastReviewedAt: r.last_reviewed_at ? String(r.last_reviewed_at) : null,
    updatedAt: String(r.updated_at),
    createdAt: String(r.created_at),
  };
}

export function recordAttemptMisconceptions(params: {
  userId: string;
  quizTitle: string;
  evaluations: Array<{ topic: string; isCorrect: boolean }>;
  attemptId?: string;
  quizId?: string;
  category?: string;
  percentage?: number;
  earnedMarks?: number;
  totalMarks?: number;
}) {
  if (!isFeatureEnabled('memory_engine_enabled')) return;
  const now = new Date().toISOString();

  if (params.attemptId && params.quizId) {
    db.prepare(`
      INSERT INTO mastery_history (
        id, user_id, attempt_id, quiz_id, quiz_title, category, percentage, earned_marks, total_marks, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.userId,
      params.attemptId,
      params.quizId,
      params.quizTitle.slice(0, 140),
      String(params.category || 'General').slice(0, 80),
      Math.round((Number(params.percentage) || 0) * 10) / 10,
      Number(params.earnedMarks) || 0,
      Number(params.totalMarks) || 0,
      now,
    );
  }

  const topicStats = new Map<string, { missed: number; total: number }>();
  for (const ev of params.evaluations) {
    const topic = (ev.topic || 'General').trim();
    const entry = topicStats.get(topic) || { missed: 0, total: 0 };
    entry.total += 1;
    if (!ev.isCorrect) entry.missed += 1;
    topicStats.set(topic, entry);
  }

  const weakTopics = Array.from(topicStats.entries())
    .filter(([, s]) => s.missed > 0)
    .sort((a, b) => b[1].missed - a[1].missed)
    .slice(0, 3);

  for (const [topic, stat] of weakTopics) {
    const cleanTopic = topic.slice(0, 80);
    const existing = db
      .prepare(
        "SELECT id, occurrence_count FROM learning_memories WHERE user_id = ? AND memory_type = 'misconception' AND topic = ? ORDER BY updated_at DESC LIMIT 1",
      )
      .get(params.userId, cleanTopic) as { id: string; occurrence_count?: number } | undefined;

    if (existing) {
      const nextCount = Number(existing.occurrence_count || 1) + 1;
      db.prepare(
        `UPDATE learning_memories
         SET occurrence_count = ?, content = ?, updated_at = ?, last_reviewed_at = NULL
         WHERE id = ? AND user_id = ?`,
      ).run(
        nextCount,
        `Repeated ${nextCount}x — missed ${stat.missed} of ${stat.total} questions on "${cleanTopic}" during "${params.quizTitle}". Targeted spaced-repetition drill recommended.`,
        now,
        existing.id,
        params.userId,
      );
    } else {
      db.prepare(`
        INSERT INTO learning_memories (
          id, user_id, memory_type, topic, content, source, private_only, occurrence_count, last_reviewed_at, updated_at, created_at
        )
        VALUES (?, ?, 'misconception', ?, ?, ?, 1, 1, NULL, ?, ?)
      `).run(
        crypto.randomUUID(),
        params.userId,
        cleanTopic,
        `Missed ${stat.missed} of ${stat.total} questions on "${cleanTopic}" during "${params.quizTitle}". Schedule a targeted practice review.`,
        'assessment_analysis',
        now,
        now,
      );
    }
  }
}

export function createMemoryRouter(): Router {
  const router = Router();

  router.get('/memory/insights', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!isFeatureEnabled('memory_engine_enabled')) {
      return res.status(403).json({ error: 'Nexus Memory Engine is currently disabled by administrator.' });
    }

    const userRow = db
      .prepare('SELECT preferred_explanation_style FROM users WHERE id = ?')
      .get(req.user!.id) as { preferred_explanation_style?: string } | undefined;
    const rawStyle = String(userRow?.preferred_explanation_style || req.user!.preferredExplanationStyle || 'detailed');
    const preferredExplanationStyle: ExplanationStyle = ALLOWED_EXPLANATION_STYLES.includes(rawStyle as ExplanationStyle)
      ? (rawStyle as ExplanationStyle)
      : 'detailed';

    let historyRows = db
      .prepare(`
        SELECT id, attempt_id as attemptId, quiz_id as quizId, quiz_title as quizTitle, category, percentage,
               earned_marks as earnedMarks, total_marks as totalMarks, recorded_at as recordedAt
        FROM mastery_history
        WHERE user_id = ?
        ORDER BY recorded_at DESC
        LIMIT 30
      `)
      .all(req.user!.id) as Array<{
        id: string;
        attemptId: string;
        quizId: string;
        quizTitle: string;
        category: string;
        percentage: number;
        earnedMarks: number;
        totalMarks: number;
        recordedAt: string;
      }>;

    if (historyRows.length === 0) {
      historyRows = db
        .prepare(`
          SELECT a.id as id, a.id as attemptId, a.quiz_id as quizId, q.title as quizTitle, q.category as category,
                 a.percentage as percentage, a.earned_marks as earnedMarks, a.total_marks as totalMarks,
                 COALESCE(a.submitted_at, a.started_at) as recordedAt
          FROM attempts a
          JOIN quizzes q ON q.id = a.quiz_id
          WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
          ORDER BY recordedAt DESC
          LIMIT 30
        `)
        .all(req.user!.id) as typeof historyRows;
    }

    const misconceptionRows = db
      .prepare(
        "SELECT * FROM learning_memories WHERE user_id = ? AND memory_type = 'misconception' ORDER BY occurrence_count DESC, updated_at DESC LIMIT 50",
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const recurringMisconceptions = misconceptionRows.map(mapMemoryRow);

    const profile = analyzeMemoryRetentionProfile({
      masteryHistory: historyRows.map((h) => ({
        category: h.category,
        quizTitle: h.quizTitle,
        percentage: Number(h.percentage) || 0,
        recordedAt: h.recordedAt,
      })),
      misconceptions: recurringMisconceptions.map((m) => ({
        id: m.id,
        topic: m.topic,
        content: m.content,
        occurrenceCount: m.occurrenceCount,
        lastReviewedAt: m.lastReviewedAt,
        updatedAt: m.updatedAt,
      })),
    });

    res.json({
      preferredExplanationStyle,
      overallRetentionPct: profile.overallRetentionPct,
      estimatedHalfLifeDays: profile.estimatedHalfLifeDays,
      dueForReviewCount: profile.dueForReviewCount,
      masteryHistory: historyRows,
      recurringMisconceptions,
      recommendations: profile.recommendations,
    });
  });

  router.patch('/memory/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const rawStyle = String(req.body?.preferredExplanationStyle || '').trim();
    if (!ALLOWED_EXPLANATION_STYLES.includes(rawStyle as ExplanationStyle)) {
      return res.status(400).json({ error: 'Invalid explanation style preset.' });
    }
    db.prepare('UPDATE users SET preferred_explanation_style = ? WHERE id = ?').run(rawStyle, req.user!.id);
    res.json({ preferredExplanationStyle: rawStyle as ExplanationStyle });
  });

  router.post('/memory/:id/reviewed', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM learning_memories WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Learning memory not found.' });

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE learning_memories SET last_reviewed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(now, now, req.params.id, req.user!.id);

    const updated = db
      .prepare('SELECT * FROM learning_memories WHERE id = ?')
      .get(req.params.id) as Record<string, unknown>;
    res.json({ memory: mapMemoryRow(updated) });
  });

  router.get('/memory', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!isFeatureEnabled('memory_engine_enabled')) {
      return res.status(403).json({ error: 'Nexus Memory Engine is currently disabled by administrator.' });
    }
    const typeFilter = typeof req.query.type === 'string' && ALLOWED_MEMORY_TYPES.includes(req.query.type as MemoryType)
      ? req.query.type
      : null;

    const rows = typeFilter
      ? (db
          .prepare('SELECT * FROM learning_memories WHERE user_id = ? AND memory_type = ? ORDER BY updated_at DESC LIMIT 100')
          .all(req.user!.id, typeFilter) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM learning_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
          .all(req.user!.id) as Array<Record<string, unknown>>);

    const memories = rows.map(mapMemoryRow);
    res.json({ memories });
  });

  router.post('/memory', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!isFeatureEnabled('memory_engine_enabled')) {
      return res.status(403).json({ error: 'Nexus Memory Engine is currently disabled by administrator.' });
    }
    const rawType = String(req.body?.memoryType || 'topic_note');
    const memoryType: MemoryType = ALLOWED_MEMORY_TYPES.includes(rawType as MemoryType)
      ? (rawType as MemoryType)
      : 'topic_note';
    const topic = String(req.body?.topic || 'General').trim().slice(0, 80) || 'General';
    const content = String(req.body?.content || '').trim().slice(0, 2000);
    const source = String(req.body?.source || 'user').trim().slice(0, 60) || 'user';
    const privateOnly = req.body?.privateOnly !== false;

    if (content.length < 3) {
      return res.status(400).json({ error: 'Memory content must be at least 3 characters.' });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO learning_memories (id, user_id, memory_type, topic, content, source, private_only, occurrence_count, last_reviewed_at, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
    `).run(id, req.user!.id, memoryType, topic, content, source, privateOnly ? 1 : 0, now, now);

    const created = db.prepare('SELECT * FROM learning_memories WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ memory: mapMemoryRow(created) });
  });

  router.patch('/memory/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!isFeatureEnabled('memory_engine_enabled')) {
      return res.status(403).json({ error: 'Nexus Memory Engine is currently disabled by administrator.' });
    }
    const existing = db
      .prepare('SELECT * FROM learning_memories WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Learning memory not found.' });

    const memoryType =
      typeof req.body?.memoryType === 'string' && ALLOWED_MEMORY_TYPES.includes(req.body.memoryType as MemoryType)
        ? req.body.memoryType
        : String(existing.memory_type);
    const topic =
      typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 80) || 'General' : String(existing.topic);
    const content =
      typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 2000) : String(existing.content);
    const privateOnly =
      req.body?.privateOnly !== undefined ? Boolean(req.body.privateOnly) : Boolean(existing.private_only);

    if (content.length < 3) {
      return res.status(400).json({ error: 'Memory content must be at least 3 characters.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE learning_memories SET memory_type = ?, topic = ?, content = ?, private_only = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(memoryType, topic, content, privateOnly ? 1 : 0, now, req.params.id, req.user!.id);

    const updated = db.prepare('SELECT * FROM learning_memories WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ memory: mapMemoryRow(updated) });
  });

  router.delete('/memory/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const info = db
      .prepare('DELETE FROM learning_memories WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Learning memory not found.' });
    }
    res.json({ ok: true });
  });

  router.get('/memory/export', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM learning_memories WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    const memories = rows.map(mapMemoryRow);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-learning-memories.json"');
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: memories.length, memories }, null, 2));
  });

  return router;
}

