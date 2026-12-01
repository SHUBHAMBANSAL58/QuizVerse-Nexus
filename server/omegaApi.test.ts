import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';

const tempDbPath = path.join(os.tmpdir(), `quizverse-omega-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');
const { executeAiTask, getRouterHealthSnapshot, resetAiRouterForTests } = await import('./aiRouter');
const { recordHttpRequestMetric } = await import('./observability');

let server: http.Server;
let baseUrl = '';

async function reqJson<T = Record<string, unknown>>(
  route: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  const res = await fetch(`${baseUrl}${route}`, { ...options, headers });
  const text = await res.text();
  let data = {} as T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    // ignore non-json
  }
  return { status: res.status, data };
}

before(async () => {
  initDatabase();
  const app = express();
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
      const start = Date.now();
      res.on('finish', () => recordHttpRequestMetric(res.statusCode, Date.now() - start));
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter());

  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tempDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

test('AI Router caches idempotent explanations, retries transient 503s, and opens circuit breaker on consecutive failures', async () => {
  resetAiRouterForTests();
  let calls = 0;
  const fakeClient = () => ({}) as GoogleGenAI;

  // 1. Retries transient 503 once then succeeds and caches result
  const first = await executeAiTask<string>({
    taskType: 'explanation',
    cacheKey: 'test-cache-key',
    clientFactory: fakeClient,
    sleepFn: async () => {},
    execute: async () => {
      calls += 1;
      if (calls === 1) throw new Error('503 Service Unavailable');
      return { result: 'Cached explanation payload' };
    },
  });
  assert.equal(first.result, 'Cached explanation payload');
  assert.equal(first.cacheHit, false);
  assert.equal(calls, 2);

  // 2. Second identical call hits cache without calling executor
  const second = await executeAiTask<string>({
    taskType: 'explanation',
    cacheKey: 'test-cache-key',
    clientFactory: fakeClient,
    sleepFn: async () => {},
    execute: async () => {
      calls += 1;
      return { result: 'Should not execute' };
    },
  });
  assert.equal(second.cacheHit, true);
  assert.equal(second.result, 'Cached explanation payload');
  assert.equal(calls, 2);

  // 3. Consecutive failures open circuit breaker (threshold = 4)
  for (let i = 0; i < 4; i++) {
    await assert.rejects(() =>
      executeAiTask<string>({
        taskType: 'study_chat',
        clientFactory: fakeClient,
        sleepFn: async () => {},
        execute: async () => {
          throw new Error('500 Upstream error');
        },
      }),
    );
  }
  const health = getRouterHealthSnapshot();
  const breaker = health.circuitBreakers.find((b) => b.model === 'gemini-4-hydrogen');
  assert.equal(breaker?.state, 'open');

  await assert.rejects(
    () =>
      executeAiTask<string>({
        taskType: 'study_chat',
        clientFactory: fakeClient,
        sleepFn: async () => {},
        execute: async () => ({ result: 'blocked' }),
      }),
    /circuit breaker is temporarily open/i,
  );
  resetAiRouterForTests();
});

test('Observability requires admin role, tracks metrics, and persists feature flag toggles', async () => {
  const regStudent = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Student One',
      email: 'student1@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(regStudent.status, 201);
  const studentToken = regStudent.data.token;

  const regAdmin = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Admin User',
      email: 'admin@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  const adminToken = regAdmin.data.token;

  // Claim admin
  const claim = await reqJson('/api/admin/claim', {
    method: 'POST',
    token: adminToken,
    body: JSON.stringify({ passcode: 'SuperAdmin123!' }),
  });
  assert.equal(claim.status, 200);

  // Non-admin blocked from observability
  const forbidden = await reqJson('/api/observability/summary', { token: studentToken });
  assert.equal(forbidden.status, 403);

  // Admin receives real summary
  const summary = await reqJson<{
    http: { totalRequests: number };
    featureFlags: Array<{ key: string; enabled: boolean }>;
  }>('/api/observability/summary', { token: adminToken });
  assert.equal(summary.status, 200);
  assert.ok(summary.data.http.totalRequests >= 1);
  assert.ok(summary.data.featureFlags.some((f) => f.key === 'memory_engine_enabled'));

  // Toggle flag off & back on
  const toggleOff = await reqJson<{ flag: { enabled: boolean } }>('/api/admin/feature-flags/memory_engine_enabled', {
    method: 'PATCH',
    token: adminToken,
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(toggleOff.status, 200);
  assert.equal(toggleOff.data.flag.enabled, false);

  const memBlocked = await reqJson('/api/memory', { token: studentToken });
  assert.equal(memBlocked.status, 403);

  await reqJson('/api/admin/feature-flags/memory_engine_enabled', {
    method: 'PATCH',
    token: adminToken,
    body: JSON.stringify({ enabled: true }),
  });
});

test('Nexus Memory Engine enforces strict per-user isolation and auto-captures attempt misconceptions', async () => {
  const u1 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Learner A',
      email: 'learnerA@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  const u2 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Learner B',
      email: 'learnerB@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  const tokenA = u1.data.token;
  const tokenB = u2.data.token;

  const created = await reqJson<{ memory: { id: string; content: string } }>('/api/memory', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({
      memoryType: 'goal',
      topic: 'Raft Consensus',
      content: 'Master leader election edge cases this week.',
    }),
  });
  assert.equal(created.status, 201);
  const memId = created.data.memory.id;

  // User B cannot patch or delete User A's memory
  const crossPatch = await reqJson(`/api/memory/${memId}`, {
    method: 'PATCH',
    token: tokenB,
    body: JSON.stringify({ content: 'Tampered' }),
  });
  assert.equal(crossPatch.status, 404);

  const crossDel = await reqJson(`/api/memory/${memId}`, {
    method: 'DELETE',
    token: tokenB,
  });
  assert.equal(crossDel.status, 404);

  // User A can edit & export
  const edited = await reqJson<{ memory: { content: string } }>(`/api/memory/${memId}`, {
    method: 'PATCH',
    token: tokenA,
    body: JSON.stringify({ content: 'Updated Raft study goal.' }),
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.memory.content, 'Updated Raft study goal.');

  // Start & submit a seeded quiz with wrong answers to trigger automated misconception memory
  const start = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ quizId: 'quiz-distributed-systems' }),
  });
  assert.equal(start.status, 201);

  const submit = await reqJson(`/api/attempts/${start.data.attempt.id}/submit`, {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ answers: { 'q-ds-1': 'b' } }),
  });
  assert.equal(submit.status, 200);

  const listAfter = await reqJson<{ memories: Array<{ memoryType: string; source: string }> }>('/api/memory', {
    token: tokenA,
  });
  assert.ok(listAfter.data.memories.some((m) => m.memoryType === 'misconception' && m.source === 'assessment_analysis'));
});

test('Multimodal document parser & AI Council agent registry enforce validation and boundaries', async () => {
  const reg = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Creator M',
      email: 'creatorm@omega.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  const token = reg.data.token;

  const docRes = await reqJson<{ document: { sections: Array<{ sourceRef: string }>; detectedTopics: string[] } }>(
    '/api/multimodal/parse-document',
    {
      method: 'POST',
      token,
      body: JSON.stringify({
        fileName: 'security.md',
        text: '# Parameterized Queries\nPrepared statements bind parameters safely.\n# Password Hashing\nUse scrypt or Argon2id.',
      }),
    },
  );
  assert.equal(docRes.status, 200);
  assert.equal(docRes.data.document.sections.length, 2);

  const badMime = await reqJson('/api/multimodal/vision-analyze', {
    method: 'POST',
    token,
    body: JSON.stringify({ mimeType: 'image/svg+xml', imageBase64: 'AAAA' }),
  });
  assert.equal(badMime.status, 400);

  const agents = await reqJson<{ agents: Array<{ id: string; stage: string }> }>('/api/ai/council/agents');
  assert.equal(agents.status, 200);
  assert.ok(agents.data.agents.length >= 6);
  assert.ok(agents.data.agents.some((a) => a.stage === 'parallel_review'));
});

test('Catalog bias vetting blocks biased questions on create/update and Question Architect validates inputs', async () => {
  const regCreator = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Architect Creator',
      email: 'architect@omega.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(regCreator.status, 201);
  const creatorToken = regCreator.data.token;

  const createdQuiz = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      title: 'Bias Gate Verification Quiz',
      description: 'Verifies automated bias vetting before catalog entry.',
      category: 'Computer Science',
      difficulty: 'intermediate',
    }),
  });
  assert.equal(createdQuiz.status, 201);
  const quizId = createdQuiz.data.quiz.id;

  // 1. Biased question is blocked with 422 before entering catalog
  const blockedCreate = await reqJson<{ error: string; biasAudit: { passed: boolean; status: string } }>(
    `/api/quizzes/${quizId}/questions`,
    {
      method: 'POST',
      token: creatorToken,
      body: JSON.stringify({
        type: 'multiple_choice',
        title: 'Why do old people can\'t learn modern cryptography concepts?',
        options: [
          { id: 'a', text: 'Memory limits' },
          { id: 'b', text: 'Hardware limits' },
        ],
        correctAnswer: 'a',
      }),
    },
  );
  assert.equal(blockedCreate.status, 422);
  assert.equal(blockedCreate.data.biasAudit.passed, false);
  assert.equal(blockedCreate.data.biasAudit.status, 'rejected_bias');

  // 2. Clean objective-aligned question succeeds with 201 and biasAudit.passed === true
  const cleanCreate = await reqJson<{ question: { id: string }; biasAudit: { passed: boolean; status: string } }>(
    `/api/quizzes/${quizId}/questions`,
    {
      method: 'POST',
      token: creatorToken,
      body: JSON.stringify({
        type: 'multiple_choice',
        title: 'Which cryptographic property prevents an attacker from altering a signed message undetected?',
        options: [
          { id: 'a', text: 'Integrity and authenticity' },
          { id: 'b', text: 'Lossless compression' },
          { id: 'c', text: 'Static IP routing' },
        ],
        correctAnswer: 'a',
        learningObjective: 'Evaluate cryptographic signature guarantees.',
      }),
    },
  );
  assert.equal(cleanCreate.status, 201);
  assert.equal(cleanCreate.data.biasAudit.passed, true);
  assert.equal(cleanCreate.data.biasAudit.status, 'vetted_clean');

  // 3. Updating a clean question with severe bias is blocked with 422
  const blockedUpdate = await reqJson<{ biasAudit: { passed: boolean } }>(
    `/api/questions/${cleanCreate.data.question.id}`,
    {
      method: 'PUT',
      token: creatorToken,
      body: JSON.stringify({
        title: 'This is a crazy user bug because women naturally avoid security audits.',
      }),
    },
  );
  assert.equal(blockedUpdate.status, 422);
  assert.equal(blockedUpdate.data.biasAudit.passed, false);

  // 4. Question Architect endpoint enforces auth and input validation
  const unauthArch = await reqJson('/api/ai/council/architect', {
    method: 'POST',
    body: JSON.stringify({ topic: 'Consensus' }),
  });
  assert.equal(unauthArch.status, 401);

  const emptyArch = await reqJson('/api/ai/council/architect', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({ cognitiveLevel: 'evaluate', learningObjectives: '' }),
  });
  assert.equal(emptyArch.status, 400);

  // 5. Vision endpoint accepts optional focusPrompt and handles missing Gemini key cleanly (503) or valid response (200)
  const validPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const visionRes = await reqJson<{ error?: string; analysis?: unknown }>('/api/multimodal/vision-analyze', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      mimeType: 'image/png',
      imageBase64: validPngB64,
      topicHint: 'Cell Membrane',
      focusPrompt: 'Identify phospholipid bilayer transport channels',
    }),
  });
  assert.ok([200, 503].includes(visionRes.status));
});

test('Multi-Model Router dynamically switches models, fails over on transient errors, and logs token usage; Nexus Orchestrator enforces boundaries & validation', async () => {
  resetAiRouterForTests();
  const fakeClient = () => ({}) as GoogleGenAI;

  // 1. Failover from gemini-4-hydrogen -> gemini-3.1-flash-lite on transient error + token tracking
  const attemptedModels: string[] = [];
  const routed = await executeAiTask<{ ok: boolean }>({
    taskType: 'question_generation',
    agentId: 'question_architect_agent',
    costPreference: 'balanced',
    clientFactory: fakeClient,
    sleepFn: async () => {},
    execute: async ({ model }) => {
      attemptedModels.push(model);
      if (model === 'gemini-4-hydrogen') {
        throw new Error('503 Service Unavailable');
      }
      return {
        result: { ok: true },
        rawResponse: {
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
        } as never,
      };
    },
  });
  assert.equal(routed.primaryModel, 'gemini-4-hydrogen');
  assert.equal(routed.model, 'gemini-3.1-flash-lite');
  assert.equal(routed.fallbackUsed, true);
  assert.equal(routed.retryCount, 2);
  assert.equal(routed.inputTokens, 120);
  assert.equal(routed.outputTokens, 45);
  assert.ok(routed.estimatedCostUsd > 0);
  assert.ok(attemptedModels.includes('gemini-4-hydrogen'));
  assert.ok(attemptedModels.includes('gemini-3.1-flash-lite'));

  // 2. Orchestrator agents metadata & router telemetry endpoints
  const agentsRes = await reqJson<{ agents: Array<{ id: string; allowedRoles: string[]; permissionBoundary: string }> }>(
    '/api/ai/orchestrator/agents',
  );
  assert.equal(agentsRes.status, 200);
  assert.ok(agentsRes.data.agents.some((a) => a.id === 'question_architect_agent'));
  assert.ok(agentsRes.data.agents.some((a) => a.id === 'difficulty_calibrator_agent'));

  // Register student & creator to verify permission boundaries
  const regStud = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Orch Student',
      email: 'orch-student@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  const studentToken = regStud.data.token;

  const regCred = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Orch Creator',
      email: 'orch-creator@omega.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  const creatorToken = regCred.data.token;

  // Student blocked by permission boundary from Difficulty Calibration Agent (403)
  const studentBlocked = await reqJson<{ error: string }>('/api/ai/orchestrator/execute', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({
      agentId: 'difficulty_calibrator_agent',
      input: { questionTitle: 'What is the time complexity of binary search?' },
    }),
  });
  assert.equal(studentBlocked.status, 403);
  assert.match(studentBlocked.data.error, /permission boundary/i);

  // Creator receives 400 input validation error when omitting questionTitle for Difficulty Calibrator
  const invalidInput = await reqJson<{ error: string }>('/api/ai/orchestrator/execute', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      agentId: 'difficulty_calibrator_agent',
      input: { questionTitle: 'Hi' },
    }),
  });
  assert.equal(invalidInput.status, 400);

  // Router telemetry endpoint exposes 24h token & per-agent metrics to authenticated users
  const telemetryRes = await reqJson<{
    telemetry: {
      last24h: { totalInputTokens: number; totalOutputTokens: number; totalEstimatedCostUsd: number };
      byAgent: Array<{ agentId: string; inputTokens: number }>;
    };
  }>('/api/ai/router/telemetry', { token: creatorToken });
  assert.equal(telemetryRes.status, 200);
  assert.ok(telemetryRes.data.telemetry.last24h.totalInputTokens >= 120);
  assert.ok(telemetryRes.data.telemetry.byAgent.some((a) => a.agentId === 'question_architect_agent'));

  resetAiRouterForTests();
});

test('Assessment Auditor agent, Question Genome persistence, Memory Engine v2, and Science Lab quiz generation work end-to-end', async () => {
  // Register creator & student
  const regCreator = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Auditor Creator',
      email: 'auditor-creator@omega.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(regCreator.status, 201);
  const creatorToken = regCreator.data.token;

  const regLearner = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Memory Learner',
      email: 'memory-learner@omega.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(regLearner.status, 201);
  const learnerToken = regLearner.data.token;

  // 1. Create a quiz and add items with Question Genome tags
  const quizRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      title: 'Distributed Consensus Audit Target',
      description: 'Tests Question Genome and Assessment Auditor diagnostic checks.',
      category: 'Computer Science',
      difficulty: 'intermediate',
    }),
  });
  assert.equal(quizRes.status, 201);
  const quizId = quizRes.data.quiz.id;

  const qCreate = await reqJson<{
    question: { id: string; cognitiveLevel: string; sourceOrigin: string; questionGenome: { cognitiveLevel: string } };
  }>(`/api/quizzes/${quizId}/questions`, {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      type: 'multiple_choice',
      title: 'Which Raft mechanism prevents split-brain leader elections within the same term?',
      options: [
        { id: 'a', text: 'Majority quorum intersection ensures at most one winner' },
        { id: 'b', text: 'Global wall-clock synchronization' },
        { id: 'c', text: 'Static priority IDs only' },
        { id: 'd', text: 'Unordered UDP flooding' },
      ],
      correctAnswer: 'a',
      explanation: 'Any two majorities overlap in at least one server.',
      difficulty: 'intermediate',
      cognitiveLevel: 'analyze',
      sourceOrigin: 'question_architect',
      learningObjective: 'Analyze Raft election safety invariants.',
    }),
  });
  assert.equal(qCreate.status, 201);
  assert.equal(qCreate.data.question.cognitiveLevel, 'analyze');
  assert.equal(qCreate.data.question.sourceOrigin, 'question_architect');
  assert.equal(qCreate.data.question.questionGenome.cognitiveLevel, 'analyze');

  // Verify quality endpoint exposes Question Genome coverage report
  const qualityRes = await reqJson<{
    genomeReport: { totalQuestions: number; bloomDistribution: Record<string, number>; objectiveAlignmentPct: number };
  }>(`/api/quizzes/${quizId}/quality`, { token: creatorToken });
  assert.equal(qualityRes.status, 200);
  assert.equal(qualityRes.data.genomeReport.totalQuestions, 1);
  assert.equal(qualityRes.data.genomeReport.bloomDistribution.analyze, 1);
  assert.equal(qualityRes.data.genomeReport.objectiveAlignmentPct, 100);

  // 2. Assessment Auditor agent executes statistical/distractor audit and blocks unauthorized learners
  const studentAudit = await reqJson('/api/ai/orchestrator/execute', {
    method: 'POST',
    token: learnerToken,
    body: JSON.stringify({
      agentId: 'assessment_auditor_agent',
      input: { quizId },
    }),
  });
  assert.equal(studentAudit.status, 403);

  const creatorAudit = await reqJson<{
    execution: {
      agentId: string;
      output: {
        quizTitle: string;
        questionCount: number;
        statisticalValidityScore: number;
        distractorQualityScore: number;
        estimatedDiscrimination: number;
        itemFindings: Array<{ distractorScore: number; estimatedDiscrimination: number }>;
      };
    };
  }>('/api/ai/orchestrator/execute', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      agentId: 'assessment_auditor_agent',
      input: { quizId },
    }),
  });
  assert.equal(creatorAudit.status, 200);
  assert.equal(creatorAudit.data.execution.agentId, 'assessment_auditor_agent');
  assert.equal(creatorAudit.data.execution.output.questionCount, 1);
  assert.ok(creatorAudit.data.execution.output.statisticalValidityScore > 0);
  assert.equal(creatorAudit.data.execution.output.itemFindings.length, 1);

  // 3. Memory Engine v2: preferences, repeated misconception occurrence count, mastery history & reviewed
  const prefRes = await reqJson<{ preferredExplanationStyle: string }>('/api/memory/preferences', {
    method: 'PATCH',
    token: learnerToken,
    body: JSON.stringify({ preferredExplanationStyle: 'exam_prep' }),
  });
  assert.equal(prefRes.status, 200);
  assert.equal(prefRes.data.preferredExplanationStyle, 'exam_prep');

  for (let attemptNo = 0; attemptNo < 2; attemptNo++) {
    const start = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
      method: 'POST',
      token: learnerToken,
      body: JSON.stringify({ quizId: 'quiz-distributed-systems' }),
    });
    assert.equal(start.status, 201);
    const submit = await reqJson(`/api/attempts/${start.data.attempt.id}/submit`, {
      method: 'POST',
      token: learnerToken,
      body: JSON.stringify({ answers: { 'q-ds-1': 'b' } }),
    });
    assert.equal(submit.status, 200);
  }

  const insights = await reqJson<{
    preferredExplanationStyle: string;
    masteryHistory: Array<{ attemptId: string }>;
    recurringMisconceptions: Array<{ id: string; occurrenceCount: number }>;
    recommendations: Array<{ memoryId: string; retentionPct: number }>;
  }>('/api/memory/insights', { token: learnerToken });
  assert.equal(insights.status, 200);
  assert.equal(insights.data.preferredExplanationStyle, 'exam_prep');
  assert.ok(insights.data.masteryHistory.length >= 2);
  assert.ok(insights.data.recurringMisconceptions.some((m) => m.occurrenceCount >= 2));

  const targetMemId = insights.data.recurringMisconceptions[0].id;
  const revRes = await reqJson<{ memory: { lastReviewedAt: string | null } }>(`/api/memory/${targetMemId}/reviewed`, {
    method: 'POST',
    token: learnerToken,
  });
  assert.equal(revRes.status, 200);
  assert.ok(Boolean(revRes.data.memory.lastReviewedAt));

  // 4. Nexus Science Lab generates a playable QuizEngine assessment from pendulum telemetry
  const simQuiz = await reqJson<{ quizId: string; title: string; questionCount: number }>(
    '/api/simulations/generate-quiz',
    {
      method: 'POST',
      token: learnerToken,
      body: JSON.stringify({
        simType: 'pendulum',
        pendulumParams: { lengthM: 1.2, gravityMps2: 9.81, initialAngleDeg: 35, damping: 0.1 },
      }),
    },
  );
  assert.equal(simQuiz.status, 201);
  assert.equal(simQuiz.data.questionCount, 4);

  const playSimQuiz = await reqJson<{ attempt: { id: string }; questions: unknown[] }>('/api/attempts/start', {
    method: 'POST',
    token: learnerToken,
    body: JSON.stringify({ quizId: simQuiz.data.quizId }),
  });
  assert.equal(playSimQuiz.status, 201);
  assert.equal(playSimQuiz.data.questions.length, 4);
});



