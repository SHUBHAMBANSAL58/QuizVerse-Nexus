import crypto from 'node:crypto';
import { db } from '../db';
import { emitDomainEvent } from '../observability';
import { validatePublicWebhookUrl } from '../../src/lib/interopStandards';
import {
  buildMemoryPalaceGraph,
  runTruthEngineVerification,
  type TruthAuditReport,
} from '../../src/lib/titanEngines';
import {
  compileHolodeckSceneFromPrompt,
  type HolodeckPresetId,
  type HolodeckSceneConfig,
} from '../../src/lib/titanHolodeck';
import {
  generateSkillFromRequest,
  type SkillForgeKind,
} from '../../src/lib/titanSkillForge';

function safeParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

// =========================================================================
// TITAN HOLODECK SERVICES
// =========================================================================

export function createOrGenerateHolodeckScene(
  userId: string,
  params: {
    prompt: string;
    presetId?: HolodeckPresetId;
    paramValues?: Record<string, number>;
    title?: string;
  },
) {
  const sceneConfig = compileHolodeckSceneFromPrompt(params.prompt, {
    presetId: params.presetId,
    paramValues: params.paramValues,
  });
  const id = `holo-${crypto.randomUUID().slice(0, 12)}`;
  const shareToken = crypto.randomBytes(8).toString('hex');
  const title = String(params.title || sceneConfig.title).trim().slice(0, 96) || sceneConfig.title;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO titan_holodeck_scenes
      (id, user_id, title, prompt, preset_id, scene_config_json, share_token, is_shared, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    userId,
    title,
    String(params.prompt || sceneConfig.prompt).slice(0, 500),
    sceneConfig.presetId,
    JSON.stringify(sceneConfig),
    shareToken,
    now,
    now,
  );

  return {
    id,
    title,
    prompt: params.prompt,
    presetId: sceneConfig.presetId,
    sceneConfig,
    shareToken,
    isShared: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function listHolodeckScenes(userId: string) {
  const rows = db
    .prepare(
      `SELECT id, title, prompt, preset_id, scene_config_json, share_token, is_shared, created_at, updated_at
       FROM titan_holodeck_scenes
       WHERE user_id = ?
       ORDER BY updated_at DESC
       LIMIT 30`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    prompt: String(r.prompt),
    presetId: String(r.preset_id) as HolodeckPresetId,
    sceneConfig: safeParse<HolodeckSceneConfig>(r.scene_config_json, compileHolodeckSceneFromPrompt('binary search')),
    shareToken: String(r.share_token),
    isShared: Boolean(r.is_shared),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function saveAndShareHolodeckScene(
  userId: string,
  sceneId: string,
  opts?: { share?: boolean; paramValues?: Record<string, number> },
) {
  const existing = db
    .prepare('SELECT * FROM titan_holodeck_scenes WHERE id = ? AND user_id = ?')
    .get(sceneId, userId) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('Holodeck scene not found.');

  let cfg = safeParse<HolodeckSceneConfig>(
    existing.scene_config_json,
    compileHolodeckSceneFromPrompt(String(existing.prompt)),
  );
  if (opts?.paramValues) {
    cfg = compileHolodeckSceneFromPrompt(String(existing.prompt), {
      presetId: cfg.presetId,
      paramValues: opts.paramValues,
    });
  }
  const isShared = opts?.share !== undefined ? (opts.share ? 1 : 0) : Number(existing.is_shared);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE titan_holodeck_scenes
    SET scene_config_json = ?, is_shared = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(JSON.stringify(cfg), isShared, now, sceneId, userId);

  return {
    id: String(existing.id),
    title: String(existing.title),
    presetId: cfg.presetId,
    sceneConfig: cfg,
    shareToken: String(existing.share_token),
    isShared: Boolean(isShared),
    updatedAt: now,
  };
}

export function getSharedHolodeckScene(shareToken: string) {
  const row = db
    .prepare(
      `SELECT id, title, prompt, preset_id, scene_config_json, share_token, is_shared, updated_at
       FROM titan_holodeck_scenes
       WHERE share_token = ? AND is_shared = 1`,
    )
    .get(shareToken) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    title: String(row.title),
    prompt: String(row.prompt),
    presetId: String(row.preset_id) as HolodeckPresetId,
    sceneConfig: safeParse<HolodeckSceneConfig>(row.scene_config_json, compileHolodeckSceneFromPrompt('binary search')),
    shareToken: String(row.share_token),
    updatedAt: String(row.updated_at),
  };
}

// =========================================================================
// TITAN SKILL FORGE SERVICES (7-Stage Sandboxed Workflow)
// =========================================================================

export function createForgedSkill(
  userId: string,
  params: { requestPrompt: string; kind?: SkillForgeKind; name?: string },
) {
  const forged = generateSkillFromRequest(params);
  const id = `skill-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO titan_forged_skills
      (id, user_id, name, description, kind, stage, spec_json, validation_report_json, approved, published, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
  `).run(
    id,
    userId,
    forged.name,
    forged.description,
    forged.kind,
    forged.stage,
    JSON.stringify(forged.spec),
    JSON.stringify(forged.validationReport),
    now,
    now,
  );

  return {
    id,
    ...forged,
    approved: false,
    published: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function listForgedSkills(userId: string) {
  const rows = db
    .prepare(
      `SELECT id, name, description, kind, stage, spec_json, validation_report_json, approved, published, created_at, updated_at
       FROM titan_forged_skills
       WHERE user_id = ? OR published = 1
       ORDER BY updated_at DESC
       LIMIT 40`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description),
    kind: String(r.kind) as SkillForgeKind,
    stage: String(r.stage),
    spec: safeParse<Record<string, unknown>>(r.spec_json, {}),
    validationReport: safeParse<Record<string, unknown>>(r.validation_report_json, {}),
    approved: Boolean(r.approved),
    published: Boolean(r.published),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function approveAndPublishForgedSkill(
  userId: string,
  skillId: string,
  explicitApproval: boolean,
) {
  if (!explicitApproval) {
    throw new Error('Explicit user approval is required to publish a Skill Forge widget.');
  }
  const row = db
    .prepare('SELECT * FROM titan_forged_skills WHERE id = ? AND user_id = ?')
    .get(skillId, userId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Forged skill not found.');
  const report = safeParse<{ passed?: boolean }>(row.validation_report_json, {});
  if (!report.passed) {
    throw new Error('Cannot publish a skill that failed static sandbox validation.');
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE titan_forged_skills
    SET stage = 'published', approved = 1, published = 1, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(now, skillId, userId);

  emitDomainEvent({
    eventType: 'titan.skill_forge.published',
    actorId: userId,
    entityType: 'titan_forged_skill',
    entityId: skillId,
    payload: { skillId, name: row.name },
  });

  return {
    id: String(row.id),
    name: String(row.name),
    stage: 'published',
    approved: true,
    published: true,
    updatedAt: now,
  };
}

// =========================================================================
// TITAN COMMAND MESH CONNECTORS (Scoped + Revocable + SSRF Guarded)
// =========================================================================

const ALLOWED_PROVIDERS = new Set([
  'github',
  'google_workspace',
  'microsoft_365',
  'cloud_storage',
  'lms_xapi',
  'mcp_server',
]);

export function listCommandMeshConnectors(userId: string) {
  const rows = db
    .prepare(
      `SELECT id, provider, label, scopes_json, status, credential_hint, endpoint_url, last_health_check_at, latency_ms, created_at, updated_at
       FROM titan_connectors
       WHERE user_id = ?
       ORDER BY updated_at DESC`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    provider: String(r.provider),
    label: String(r.label),
    scopes: safeParse<string[]>(r.scopes_json, []),
    status: String(r.status),
    credentialHint: String(r.credential_hint),
    endpointUrl: String(r.endpoint_url),
    lastHealthCheckAt: r.last_health_check_at ? String(r.last_health_check_at) : null,
    latencyMs: Number(r.latency_ms) || 0,
    updatedAt: String(r.updated_at),
  }));
}

export function registerCommandMeshConnector(
  userId: string,
  params: {
    provider: string;
    label: string;
    scopes?: string[];
    endpointUrl?: string;
    credentialHint?: string;
  },
) {
  if (!ALLOWED_PROVIDERS.has(params.provider)) {
    throw new Error('Unsupported connector provider.');
  }
  const cleanLabel = String(params.label || '').trim().slice(0, 80);
  if (cleanLabel.length < 2) {
    throw new Error('Connector label must be at least 2 characters.');
  }
  const endpointUrl = String(params.endpointUrl || '').trim();
  if (endpointUrl) {
    const check = validatePublicWebhookUrl(endpointUrl);
    if (!check.valid) {
      throw new Error(check.reason || 'Connector endpoint URL failed SSRF validation.');
    }
  }
  const scopes = Array.isArray(params.scopes) && params.scopes.length > 0
    ? params.scopes.map((s) => String(s).trim().slice(0, 48)).filter(Boolean).slice(0, 8)
    : ['read:context'];

  const id = `conn-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const hint = String(params.credentialHint || 'oauth-scoped-token').slice(0, 32);

  db.prepare(`
    INSERT INTO titan_connectors
      (id, user_id, provider, label, scopes_json, status, credential_hint, endpoint_url, last_health_check_at, latency_ms, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'connected', ?, ?, ?, 18, ?, ?)
  `).run(id, userId, params.provider, cleanLabel, JSON.stringify(scopes), hint, endpointUrl, now, now, now);

  return {
    id,
    provider: params.provider,
    label: cleanLabel,
    scopes,
    status: 'connected',
    credentialHint: hint,
    endpointUrl,
    lastHealthCheckAt: now,
    latencyMs: 18,
  };
}

export function checkConnectorHealth(userId: string, connectorId: string) {
  const row = db
    .prepare('SELECT * FROM titan_connectors WHERE id = ? AND user_id = ?')
    .get(connectorId, userId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Connector not found.');

  const t0 = Date.now();
  // Local DB + SSRF re-verification probe
  const endpoint = String(row.endpoint_url || '');
  let status = String(row.status);
  if (status !== 'revoked' && endpoint) {
    const v = validatePublicWebhookUrl(endpoint);
    status = v.valid ? 'connected' : 'degraded';
  }
  const latencyMs = Math.max(1, Date.now() - t0 + 4);
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE titan_connectors
    SET status = ?, last_health_check_at = ?, latency_ms = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(status, now, latencyMs, now, connectorId, userId);

  return {
    id: connectorId,
    status,
    latencyMs,
    checkedAt: now,
  };
}

export function revokeCommandMeshConnector(userId: string, connectorId: string) {
  const info = db
    .prepare(
      `UPDATE titan_connectors
       SET status = 'revoked', credential_hint = 'revoked', updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(new Date().toISOString(), connectorId, userId);
  if (info.changes === 0) throw new Error('Connector not found.');
  emitDomainEvent({
    eventType: 'titan.connector.revoked',
    actorId: userId,
    entityType: 'titan_connector',
    entityId: connectorId,
    payload: { connectorId },
  });
  return { ok: true, id: connectorId, status: 'revoked' };
}

// =========================================================================
// TITAN TRUTH ENGINE PERSISTENCE
// =========================================================================

export function runAndPersistTruthAudit(
  userId: string,
  params: {
    userRole?: string;
    subject: string;
    taskId?: string | null;
    claims?: string[];
    sourceText?: string;
    quizId?: string;
  },
): TruthAuditReport & { id: string; taskId: string | null; report: TruthAuditReport; createdAt: string } {
  let questions: Array<{
    id: string;
    type: string;
    title: string;
    options?: Array<{ id: string; text: string }>;
    correctAnswer?: unknown;
  }> = [];

  if (params.quizId) {
    const quizRow = db
      .prepare('SELECT id, creator_id FROM quizzes WHERE id = ?')
      .get(params.quizId) as { id: string; creator_id: string } | undefined;
    if (!quizRow) {
      const err = new Error(`Quiz "${params.quizId}" not found.`) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const isOwnerOrAdmin = quizRow.creator_id === userId || params.userRole === 'admin';
    if (!isOwnerOrAdmin) {
      const err = new Error('Only the quiz owner or an administrator can run a key-level truth audit on this assessment.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const qRows = db
      .prepare('SELECT id, type, title, options_json, correct_answer_json FROM questions WHERE quiz_id = ?')
      .all(params.quizId) as Array<Record<string, unknown>>;
    questions = qRows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      title: String(r.title),
      options: safeParse<Array<{ id: string; text: string }>>(r.options_json, []),
      correctAnswer: safeParse<unknown>(r.correct_answer_json, ''),
    }));
  }

  const report = runTruthEngineVerification({
    subject: params.subject,
    claims: params.claims,
    sourceText: params.sourceText,
    questions,
  });

  const id = `truth-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO titan_truth_audits (id, user_id, task_id, subject, verdict, confidence_score, report_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    userId,
    params.taskId ?? null,
    report.subject,
    report.verdict,
    report.confidenceScore,
    JSON.stringify(report),
    now,
  );

  return { id, taskId: params.taskId ?? null, createdAt: now, report, ...report };
}

export function listTruthAudits(userId: string) {
  const rows = db
    .prepare(
      `SELECT id, task_id, subject, verdict, confidence_score, report_json, created_at
       FROM titan_truth_audits
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 25`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    taskId: r.task_id ? String(r.task_id) : null,
    subject: String(r.subject),
    verdict: String(r.verdict),
    confidenceScore: Number(r.confidence_score) || 0,
    report: safeParse<TruthAuditReport>(r.report_json, runTruthEngineVerification({ subject: String(r.subject) })),
    createdAt: String(r.created_at),
  }));
}

// =========================================================================
// TITAN MEMORY PALACE 3D GRAPH & CRUD
// =========================================================================

export function getMemoryPalaceOverview(userId: string) {
  const attempts = db
    .prepare(
      `SELECT a.quiz_id, a.percentage, q.title as quiz_title, q.category
       FROM attempts a
       JOIN quizzes q ON q.id = a.quiz_id
       WHERE a.user_id = ? AND a.status = 'submitted'
       ORDER BY a.submitted_at DESC
       LIMIT 30`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const topicMap: Record<string, { sum: number; count: number }> = {};
  const quizList: Array<{ id: string; title: string; category: string }> = [];
  const seenQuiz = new Set<string>();

  for (const a of attempts) {
    const cat = String(a.category || 'General');
    const pct = Number(a.percentage) || 0;
    if (!topicMap[cat]) topicMap[cat] = { sum: 0, count: 0 };
    topicMap[cat].sum += pct;
    topicMap[cat].count += 1;

    const qid = String(a.quiz_id);
    if (!seenQuiz.has(qid)) {
      seenQuiz.add(qid);
      quizList.push({
        id: qid,
        title: String(a.quiz_title || 'Assessment'),
        category: cat,
      });
    }
  }

  const topicMastery: Record<string, number> = {};
  for (const [k, v] of Object.entries(topicMap)) {
    topicMastery[k] = v.count > 0 ? Math.round(v.sum / v.count) : 50;
  }

  const memories = db
    .prepare(
      `SELECT id, memory_type, topic, content, updated_at
       FROM learning_memories
       WHERE user_id = ? AND user_approved = 1
       ORDER BY updated_at DESC
       LIMIT 25`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const plans = db
    .prepare(
      `SELECT id, title
       FROM nexus_study_plans
       WHERE user_id = ?
       ORDER BY updated_at DESC
       LIMIT 10`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const graph = buildMemoryPalaceGraph({
    topicMastery,
    recentQuizzes: quizList,
    persistentMemories: memories.map((m) => ({
      id: String(m.id),
      topic: String(m.topic),
      content: String(m.content),
    })),
    studyPlans: plans.map((p) => ({
      id: String(p.id),
      title: String(p.title),
    })),
  });

  return {
    graph,
    memories: memories.map((m) => ({
      id: String(m.id),
      memoryType: String(m.memory_type),
      topic: String(m.topic),
      content: String(m.content),
      updatedAt: String(m.updated_at),
    })),
    studyPlans: plans.map((p) => ({ id: String(p.id), title: String(p.title) })),
  };
}

export function updateApprovedMemory(
  userId: string,
  memoryId: string,
  patch: { topic?: string; content?: string },
) {
  const existing = db
    .prepare('SELECT id, topic, content FROM learning_memories WHERE id = ? AND user_id = ?')
    .get(memoryId, userId) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('Memory entry not found.');

  const topic = patch.topic ? String(patch.topic).trim().slice(0, 120) : String(existing.topic);
  const content = patch.content ? String(patch.content).trim().slice(0, 1200) : String(existing.content);
  const now = new Date().toISOString();
  db.prepare('UPDATE learning_memories SET topic = ?, content = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(topic, content, now, memoryId, userId);

  return { id: memoryId, topic, content, updatedAt: now };
}

export function deleteApprovedMemory(userId: string, memoryId: string): boolean {
  const info = db
    .prepare('DELETE FROM learning_memories WHERE id = ? AND user_id = ?')
    .run(memoryId, userId);
  return info.changes > 0;
}
