import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `quizverse-supernova-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');

let server: http.Server;
let baseUrl = '';

async function reqJson<T = Record<string, unknown>>(
  route: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ status: number; data: T; text: string }> {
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
    // non-json
  }
  return { status: res.status, data, text };
}

before(async () => {
  initDatabase();
  const app = express();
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

test('Studio Blueprint Composer composes from bank and applies items to owned quiz while blocking non-owners', async () => {
  const c1 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Blueprint Author',
      email: 'bp-author@supernova.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(c1.status, 201);
  const authorToken = c1.data.token;

  const c2 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Other User',
      email: 'bp-other@supernova.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  const otherToken = c2.data.token;

  const quizRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: authorToken,
    body: JSON.stringify({
      title: 'Blueprint Target Quiz',
      description: 'Testing blueprint apply workflow',
      category: 'Computer Science',
      difficulty: 'intermediate',
    }),
  });
  assert.equal(quizRes.status, 201);
  const quizId = quizRes.data.quiz.id;

  // Preview without applying
  const preview = await reqJson<{ allocatedCount: number; poolSize: number; appliedCount: number }>(
    '/api/studio/compose-blueprint',
    {
      method: 'POST',
      token: authorToken,
      body: JSON.stringify({
        totalQuestions: 3,
        durationBudgetMinutes: 15,
        difficultyMix: { beginner: 1, intermediate: 1, advanced: 1 },
      }),
    },
  );
  assert.equal(preview.status, 200);
  assert.ok(preview.data.poolSize >= 1);
  assert.equal(preview.data.appliedCount, 0);

  // Non-owner blocked from applying to author's quiz
  const blockedApply = await reqJson('/api/studio/compose-blueprint', {
    method: 'POST',
    token: otherToken,
    body: JSON.stringify({ totalQuestions: 2, applyToQuizId: quizId }),
  });
  assert.equal(blockedApply.status, 403);

  // Owner applies composed items
  const applied = await reqJson<{ appliedCount: number; allocatedCount: number }>(
    '/api/studio/compose-blueprint',
    {
      method: 'POST',
      token: authorToken,
      body: JSON.stringify({ totalQuestions: 2, applyToQuizId: quizId }),
    },
  );
  assert.equal(applied.status, 200);
  assert.equal(applied.data.appliedCount, applied.data.allocatedCount);
  assert.ok(applied.data.appliedCount >= 1);
});

test('Psychometric Research endpoint enforces N >= 15 gate and activates 2PL IRT when N >= 15', async () => {
  const reg = await reqJson<{ token: string; user: { id: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Psychometrician',
      email: 'irt@supernova.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  const token = reg.data.token;
  const creatorId = reg.data.user.id;

  const qz = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token,
    body: JSON.stringify({
      title: 'IRT Threshold Verification Exam',
      description: 'Validates N >= 15 2PL IRT gate.',
      category: 'Data Science',
      difficulty: 'intermediate',
    }),
  });
  const quizId = qz.data.quiz.id;

  const qAdd = await reqJson<{ question: { id: string } }>(`/api/quizzes/${quizId}/questions`, {
    method: 'POST',
    token,
    body: JSON.stringify({
      type: 'multiple_choice',
      title: 'Which logistic curve slope parameter controls item discrimination in 2PL IRT?',
      options: [
        { id: 'a', text: 'Slope parameter a' },
        { id: 'b', text: 'Intercept constant pi' },
      ],
      correctAnswer: 'a',
    }),
  });
  assert.equal(qAdd.status, 201);
  const questionId = qAdd.data.question.id;

  // Before 15 submissions -> sufficientForIrt must be false
  const gatedRes = await reqJson<{ irt: { sufficientForIrt: boolean; sampleSize: number } }>(
    `/api/research/psychometrics?quizId=${quizId}`,
    { token },
  );
  assert.equal(gatedRes.status, 200);
  assert.equal(gatedRes.data.irt.sufficientForIrt, false);
  assert.equal(gatedRes.data.irt.sampleSize, 0);

  // Insert 15 submitted attempts directly via SQLite for deterministic threshold check
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 3_600_000).toISOString();
  const insertAtt = db.prepare(`
    INSERT INTO attempts (
      id, quiz_id, user_id, status, answers_json, analysis_json,
      earned_marks, total_marks, percentage, passed, time_taken_sec, started_at, expires_at, submitted_at
    ) VALUES (?, ?, ?, 'submitted', '{}', ?, ?, 2, ?, ?, 60, ?, ?, ?)
  `);
  for (let i = 0; i < 15; i++) {
    const correct = i >= 5;
    const pct = correct ? 100 : 0;
    insertAtt.run(
      `att-irt-${i}`,
      quizId,
      creatorId,
      JSON.stringify({ evaluations: [{ questionId, isCorrect: correct }] }),
      correct ? 2 : 0,
      pct,
      correct ? 1 : 0,
      now,
      expires,
      now,
    );
  }

  const activeRes = await reqJson<{
    irt: { sufficientForIrt: boolean; sampleSize: number; items: Array<{ discriminationA: number }> };
  }>(`/api/research/psychometrics?quizId=${quizId}`, { token });
  assert.equal(activeRes.status, 200);
  assert.equal(activeRes.data.irt.sufficientForIrt, true);
  assert.equal(activeRes.data.irt.sampleSize, 15);
  assert.equal(activeRes.data.irt.items.length, 1);
  assert.ok(activeRes.data.irt.items[0].discriminationA >= 0.25);
});

test('Developer Console enforces one-time API key disclosure, SSRF blocking on webhooks, and xAPI export', async () => {
  const reg = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Dev Integrator',
      email: 'dev@supernova.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  const token = reg.data.token;

  // Create API key -> returns rawToken once; list hides raw token
  const createdKey = await reqJson<{ key: { id: string; keyPrefix: string }; rawToken: string }>('/api/developer/keys', {
    method: 'POST',
    token,
    body: JSON.stringify({ name: 'LMS Sync Key', scope: 'read:exports' }),
  });
  assert.equal(createdKey.status, 201);
  assert.ok(createdKey.data.rawToken.startsWith('qvn_live_'));

  const listKeys = await reqJson<{ keys: Array<{ id: string; rawToken?: string }> }>('/api/developer/keys', { token });
  assert.equal(listKeys.status, 200);
  assert.equal(listKeys.data.keys.length, 1);
  assert.equal(listKeys.data.keys[0].rawToken, undefined);

  // SSRF webhook rejection
  const badHook = await reqJson<{ error: string }>('/api/developer/webhooks', {
    method: 'POST',
    token,
    body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data' }),
  });
  assert.equal(badHook.status, 400);

  // Valid public webhook creation + delete
  const goodHook = await reqJson<{ webhook: { id: string }; signingSecret: string }>('/api/developer/webhooks', {
    method: 'POST',
    token,
    body: JSON.stringify({ url: 'https://hooks.example.org/quizverse', events: ['attempt.submitted'] }),
  });
  assert.equal(goodHook.status, 201);
  assert.ok(goodHook.data.signingSecret.startsWith('whsec_'));

  const delHook = await reqJson(`/api/developer/webhooks/${goodHook.data.webhook.id}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(delHook.status, 200);

  const revokeKey = await reqJson(`/api/developer/keys/${createdKey.data.key.id}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(revokeKey.status, 200);

  // Export seeded quiz as xAPI 1.0.3 JSON
  const xapi = await reqJson<{ count: number; statements: Array<{ version: string }> }>(
    '/api/developer/quizzes/quiz-distributed-systems/export-xapi',
    { token },
  );
  assert.equal(xapi.status, 200);
  assert.ok(xapi.data.count >= 2);
  assert.equal(xapi.data.statements[0].version, '1.0.3');
});

test('Privacy & Notification preferences, Teach-Back memory opt-out, scoped memory purge, and Chem/Algo simulations work end-to-end', async () => {
  const reg = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Privacy Learner',
      email: 'privacy@supernova.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  const token = reg.data.token;

  // Update notification preferences
  const notifUpdate = await reqJson<{ preferences: { duelInvites: boolean; weeklyDigest: boolean } }>(
    '/api/notifications/preferences',
    {
      method: 'PUT',
      token,
      body: JSON.stringify({ duelInvites: false, weeklyDigest: true }),
    },
  );
  assert.equal(notifUpdate.status, 200);
  assert.equal(notifUpdate.data.preferences.duelInvites, false);
  assert.equal(notifUpdate.data.preferences.weeklyDigest, true);

  // Teach-back with saveToMemory enabled first -> saves memory
  const tbSaved = await reqJson<{ evaluation: { evaluationSource: string }; savedMemoryId: string | null }>(
    '/api/ai/teach-back',
    {
      method: 'POST',
      token,
      body: JSON.stringify({
        topic: 'Stoichiometry',
        expectedConcepts: ['limiting reagent', 'molar ratio'],
        explanation: 'The limiting reagent runs out first because it yields the fewest moles of product.',
        saveToMemory: true,
      }),
    },
  );
  assert.equal(tbSaved.status, 200);
  assert.ok(['gemini_live', 'local_rubric'].includes(tbSaved.data.evaluation.evaluationSource));
  assert.ok(tbSaved.data.savedMemoryId);

  // Disable storeTeachBackMemories -> subsequent teach-back does NOT store memory
  const privUpdate = await reqJson<{ preferences: { storeTeachBackMemories: boolean } }>(
    '/api/privacy/preferences',
    {
      method: 'PUT',
      token,
      body: JSON.stringify({ storeTeachBackMemories: false, shareAnonymizedPulse: false }),
    },
  );
  assert.equal(privUpdate.status, 200);
  assert.equal(privUpdate.data.preferences.storeTeachBackMemories, false);

  const tbBlocked = await reqJson<{ savedMemoryId: string | null }>('/api/ai/teach-back', {
    method: 'POST',
    token,
    body: JSON.stringify({
      topic: 'BFS vs DFS',
      explanation: 'BFS uses a FIFO queue so it discovers shortest unweighted paths first.',
      saveToMemory: true,
    }),
  });
  assert.equal(tbBlocked.status, 200);
  assert.equal(tbBlocked.data.savedMemoryId, null);

  // Scoped purge clears topic_note / misconception memories
  const purge = await reqJson<{ deletedCount: number }>('/api/privacy/purge-memories', {
    method: 'POST',
    token,
    body: JSON.stringify({}),
  });
  assert.equal(purge.status, 200);
  assert.equal(purge.data.deletedCount, 1);

  // Generate Chemistry & Algorithm quizzes from simulation endpoint
  const chemSim = await reqJson<{ quizId: string; category: string; questionCount: number }>(
    '/api/simulations/generate-quiz',
    {
      method: 'POST',
      token,
      body: JSON.stringify({
        simType: 'chemistry',
        chemistryParams: { reactionId: 'water_synthesis', massAGrams: 8, massBGrams: 32 },
      }),
    },
  );
  assert.equal(chemSim.status, 201);
  assert.equal(chemSim.data.category, 'Chemistry');
  assert.equal(chemSim.data.questionCount, 4);

  const algoSim = await reqJson<{ quizId: string; category: string; questionCount: number }>(
    '/api/simulations/generate-quiz',
    {
      method: 'POST',
      token,
      body: JSON.stringify({
        simType: 'algorithm',
        algorithmParams: { algorithmId: 'quick_sort', inputArray: [15, 3, 22, 8] },
      }),
    },
  );
  assert.equal(algoSim.status, 201);
  assert.equal(algoSim.data.category, 'Computer Science');
  assert.equal(algoSim.data.questionCount, 4);
});
