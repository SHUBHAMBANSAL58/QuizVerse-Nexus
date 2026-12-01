import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, rateLimit, requireAuth, type AuthedRequest } from '../auth';
import { executeAiTask } from '../aiRouter';
import { vetQuestionForBiasAndClarity } from '../../src/lib/biasVetting';
import { normalizeBloomLevel } from '../../src/lib/questionGenome';
import type { BloomCognitiveLevel, DifficultyLevel } from '../../src/types/quiz';

interface SnapshotQuestionRow {
  type: string;
  title: string;
  description: string;
  options_json: string;
  matching_pairs_json: string;
  correct_answer_json: string;
  explanation: string;
  difficulty: string;
  topic: string;
  subtopic: string;
  marks: number;
  negative_marks: number;
  partial_credit: number;
  time_limit_sec: number | null;
  media_url: string;
  media_type: string;
  tags_json: string;
  learning_objective: string;
  cognitive_level: string;
  source_origin: string;
  genome_tags_json: string;
  in_question_bank: number;
  is_ai_draft: number;
  ai_source_ref: string;
  position: number;
}

export function createQuizVersionSnapshot(quizId: string, authorId: string, summary = 'Manual checkpoint') {
  const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as Record<string, unknown> | undefined;
  if (!quizRow) return null;

  const qRows = db
    .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
    .all(quizId) as Array<Record<string, unknown>>;

  const latest = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) as maxVer FROM quiz_versions WHERE quiz_id = ?')
    .get(quizId) as { maxVer: number };
  const nextVersion = Number(latest?.maxVer || 0) + 1;
  const id = `qver-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  const snapshot = {
    quiz: {
      title: String(quizRow.title),
      description: String(quizRow.description || ''),
      category: String(quizRow.category || 'General'),
      difficulty: String(quizRow.difficulty || 'intermediate'),
      instructions: String(quizRow.instructions || ''),
      durationMinutes: Number(quizRow.duration_minutes) || 15,
      passingScore: Number(quizRow.passing_score) || 60,
      maxAttempts: Number(quizRow.max_attempts) || 0,
      visibility: String(quizRow.visibility || 'public'),
      randomizeQuestions: Number(quizRow.randomize_questions) || 0,
      randomizeOptions: Number(quizRow.randomize_options) || 0,
      extendedTime: Number(quizRow.extended_time || 0),
      negativeMarking: Number(quizRow.negative_marking) || 0,
      partialCredit: Number(quizRow.partial_credit) || 0,
      resultVisibility: String(quizRow.result_visibility || 'immediate_with_answers'),
      tagsJson: String(quizRow.tags_json || '[]'),
      resourcesJson: String(quizRow.resources_json || '[]'),
    },
    questions: qRows,
  };

  db.prepare(`
    INSERT INTO quiz_versions (id, quiz_id, version_number, author_id, summary, snapshot_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, quizId, nextVersion, authorId, summary.slice(0, 160), JSON.stringify(snapshot), now);

  return {
    id,
    quizId,
    versionNumber: nextVersion,
    authorId,
    summary: summary.slice(0, 160),
    questionCount: qRows.length,
    createdAt: now,
  };
}

export function createVersionsAndStudioRouter(): Router {
  const router = Router();

  router.get('/quizzes/:id/versions', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.id) as
      | { creator_id: string }
      | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Only quiz owners or administrators can view version history.' });
    }

    const rows = db
      .prepare(`
        SELECT v.id, v.quiz_id as quizId, v.version_number as versionNumber, v.author_id as authorId,
               u.name as authorName, v.summary, v.snapshot_json as snapshotJson, v.created_at as createdAt
        FROM quiz_versions v
        LEFT JOIN users u ON u.id = v.author_id
        WHERE v.quiz_id = ?
        ORDER BY v.version_number DESC
        LIMIT 30
      `)
      .all(req.params.id) as Array<Record<string, unknown>>;

    res.json({
      versions: rows.map((r) => {
        let qCount = 0;
        try {
          const parsed = JSON.parse(String(r.snapshotJson || '{}')) as { questions?: unknown[] };
          qCount = Array.isArray(parsed.questions) ? parsed.questions.length : 0;
        } catch {
          qCount = 0;
        }
        return {
          id: String(r.id),
          quizId: String(r.quizId),
          versionNumber: Number(r.versionNumber),
          authorId: String(r.authorId),
          authorName: r.authorName ? String(r.authorName) : 'Creator',
          summary: String(r.summary || ''),
          questionCount: qCount,
          createdAt: String(r.createdAt),
        };
      }),
    });
  });

  router.post('/quizzes/:id/versions', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.id) as
      | { creator_id: string }
      | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }

    const summary = String(req.body?.summary || 'Saved Studio revision checkpoint').trim() || 'Saved checkpoint';
    const created = createQuizVersionSnapshot(String(req.params.id), req.user!.id, summary);
    if (!created) return res.status(404).json({ error: 'Quiz not found.' });

    logAudit(req.user!.id, 'quiz.version_snapshot', 'quiz', String(req.params.id), {
      versionNumber: created.versionNumber,
      summary: created.summary,
    });

    res.status(201).json({ version: created });
  });

  router.post('/quizzes/:id/versions/:versionId/restore', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.id) as
      | { creator_id: string }
      | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }

    const versionRow = db
      .prepare('SELECT * FROM quiz_versions WHERE id = ? AND quiz_id = ?')
      .get(req.params.versionId, req.params.id) as
      | { version_number: number; snapshot_json: string }
      | undefined;
    if (!versionRow) {
      return res.status(404).json({ error: 'Version snapshot not found.' });
    }

    let snapshot: { quiz?: Record<string, unknown>; questions?: SnapshotQuestionRow[] };
    try {
      snapshot = JSON.parse(versionRow.snapshot_json);
    } catch {
      return res.status(500).json({ error: 'Version snapshot is corrupted.' });
    }

    const qMeta = snapshot.quiz || {};
    const snapQuestions = Array.isArray(snapshot.questions) ? snapshot.questions : [];
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE quizzes SET
          title = ?, description = ?, category = ?, difficulty = ?, instructions = ?,
          duration_minutes = ?, passing_score = ?, max_attempts = ?, visibility = ?,
          randomize_questions = ?, randomize_options = ?, extended_time = ?,
          negative_marking = ?, partial_credit = ?, result_visibility = ?,
          tags_json = ?, resources_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        String(qMeta.title || 'Restored Quiz'),
        String(qMeta.description || ''),
        String(qMeta.category || 'General'),
        String(qMeta.difficulty || 'intermediate'),
        String(qMeta.instructions || ''),
        Number(qMeta.durationMinutes) || 15,
        Number(qMeta.passingScore) || 60,
        Number(qMeta.maxAttempts) || 0,
        String(qMeta.visibility || 'public'),
        Number(qMeta.randomizeQuestions) || 0,
        Number(qMeta.randomizeOptions) || 0,
        Number(qMeta.extendedTime) || 0,
        Number(qMeta.negativeMarking) || 0,
        Number(qMeta.partialCredit) || 0,
        String(qMeta.resultVisibility || 'immediate_with_answers'),
        String(qMeta.tagsJson || '[]'),
        String(qMeta.resourcesJson || '[]'),
        now,
        req.params.id,
      );

      db.prepare('DELETE FROM questions WHERE quiz_id = ?').run(req.params.id);

      const insertQ = db.prepare(`
        INSERT INTO questions (
          id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
          correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
          partial_credit, time_limit_sec, media_url, media_type, tags_json, learning_objective,
          cognitive_level, source_origin, genome_tags_json,
          in_question_bank, is_ai_draft, ai_source_ref, version, position, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      snapQuestions.forEach((sq, idx) => {
        insertQ.run(
          `q-${crypto.randomUUID()}`,
          req.params.id,
          req.user!.id,
          String(sq.type || 'multiple_choice'),
          String(sq.title || 'Restored item'),
          String(sq.description || ''),
          String(sq.options_json || '[]'),
          String(sq.matching_pairs_json || '[]'),
          String(sq.correct_answer_json || '""'),
          String(sq.explanation || ''),
          String(sq.difficulty || 'intermediate'),
          String(sq.topic || 'General'),
          String(sq.subtopic || ''),
          Number(sq.marks) || 1,
          Number(sq.negative_marks) || 0,
          Number(sq.partial_credit) || 0,
          sq.time_limit_sec ?? null,
          String(sq.media_url || ''),
          String(sq.media_type || ''),
          String(sq.tags_json || '[]'),
          String(sq.learning_objective || ''),
          String(sq.cognitive_level || 'apply'),
          String(sq.source_origin || 'restored_snapshot'),
          String(sq.genome_tags_json || '[]'),
          Number(sq.in_question_bank) || 0,
          Number(sq.is_ai_draft) || 0,
          String(sq.ai_source_ref || ''),
          versionRow.version_number,
          idx,
          now,
        );
      });
    });
    tx();

    logAudit(req.user!.id, 'quiz.version_restore', 'quiz', String(req.params.id), {
      restoredVersion: versionRow.version_number,
    });
    res.json({ ok: true, restoredVersion: versionRow.version_number, questionCount: snapQuestions.length });
  });

  // --- AI Question Rewriter & Difficulty Calibrator (Strict Gemini Key Gate) ---
  router.post(
    '/ai/rewrite-question',
    requireAuth,
    rateLimit('ai-rewrite', 20, 60_000),
    async (req: AuthedRequest, res: Response) => {
      const title = String(req.body?.title || '').trim();
      const options = Array.isArray(req.body?.options)
        ? (req.body.options as Array<{ id?: string; text?: string }>).map((o, idx) => ({
            id: String(o.id || String.fromCharCode(97 + idx)),
            text: String(o.text || '').trim(),
          }))
        : [];
      const explanation = String(req.body?.explanation || '').trim();
      const targetDifficulty = (['beginner', 'intermediate', 'advanced'].includes(String(req.body?.targetDifficulty))
        ? String(req.body.targetDifficulty)
        : 'intermediate') as DifficultyLevel;
      const targetBloom = normalizeBloomLevel(String(req.body?.targetBloom || 'analyze')) as BloomCognitiveLevel;

      if (title.length < 5) {
        return res.status(400).json({ error: 'Provide an existing question stem (at least 5 characters) to rewrite.' });
      }

      try {
        const execResult = await executeAiTask({
          taskType: 'question_generation',
          userId: req.user!.id,
          agentId: 'question_architect_rewriter',
          complexityTier: 'medium',
          execute: async ({ ai, model }) => {
            const prompt = `You are the QuizVerse Question Architect agent.
Rewrite and improve the following assessment item to target difficulty="${targetDifficulty}" and Bloom cognitive taxonomy="${targetBloom}" while keeping scientific and factual accuracy spotless.
Remove ambiguity, eliminate biased phrasing, strengthen distractors (if options exist), and tighten the pedagogical explanation.

Original Stem: ${title}
Original Options: ${JSON.stringify(options)}
Original Explanation: ${explanation || 'N/A'}

Return strict JSON matching the schema.`;

            const response = await ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ['id', 'text'],
                      },
                    },
                    explanation: { type: Type.STRING },
                    learningObjective: { type: Type.STRING },
                  },
                  required: ['title', 'explanation'],
                },
              },
            });

            const parsed = JSON.parse(response.text || '{}') as {
              title?: string;
              options?: Array<{ id: string; text: string }>;
              explanation?: string;
              learningObjective?: string;
            };
            return { result: parsed, rawResponse: response };
          },
        });

        const rewrittenTitle = String(execResult.result.title || title).trim();
        const rewrittenOptions =
          Array.isArray(execResult.result.options) && execResult.result.options.length > 0
            ? execResult.result.options
            : options;

        const biasAudit = vetQuestionForBiasAndClarity({
          title: rewrittenTitle,
          options: rewrittenOptions,
          explanation: String(execResult.result.explanation || explanation),
        });
        if (!biasAudit.passed) {
          return res.status(422).json({
            error: `Rewritten item blocked by automated bias vetting: ${biasAudit.flags.join(' ')}`,
          });
        }

        res.json({
          rewritten: {
            title: rewrittenTitle,
            options: rewrittenOptions,
            explanation: String(execResult.result.explanation || explanation).trim(),
            learningObjective: String(execResult.result.learningObjective || '').trim(),
            difficulty: targetDifficulty,
            cognitiveLevel: targetBloom,
          },
          model: execResult.model,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Question rewrite failed.';
        if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
          return res.status(503).json({
            error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to rewrite questions with AI.',
          });
        }
        res.status(502).json({ error: `AI rewrite service error: ${msg}` });
      }
    },
  );

  return router;
}
