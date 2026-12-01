import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, requireAuth, type AuthedRequest } from '../auth';
import {
  decryptWebhookSecret,
  encryptWebhookSecret,
  generateDeveloperApiKey,
  generateWebhookSigningSecret,
  resolvePublicHostname,
  signWebhookPayload,
} from '../lib/webhookCrypto';
import {
  buildAttemptXapiStatement,
  buildQuizXapiStatements,
  validatePublicWebhookUrl,
} from '../../src/lib/interopStandards';
import type { AttemptSummary, DifficultyLevel, QuestionRecord, QuestionType, QuizRecord, QuizVisibility, ResultVisibility } from '../../src/types/quiz';

const ALLOWED_SCOPES = new Set(['quizzes:read', 'attempts:read', 'xapi:export', 'webhooks:manage']);
const ALLOWED_EVENTS = new Set(['attempt.submitted', 'quiz.published', 'certificate.issued', 'webhook.test']);

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

export function createDeveloperRouter(): Router {
  const router = Router();

  // --- Developer API Keys (SHA-256 hashed at rest; raw secret returned once) ---
  router.get('/developer/keys', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, name, key_prefix as keyPrefix, scopes_json as scopesJson, last_used_at as lastUsedAt, revoked_at as revokedAt, created_at as createdAt
         FROM developer_api_keys
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      keys: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        keyPrefix: String(r.keyPrefix),
        scopes: safeJsonParse<string[]>(r.scopesJson, []),
        lastUsedAt: r.lastUsedAt ? String(r.lastUsedAt) : null,
        revokedAt: r.revokedAt ? String(r.revokedAt) : null,
        createdAt: String(r.createdAt),
      })),
    });
  });

  router.post('/developer/keys', requireAuth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (name.length < 2) {
      return res.status(400).json({ error: 'API key name must be at least 2 characters.' });
    }

    const rawScopes: unknown[] = Array.isArray(req.body?.scopes) ? req.body.scopes : ['quizzes:read', 'xapi:export'];
    const scopes = rawScopes
      .map(String)
      .filter((s) => ALLOWED_SCOPES.has(s));
    const finalScopes = scopes.length > 0 ? Array.from(new Set(scopes)) : ['quizzes:read', 'xapi:export'];

    const activeCount = db
      .prepare('SELECT COUNT(*) as c FROM developer_api_keys WHERE user_id = ? AND revoked_at IS NULL')
      .get(req.user!.id) as { c: number };
    if (Number(activeCount?.c || 0) >= 10) {
      return res.status(400).json({ error: 'Maximum of 10 active API keys per account.' });
    }

    const id = `key-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const { rawKey, keyPrefix, keyHash } = generateDeveloperApiKey();

    db.prepare(`
      INSERT INTO developer_api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.user!.id, name, keyPrefix, keyHash, JSON.stringify(finalScopes), now);

    logAudit(req.user!.id, 'developer.key_create', 'developer_api_key', id, { name, scopes: finalScopes });

    res.status(201).json({
      key: {
        id,
        name,
        keyPrefix,
        scopes: finalScopes,
        revokedAt: null,
        createdAt: now,
      },
      rawToken: rawKey,
      notice: 'Copy this token now. Only its SHA-256 hash is stored on the server.',
    });
  });

  router.delete('/developer/keys/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const now = new Date().toISOString();
    const info = db
      .prepare('UPDATE developer_api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
      .run(now, req.params.id, req.user!.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Active API key not found.' });
    }
    logAudit(req.user!.id, 'developer.key_revoke', 'developer_api_key', String(req.params.id));
    res.json({ ok: true, revokedAt: now });
  });

  // --- SSRF-Guarded Webhooks with HMAC-SHA256 Signing ---
  router.get('/developer/webhooks', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, url, events_json as eventsJson, secret_hint as secretHint, active, last_status_code as lastStatusCode, last_delivered_at as lastDeliveredAt, created_at as createdAt
         FROM developer_webhooks
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 25`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      webhooks: rows.map((r) => ({
        id: String(r.id),
        url: String(r.url),
        events: safeJsonParse<string[]>(r.eventsJson, []),
        secretHint: String(r.secretHint),
        active: Boolean(r.active),
        lastStatusCode: r.lastStatusCode !== null && r.lastStatusCode !== undefined ? Number(r.lastStatusCode) : null,
        lastDeliveredAt: r.lastDeliveredAt ? String(r.lastDeliveredAt) : null,
        createdAt: String(r.createdAt),
      })),
    });
  });

  router.post('/developer/webhooks', requireAuth, async (req: AuthedRequest, res: Response) => {
    const check = validatePublicWebhookUrl(String(req.body?.url || ''));
    if (!check.valid || !check.normalizedUrl) {
      return res.status(400).json({ error: check.reason || 'Invalid webhook URL.' });
    }
    const dnsCheck = await resolvePublicHostname(check.normalizedUrl);
    if (!dnsCheck.safe) {
      return res.status(400).json({ error: dnsCheck.reason || 'Webhook hostname resolves to a blocked address.' });
    }

    const rawEvents: unknown[] = Array.isArray(req.body?.events) ? req.body.events : ['attempt.submitted'];
    const events = rawEvents.map(String).filter((e) => ALLOWED_EVENTS.has(e));
    const finalEvents = events.length > 0 ? Array.from(new Set(events)) : ['attempt.submitted'];

    const id = `wh-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const { rawSecret, secretHint, secretHash } = generateWebhookSigningSecret();
    const secretCiphertext = encryptWebhookSecret(rawSecret);

    db.prepare(`
      INSERT INTO developer_webhooks (id, user_id, url, events_json, secret_hash, secret_ciphertext, secret_hint, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, req.user!.id, check.normalizedUrl, JSON.stringify(finalEvents), secretHash, secretCiphertext, secretHint, now);

    logAudit(req.user!.id, 'developer.webhook_create', 'developer_webhook', id, {
      url: check.normalizedUrl,
      events: finalEvents,
    });

    res.status(201).json({
      webhook: {
        id,
        url: check.normalizedUrl,
        events: finalEvents,
        secretHint,
        active: true,
        lastStatusCode: null,
        lastDeliveredAt: null,
        createdAt: now,
      },
      signingSecret: rawSecret,
      notice: 'Store this HMAC-SHA256 signing secret now; subsequent dispatches sign X-Nexus-Signature with this secret.',
    });
  });

  router.delete('/developer/webhooks/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const info = db
      .prepare('DELETE FROM developer_webhooks WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Webhook subscription not found.' });
    }
    res.json({ ok: true });
  });

  router.post('/developer/webhooks/:id/test', requireAuth, async (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare('SELECT * FROM developer_webhooks WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Webhook subscription not found.' });
    }

    const urlStr = String(row.url);
    const recheck = validatePublicWebhookUrl(urlStr);
    if (!recheck.valid) {
      return res.status(400).json({ error: recheck.reason || 'Webhook URL fails security validation.' });
    }
    const dnsRecheck = await resolvePublicHostname(urlStr);
    if (!dnsRecheck.safe) {
      return res.status(400).json({ error: dnsRecheck.reason || 'Webhook hostname resolves to a blocked address.' });
    }

    const timestampIso = new Date().toISOString();
    const bodyJson = JSON.stringify({
      event: 'webhook.test',
      timestamp: timestampIso,
      webhookId: String(row.id),
      actorId: req.user!.id,
      sample: {
        quizId: 'sample-quiz',
        percentage: 92,
      },
    });
    const decryptedSecret = row.secret_ciphertext
      ? decryptWebhookSecret(String(row.secret_ciphertext))
      : null;
    const signingKey = decryptedSecret || String(row.secret_hash);
    const signature = signWebhookPayload(signingKey, timestampIso, bodyJson);

    let statusCode = 0;
    let delivered = false;
    let deliveryMessage = '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(urlStr, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Nexus-Event': 'webhook.test',
          'X-Nexus-Timestamp': timestampIso,
          'X-Nexus-Signature': signature,
        },
        body: bodyJson,
      });
      statusCode = response.status;
      delivered = response.ok;
      deliveryMessage = response.ok
        ? `Remote endpoint acknowledged signed payload with HTTP ${response.status}.`
        : `Remote endpoint responded with HTTP ${response.status}.`;
    } catch (err) {
      statusCode = 0;
      delivered = false;
      deliveryMessage =
        err instanceof Error
          ? `Signed dispatch attempted; remote unreachable (${err.message}).`
          : 'Signed dispatch attempted; remote endpoint unreachable.';
    } finally {
      clearTimeout(timeout);
    }

    db.prepare('UPDATE developer_webhooks SET last_status_code = ?, last_delivered_at = ? WHERE id = ?').run(
      statusCode,
      timestampIso,
      row.id,
    );

    res.json({
      delivered,
      statusCode,
      signatureHeader: signature,
      timestamp: timestampIso,
      message: deliveryMessage,
    });
  });

  // --- ADL xAPI Statement Exporters ---
  router.get('/developer/quizzes/:id/export-xapi', requireAuth, (req: AuthedRequest, res: Response) => {
    const qzRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!qzRow) return res.status(404).json({ error: 'Quiz not found.' });

    const isOwner = String(qzRow.creator_id) === req.user!.id || req.user!.role === 'admin';
    if (!isOwner && !Boolean(qzRow.is_published)) {
      return res.status(403).json({ error: 'You do not have permission to export this unpublished quiz.' });
    }

    const qRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(qzRow.id) as Array<Record<string, unknown>>;

    const quiz: QuizRecord = {
      id: String(qzRow.id),
      creatorId: String(qzRow.creator_id),
      orgId: qzRow.org_id ? String(qzRow.org_id) : null,
      title: String(qzRow.title),
      description: String(qzRow.description || ''),
      category: String(qzRow.category || 'General'),
      difficulty: String(qzRow.difficulty || 'intermediate') as DifficultyLevel,
      instructions: String(qzRow.instructions || ''),
      durationMinutes: Number(qzRow.duration_minutes) || 15,
      passingScore: Number(qzRow.passing_score) || 60,
      maxAttempts: Number(qzRow.max_attempts) || 0,
      isPublished: Boolean(qzRow.is_published),
      visibility: String(qzRow.visibility || 'public') as QuizVisibility,
      randomizeQuestions: Boolean(qzRow.randomize_questions),
      randomizeOptions: Boolean(qzRow.randomize_options),
      negativeMarking: Boolean(qzRow.negative_marking),
      partialCredit: Boolean(qzRow.partial_credit),
      resultVisibility: String(qzRow.result_visibility || 'immediate_with_answers') as ResultVisibility,
      availableFrom: null,
      availableUntil: null,
      tags: safeJsonParse(qzRow.tags_json, []),
      resources: safeJsonParse(qzRow.resources_json, []),
      moderationStatus: String(qzRow.moderation_status || 'approved') as QuizRecord['moderationStatus'],
      createdAt: String(qzRow.created_at),
      updatedAt: String(qzRow.updated_at),
    };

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
      mediaUrl: '',
      mediaType: '',
      tags: safeJsonParse(r.tags_json, []),
      learningObjective: String(r.learning_objective || ''),
      cognitiveLevel: (r.cognitive_level ? String(r.cognitive_level) : 'apply') as QuestionRecord['cognitiveLevel'],
      inQuestionBank: Boolean(r.in_question_bank),
      isAiDraft: Boolean(r.is_ai_draft),
      aiSourceRef: String(r.ai_source_ref || ''),
      version: Number(r.version) || 1,
      position: Number(r.position) || 0,
    }));

    const statements = buildQuizXapiStatements({
      quiz,
      questions,
      actorName: req.user!.name,
      actorEmail: req.user!.email,
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="xapi-${quiz.id}.json"`);
    res.send(JSON.stringify({ format: 'ADL xAPI 1.0.3', count: statements.length, statements }, null, 2));
  });

  router.get('/developer/attempts/:id/export-xapi', requireAuth, (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare(
        `SELECT a.*, q.title as quiz_title, q.category as category
         FROM attempts a
         JOIN quizzes q ON q.id = a.quiz_id
         WHERE a.id = ?`,
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) return res.status(404).json({ error: 'Attempt not found.' });
    if (String(row.user_id) !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'You do not have permission to export this attempt.' });
    }

    const attempt: AttemptSummary = {
      id: String(row.id),
      quizId: String(row.quiz_id),
      quizTitle: String(row.quiz_title),
      category: String(row.category || 'General'),
      status: String(row.status) as AttemptSummary['status'],
      startedAt: String(row.started_at),
      expiresAt: String(row.expires_at),
      submittedAt: row.submitted_at ? String(row.submitted_at) : null,
      timeTakenSec: Number(row.time_taken_sec) || 0,
      totalMarks: Number(row.total_marks) || 0,
      earnedMarks: Number(row.earned_marks) || 0,
      percentage: Number(row.percentage) || 0,
      passed: Boolean(row.passed),
      correctCount: Number(row.correct_count) || 0,
      incorrectCount: Number(row.incorrect_count) || 0,
      unansweredCount: Number(row.unanswered_count) || 0,
    };

    const statement = buildAttemptXapiStatement({
      attempt,
      learnerName: req.user!.name,
      learnerEmail: req.user!.email,
    });

    res.json({ format: 'ADL xAPI 1.0.3', statement });
  });

  return router;
}
