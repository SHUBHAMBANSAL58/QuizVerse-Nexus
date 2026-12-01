import { Router, type Response } from 'express';
import { db } from '../db';
import { requireAuth, type AuthedRequest } from '../auth';
import { computeClassicalTestTheory, computeTwoParameterIrtSummary } from '../../src/lib/psychometrics';
import type { DifficultyLevel, QuestionRecord, QuestionType } from '../../src/types/quiz';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

export function createResearchRouter(): Router {
  const router = Router();

  router.get('/research/psychometrics', requireAuth, (req: AuthedRequest, res: Response) => {
    const requestedQuizId = typeof req.query.quizId === 'string' ? req.query.quizId.trim() : '';

    // Show quizzes the user created, or published quizzes (or all quizzes for admin)
    const quizRows = (
      req.user!.role === 'admin'
        ? db.prepare('SELECT id, title, category, difficulty, is_published FROM quizzes ORDER BY updated_at DESC LIMIT 30').all()
        : db
            .prepare(
              `SELECT id, title, category, difficulty, is_published
               FROM quizzes
               WHERE creator_id = ? OR (is_published = 1 AND visibility = 'public' AND moderation_status = 'approved')
               ORDER BY CASE WHEN creator_id = ? THEN 0 ELSE 1 END, updated_at DESC
               LIMIT 30`,
            )
            .all(req.user!.id, req.user!.id)
    ) as Array<{
      id: string;
      title: string;
      category: string;
      difficulty: DifficultyLevel;
      is_published: number;
    }>;

    const selectedQuiz =
      (requestedQuizId ? quizRows.find((q) => q.id === requestedQuizId) : null) || quizRows[0] || null;

    if (!selectedQuiz) {
      return res.json({
        quizzes: [],
        selectedQuizId: null,
        ctt: null,
        irt: null,
      });
    }

    const qRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(selectedQuiz.id) as Array<Record<string, unknown>>;

    const questions: QuestionRecord[] = qRows.map((r) => ({
      id: String(r.id),
      quizId: String(r.quiz_id),
      creatorId: String(r.creator_id),
      type: String(r.type) as QuestionType,
      title: String(r.title),
      description: String(r.description || ''),
      options: safeJsonParse(r.options_json, []),
      difficulty: String(r.difficulty) as DifficultyLevel,
      topic: String(r.topic || 'General'),
      subtopic: String(r.subtopic || ''),
      marks: Number(r.marks) || 1,
      negativeMarks: Number(r.negative_marks) || 0,
      partialCredit: Boolean(r.partial_credit),
      timeLimitSec: r.time_limit_sec ? Number(r.time_limit_sec) : null,
      mediaUrl: String(r.media_url || ''),
      mediaType: (String(r.media_type || '') as QuestionRecord['mediaType']) || '',
      tags: safeJsonParse(r.tags_json, []),
      learningObjective: String(r.learning_objective || ''),
      inQuestionBank: Boolean(r.in_question_bank),
      isAiDraft: Boolean(r.is_ai_draft),
      aiSourceRef: String(r.ai_source_ref || ''),
      version: Number(r.version) || 1,
      position: Number(r.position) || 0,
    }));

    const attemptRows = db
      .prepare(
        `SELECT percentage, answers_json, analysis_json
         FROM attempts
         WHERE quiz_id = ? AND status IN ('submitted','expired')
         ORDER BY submitted_at DESC
         LIMIT 500`,
      )
      .all(selectedQuiz.id) as Array<{
      percentage: number;
      answers_json: string;
      analysis_json: string;
    }>;

    const parsedAttempts = attemptRows.map((a) => {
      const analysis = safeJsonParse<{ evaluations?: Array<{ questionId: string; isCorrect: boolean }> }>(
        a.analysis_json,
        {},
      );
      return {
        percentage: Number(a.percentage) || 0,
        answers: safeJsonParse<Record<string, unknown>>(a.answers_json, {}),
        evaluations: Array.isArray(analysis.evaluations) ? analysis.evaluations : [],
      };
    });

    const ctt = computeClassicalTestTheory(selectedQuiz.id, questions, parsedAttempts);
    const irt = computeTwoParameterIrtSummary(selectedQuiz.id, questions, parsedAttempts);

    // Also include lightweight per-quiz counts for selector display
    const quizCounts = quizRows.map((qz) => {
      const countRow = db
        .prepare("SELECT COUNT(*) as c FROM attempts WHERE quiz_id = ? AND status IN ('submitted','expired')")
        .get(qz.id) as { c: number };
      return {
        id: qz.id,
        title: qz.title,
        category: qz.category,
        difficulty: qz.difficulty,
        isPublished: Boolean(qz.is_published),
        submittedAttempts: Number(countRow?.c || 0),
      };
    });

    res.json({
      quizzes: quizCounts,
      selectedQuizId: selectedQuiz.id,
      ctt,
      irt,
    });
  });

  return router;
}
