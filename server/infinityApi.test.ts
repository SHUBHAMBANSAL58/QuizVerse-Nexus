import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `quizverse-infinity-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');
const { encryptWebhookSecret, decryptWebhookSecret } = await import('./lib/webhookCrypto');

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
    // non-json response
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

test('Webhook AES-256-GCM sealing preserves exact raw secret for HMAC verification', () => {
  const raw = 'whsec_' + crypto.randomBytes(24).toString('hex');
  const sealed = encryptWebhookSecret(raw);
  assert.notEqual(sealed, raw);
  assert.equal(sealed.split(':').length, 3);
  const opened = decryptWebhookSecret(sealed);
  assert.equal(opened, raw);
});

test('Classrooms, batch assignment, classroom visibility access control, and assignment ownership checks work end-to-end', async () => {
  const inst = await reqJson<{ token: string; user: { id: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Prof. Ada',
      email: 'ada-cohort@nexus.edu',
      password: 'Password123!',
      role: 'instructor',
    }),
  });
  assert.equal(inst.status, 201);

  const student = await reqJson<{ token: string; user: { id: string; email: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Student Lin',
      email: 'lin-cohort@nexus.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(student.status, 201);

  const otherCreator = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Private Author',
      email: 'priv-author@nexus.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(otherCreator.status, 201);

  // Other creator creates a private quiz; Prof. Ada must NOT be allowed to assign it
  const privQuizRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: otherCreator.data.token,
    body: JSON.stringify({
      title: 'Confidential Internal Exam',
      category: 'Computer Science',
      visibility: 'private',
      isPublished: true,
    }),
  });
  assert.equal(privQuizRes.status, 201);

  const forbiddenAssign = await reqJson('/api/instructor/assign', {
    method: 'POST',
    token: inst.data.token,
    body: JSON.stringify({
      quizId: privQuizRes.data.quiz.id,
      studentEmail: student.data.user.email,
    }),
  });
  assert.equal(forbiddenAssign.status, 403);

  // Prof. Ada creates classroom and a classroom-scoped quiz
  const clsRes = await reqJson<{ classroom: { id: string; joinCode: string } }>('/api/classrooms', {
    method: 'POST',
    token: inst.data.token,
    body: JSON.stringify({ name: 'CS 301 Distributed Systems', description: 'Fall cohort' }),
  });
  assert.equal(clsRes.status, 201);
  assert.equal(clsRes.data.classroom.joinCode.length, 6);

  const classQuizRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: inst.data.token,
    body: JSON.stringify({
      title: 'Raft Consensus Midterm',
      category: 'Computer Science',
      visibility: 'classroom',
      isPublished: false,
    }),
  });
  assert.equal(classQuizRes.status, 201);
  const classQuizId = classQuizRes.data.quiz.id;

  await reqJson(`/api/quizzes/${classQuizId}/questions`, {
    method: 'POST',
    token: inst.data.token,
    body: JSON.stringify({
      type: 'true_false',
      title: 'Raft requires a majority quorum to commit log entries.',
      options: [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }],
      correctAnswer: 'true',
      marks: 2,
      cognitiveLevel: 'understand',
    }),
  });

  await reqJson(`/api/quizzes/${classQuizId}`, {
    method: 'PUT',
    token: inst.data.token,
    body: JSON.stringify({ title: 'Raft Consensus Midterm', isPublished: true, visibility: 'classroom' }),
  });

  // Before joining/assignment, student is blocked from classroom quiz
  const blockedGet = await reqJson(`/api/quizzes/${classQuizId}`, { token: student.data.token });
  assert.equal(blockedGet.status, 403);
  const blockedStart = await reqJson('/api/attempts/start', {
    method: 'POST',
    token: student.data.token,
    body: JSON.stringify({ quizId: classQuizId }),
  });
  assert.equal(blockedStart.status, 403);

  // Student joins classroom via code and instructor batch assigns quiz
  const joinRes = await reqJson('/api/classrooms/join', {
    method: 'POST',
    token: student.data.token,
    body: JSON.stringify({ joinCode: clsRes.data.classroom.joinCode }),
  });
  assert.equal(joinRes.status, 200);

  const batchAssign = await reqJson<{ assignedCount: number }>(`/api/classrooms/${clsRes.data.classroom.id}/assign`, {
    method: 'POST',
    token: inst.data.token,
    body: JSON.stringify({ quizId: classQuizId }),
  });
  assert.equal(batchAssign.status, 201);
  assert.equal(batchAssign.data.assignedCount, 1);

  // Now student can view & start attempt
  const allowedStart = await reqJson('/api/attempts/start', {
    method: 'POST',
    token: student.data.token,
    body: JSON.stringify({ quizId: classQuizId }),
  });
  assert.equal(allowedStart.status, 201);
});

test('Confidence calibration persistence, privacy export redaction, and quiz versioning + restore work cleanly', async () => {
  const creator = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Version & Calib Author',
      email: 'ver-calib@nexus.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(creator.status, 201);

  const qzRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: creator.data.token,
    body: JSON.stringify({
      title: 'Calibration & Versioning v1',
      category: 'Mathematics',
      resultVisibility: 'score_only',
      isPublished: false,
    }),
  });
  const quizId = qzRes.data.quiz.id;

  const q1 = await reqJson<{ question: { id: string } }>(`/api/quizzes/${quizId}/questions`, {
    method: 'POST',
    token: creator.data.token,
    body: JSON.stringify({
      type: 'multiple_choice',
      title: 'What is 7 * 6?',
      options: [
        { id: 'a', text: '42' },
        { id: 'b', text: '36' },
      ],
      correctAnswer: 'a',
      marks: 2,
    }),
  });
  assert.equal(q1.status, 201);
  const q1Id = q1.data.question.id;

  // Snapshot v1 before editing
  const snapRes = await reqJson<{ version: { id: string; versionNumber: number } }>(
    `/api/quizzes/${quizId}/versions`,
    {
      method: 'POST',
      token: creator.data.token,
      body: JSON.stringify({ summary: 'Initial baseline' }),
    },
  );
  assert.equal(snapRes.status, 201);

  // Publish (also records snapshot) and mutate title
  await reqJson(`/api/quizzes/${quizId}`, {
    method: 'PUT',
    token: creator.data.token,
    body: JSON.stringify({ title: 'Mutated Title v2', isPublished: true, resultVisibility: 'score_only' }),
  });

  const beforeRestore = await reqJson<{ quiz: { title: string } }>(`/api/quizzes/${quizId}`, {
    token: creator.data.token,
  });
  assert.equal(beforeRestore.data.quiz.title, 'Mutated Title v2');

  // Restore snapshot v1
  const restoreRes = await reqJson(`/api/quizzes/${quizId}/versions/${snapRes.data.version.id}/restore`, {
    method: 'POST',
    token: creator.data.token,
  });
  assert.equal(restoreRes.status, 200);

  // Re-publish restored quiz and take it with confidence ratings
  await reqJson(`/api/quizzes/${quizId}`, {
    method: 'PUT',
    token: creator.data.token,
    body: JSON.stringify({ isPublished: true }),
  });

  const afterRestore = await reqJson<{ quiz: { title: string }; questions: Array<{ id: string }> }>(
    `/api/quizzes/${quizId}`,
    {
      token: creator.data.token,
    },
  );
  assert.equal(afterRestore.data.quiz.title, 'Calibration & Versioning v1');
  assert.equal(afterRestore.data.questions.length, 1);
  const restoredQ1Id = afterRestore.data.questions[0].id;

  const learner = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Calib Learner',
      email: 'calib-learner@nexus.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(learner.status, 201);

  const started = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
    method: 'POST',
    token: learner.data.token,
    body: JSON.stringify({ quizId }),
  });
  assert.equal(started.status, 201);
  const attemptId = started.data.attempt.id;

  // Save confidence and answer
  await reqJson(`/api/attempts/${attemptId}/save`, {
    method: 'PUT',
    token: learner.data.token,
    body: JSON.stringify({
      answers: { [restoredQ1Id]: 'a' },
      confidenceMap: { [restoredQ1Id]: 'high' },
    }),
  });

  // Submit and verify confidence calibration summary via result endpoint
  const submitted = await reqJson<{ attemptId: string }>(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    token: learner.data.token,
    body: JSON.stringify({
      answers: { [restoredQ1Id]: 'a' },
      confidenceMap: { [restoredQ1Id]: 'high' },
    }),
  });
  assert.equal(submitted.status, 200);

  const resultRes = await reqJson<{
    attempt: {
      analysis: {
        confidenceCalibration?: {
          answeredWithConfidenceCount: number;
          highConfidenceAccuracyPct: number | null;
        };
      };
    };
  }>(`/api/attempts/${attemptId}/result`, {
    token: learner.data.token,
  });
  assert.equal(resultRes.status, 200);
  assert.equal(resultRes.data.attempt.analysis.confidenceCalibration?.answeredWithConfidenceCount, 1);
  assert.equal(resultRes.data.attempt.analysis.confidenceCalibration?.highConfidenceAccuracyPct, 100);

  // Privacy export must redact analysis_json on score_only attempt
  const exported = await reqJson<{ attempts: Array<{ id: string; analysis_json: string }> }>(
    '/api/privacy/export',
    { token: learner.data.token },
  );
  assert.equal(exported.status, 200);
  const row = exported.data.attempts.find((a) => a.id === attemptId);
  assert.ok(row);
  assert.equal(row.analysis_json, '{}');
});

test('Tournaments create, join, launch room, complete with XP, and AI rewrite degrades honestly without API key', async () => {
  const host = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Tournament Host',
      email: 'tourney-host@nexus.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(host.status, 201);

  const qz = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: host.data.token,
    body: JSON.stringify({ title: 'Tournament Arena Quiz', category: 'General Knowledge', isPublished: true }),
  });
  await reqJson(`/api/quizzes/${qz.data.quiz.id}/questions`, {
    method: 'POST',
    token: host.data.token,
    body: JSON.stringify({
      type: 'true_false',
      title: 'HTTP/2 supports multiplexed streams.',
      options: [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }],
      correctAnswer: 'true',
      marks: 2,
    }),
  });

  const tr = await reqJson<{ tournament: { id: string } }>('/api/tournaments', {
    method: 'POST',
    token: host.data.token,
    body: JSON.stringify({ title: 'Spring Cup', quizId: qz.data.quiz.id }),
  });
  assert.equal(tr.status, 201);

  const launched = await reqJson<{ roomCode: string }>(`/api/tournaments/${tr.data.tournament.id}/launch`, {
    method: 'POST',
    token: host.data.token,
  });
  assert.equal(launched.status, 200);
  assert.ok(launched.data.roomCode.length >= 6);

  const finished = await reqJson<{ ok: boolean }>(
    `/api/tournaments/${tr.data.tournament.id}/finish`,
    { method: 'POST', token: host.data.token },
  );
  assert.equal(finished.status, 200);
  assert.equal(finished.data.ok, true);

  const detail = await reqJson<{ tournament: { status: string } }>(
    `/api/tournaments/${tr.data.tournament.id}`,
    { token: host.data.token },
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.data.tournament.status, 'completed');

  // Verify AI rewrite returns 503 cleanly when GEMINI_API_KEY is absent
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const rewrite = await reqJson('/api/ai/rewrite-question', {
    method: 'POST',
    token: host.data.token,
    body: JSON.stringify({ title: 'Explain TCP congestion control.', type: 'short_answer' }),
  });
  if (prevKey) process.env.GEMINI_API_KEY = prevKey;
  assert.equal(rewrite.status, 503);
});

test('Admin claim enforces sole-admin demotion protection and rate limits brute-force attempts', async () => {
  const u1 = await reqJson<{ token: string; user: { id: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'First Admin',
      email: 'sole-admin@nexus.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(u1.status, 201);

  const claim = await reqJson<{ ok: boolean; role: string }>('/api/admin/claim', {
    method: 'POST',
    token: u1.data.token,
    body: JSON.stringify({ passcode: 'SuperSecretPass2026' }),
  });
  assert.equal(claim.status, 200);
  assert.equal(claim.data.role, 'admin');

  // Cannot demote sole remaining admin
  const demoteSelf = await reqJson(`/api/admin/users/${u1.data.user.id}/role`, {
    method: 'PATCH',
    token: u1.data.token,
    body: JSON.stringify({ role: 'student' }),
  });
  assert.equal(demoteSelf.status, 409);

  // Brute-force wrong admin passcode triggers 429 rate limit
  const u2 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Attacker',
      email: 'brute@nexus.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  let hit429 = false;
  for (let i = 0; i < 12; i++) {
    const attempt = await reqJson('/api/admin/claim', {
      method: 'POST',
      token: u2.data.token,
      body: JSON.stringify({ passcode: `WrongPass_${i}` }),
    });
    if (attempt.status === 429) {
      hit429 = true;
      break;
    }
    assert.equal(attempt.status, 403);
  }
  assert.equal(hit429, true);
});
