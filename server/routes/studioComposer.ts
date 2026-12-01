import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, requireAuth, type AuthedRequest } from '../auth';
import { composeAssessmentFromPool } from '../../src/lib/assessmentComposer';
import { normalizeBloomLevel } from '../../src/lib/questionGenome';
import type { BloomCognitiveLevel, DifficultyLevel, QuestionOption, QuestionRecord, QuestionType } from '../../src/types/quiz';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

function mapRowToQuestionRecord(r: Record<string, unknown>): QuestionRecord {
  const difficulty = String(r.difficulty || 'intermediate') as DifficultyLevel;
  const cognitiveLevel = normalizeBloomLevel(r.cognitive_level ? String(r.cognitive_level) : 'apply');
  return {
    id: String(r.id),
    quizId: r.quiz_id ? String(r.quiz_id) : null,
    creatorId: String(r.creator_id),
    type: String(r.type || 'multiple_choice') as QuestionType,
    title: String(r.title),
    description: String(r.description || ''),
    options: safeJsonParse<QuestionOption[]>(r.options_json, []),
    matchingPairs: safeJsonParse(r.matching_pairs_json, []),
    correctAnswer: safeJsonParse(r.correct_answer_json, ''),
    explanation: String(r.explanation || ''),
    difficulty,
    topic: String(r.topic || 'General'),
    subtopic: String(r.subtopic || ''),
    marks: Number(r.marks) || 1,
    negativeMarks: Number(r.negative_marks) || 0,
    partialCredit: Boolean(r.partial_credit),
    timeLimitSec: r.time_limit_sec ? Number(r.time_limit_sec) : null,
    mediaUrl: String(r.media_url || ''),
    mediaType: (String(r.media_type || '') as QuestionRecord['mediaType']) || '',
    tags: safeJsonParse<string[]>(r.tags_json, []),
    learningObjective: String(r.learning_objective || ''),
    cognitiveLevel,
    sourceOrigin: String(r.source_origin || 'manual'),
    inQuestionBank: Boolean(r.in_question_bank),
    isAiDraft: Boolean(r.is_ai_draft),
    aiSourceRef: String(r.ai_source_ref || ''),
    version: Number(r.version) || 1,
    position: Number(r.position) || 0,
  };
}

export function createStudioComposerRouter(): Router {
  const router = Router();

  router.post('/studio/compose-blueprint', requireAuth, (req: AuthedRequest, res: Response) => {
    const totalQuestions = Number(req.body?.totalQuestions);
    if (!Number.isFinite(totalQuestions) || totalQuestions < 1 || totalQuestions > 60) {
      return res.status(400).json({ error: 'totalQuestions must be between 1 and 60.' });
    }

    const durationBudgetMinutes =
      req.body?.durationBudgetMinutes !== undefined && req.body?.durationBudgetMinutes !== null
        ? Math.max(1, Math.min(180, Math.round(Number(req.body.durationBudgetMinutes) || 0)))
        : undefined;

    const rawTopicQuotas: unknown[] = Array.isArray(req.body?.topicQuotas) ? req.body.topicQuotas : [];
    const topicQuotas = rawTopicQuotas
      .filter((t): t is { topic?: unknown; count?: unknown } => Boolean(t && typeof t === 'object'))
      .map((t) => ({
        topic: String(t.topic || '').trim(),
        count: Math.max(0, Math.round(Number(t.count) || 0)),
      }))
      .filter((t) => t.topic.length > 0 && t.count > 0);

    const rawDiffMix = (req.body?.difficultyMix || {}) as Record<string, unknown>;
    const difficultyMix: Partial<Record<DifficultyLevel, number>> = {
      beginner: Math.max(0, Math.round(Number(rawDiffMix.beginner) || 0)),
      intermediate: Math.max(0, Math.round(Number(rawDiffMix.intermediate) || 0)),
      advanced: Math.max(0, Math.round(Number(rawDiffMix.advanced) || 0)),
    };

    const rawCogMix = (req.body?.cognitiveMix || {}) as Record<string, unknown>;
    const cognitiveMix: Partial<Record<BloomCognitiveLevel, number>> = {};
    for (const level of ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as BloomCognitiveLevel[]) {
      const val = Math.max(0, Math.round(Number(rawCogMix[level]) || 0));
      if (val > 0) cognitiveMix[level] = val;
    }

    const applyToQuizId = req.body?.applyToQuizId ? String(req.body.applyToQuizId).trim() : '';

    // Pool: questions in shared bank or authored by the caller
    const rows = db
      .prepare(
        `SELECT * FROM questions
         WHERE in_question_bank = 1 OR creator_id = ?
         ORDER BY created_at DESC
         LIMIT 500`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const pool = rows.map(mapRowToQuestionRecord);
    const composed = composeAssessmentFromPool(pool, {
      totalQuestions,
      durationBudgetMinutes,
      topicQuotas,
      difficultyMix,
      cognitiveMix,
    });

    let appliedCount = 0;
    if (applyToQuizId && composed.allocatedQuestions.length > 0) {
      const targetQuiz = db
        .prepare('SELECT id, creator_id FROM quizzes WHERE id = ?')
        .get(applyToQuizId) as { id: string; creator_id: string } | undefined;

      if (!targetQuiz) {
        return res.status(404).json({ error: 'Target quiz not found.' });
      }
      if (targetQuiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'You do not own the target quiz.' });
      }

      const maxPosRow = db
        .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM questions WHERE quiz_id = ?')
        .get(applyToQuizId) as { maxPos: number };
      let nextPos = Number(maxPosRow?.maxPos ?? -1) + 1;
      const now = new Date().toISOString();

      const insertQ = db.prepare(`
        INSERT INTO questions (
          id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
          correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
          partial_credit, time_limit_sec, media_url, media_type, tags_json, learning_objective,
          cognitive_level, source_origin, genome_tags_json,
          in_question_bank, is_ai_draft, ai_source_ref, version, position, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'blueprint_composer', ?, 0, 0, 'Assessment Blueprint Composer', 1, ?, ?)
      `);

      const applyTx = db.transaction(() => {
        for (const item of composed.allocatedQuestions) {
          insertQ.run(
            `bp-q-${crypto.randomUUID().slice(0, 10)}`,
            applyToQuizId,
            req.user!.id,
            item.type,
            item.title,
            item.description,
            JSON.stringify(item.options),
            JSON.stringify(item.matchingPairs || []),
            JSON.stringify(item.correctAnswer ?? ''),
            item.explanation || '',
            item.difficulty,
            item.topic,
            item.subtopic || '',
            item.marks,
            item.negativeMarks || 0,
            item.partialCredit ? 1 : 0,
            item.timeLimitSec || null,
            item.mediaUrl || '',
            item.mediaType || '',
            JSON.stringify(item.tags || []),
            item.learningObjective || '',
            item.cognitiveLevel || 'apply',
            JSON.stringify(item.tags || []),
            nextPos++,
            now,
          );
          appliedCount++;
        }
        db.prepare('UPDATE quizzes SET updated_at = ? WHERE id = ?').run(now, applyToQuizId);
      });
      applyTx();
      logAudit(req.user!.id, 'studio.compose_blueprint_apply', 'quiz', applyToQuizId, {
        appliedCount,
        requestedCount: totalQuestions,
      });
    }

    res.json({
      poolSize: pool.length,
      appliedToQuizId: applyToQuizId || null,
      appliedCount,
      ...composed,
    });
  });

  return router;
}
