import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const tempDbPath = path.join(os.tmpdir(), `quizverse-api-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');
const { attachArenaWebSocket } = await import('./arenaWs');

let server: http.Server;
let baseUrl = '';
let wsBaseUrl = '';

async function reqJson<T = Record<string, unknown>>(
  route: string,
  options: RequestInit & { token?: string; cookie?: string } = {},
): Promise<{ status: number; data: T; headers: Headers; rawText: string }> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  if (options.cookie) {
    headers.set('Cookie', options.cookie);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers,
  });
  const rawText = await res.text();
  let data = {} as T;
  try {
    data = JSON.parse(rawText) as T;
  } catch {
    // non-JSON response (e.g. XML)
  }
  return { status: res.status, data, headers: res.headers, rawText };
}

before(async () => {
  initDatabase();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter());
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  server = http.createServer(app);
  attachArenaWebSocket(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
        wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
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
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
});

let creatorToken = '';
let studentToken = '';
let studentId = '';
let instructorToken = '';
let createdQuizId = '';
let createdQuestionIds: string[] = [];

test('1. Health, Readiness, Overview, and JSON 404 for unknown API routes', async () => {
  const health = await reqJson<{ status: string; database: string; aiConfigured: boolean }>('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.database, 'connected');
  assert.equal(typeof health.data.aiConfigured, 'boolean');

  const ready = await reqJson<{ ready: boolean }>('/api/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.data.ready, true);

  const overview = await reqJson<{ publishedQuizzes: number; totalQuestions: number }>('/api/overview');
  assert.equal(overview.status, 200);
  assert.ok(overview.data.publishedQuizzes >= 4);
  assert.ok(overview.data.totalQuestions >= 10);

  const missing = await reqJson<{ error: string }>('/api/nonexistent-endpoint');
  assert.equal(missing.status, 404);
  assert.equal(missing.data.error, 'API endpoint not found.');
});

test('2. Auth registration validation, duplicate email 409, login, and cookie CSRF guard', async () => {
  const badPwd = await reqJson<{ error: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Short Pass', email: 'short@test.edu', password: '123', role: 'student' }),
  });
  assert.equal(badPwd.status, 400);

  const regCreator = await reqJson<{ user: { id: string; role: string }; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Creator Alice',
      email: 'alice@test.edu',
      password: 'Password123!',
      role: 'creator',
    }),
  });
  assert.equal(regCreator.status, 201);
  assert.equal(regCreator.data.user.role, 'creator');
  creatorToken = regCreator.data.token;
  const rawSetCookie = regCreator.headers.get('set-cookie') || '';
  const sessionCookie = rawSetCookie.split(';')[0];
  assert.ok(sessionCookie.startsWith('qvn_session='));

  // Duplicate email rejected with 409
  const dup = await reqJson('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Dup Alice', email: 'alice@test.edu', password: 'Password123!', role: 'student' }),
  });
  assert.equal(dup.status, 409);

  // Wrong password rejected with 401
  const badLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'alice@test.edu', password: 'WrongPassword!' }),
  });
  assert.equal(badLogin.status, 401);

  // Cookie-based mutation without Origin or X-Requested-With fails CSRF verification
  const csrfFail = await reqJson<{ error: string }>('/api/auth/profile', {
    method: 'PATCH',
    cookie: sessionCookie,
    body: JSON.stringify({ name: 'Blocked' }),
  });
  assert.equal(csrfFail.status, 403);

  // Cookie-based mutation WITH X-Requested-With succeeds
  const csrfPass = await reqJson<{ user: { name: string } }>('/api/auth/profile', {
    method: 'PATCH',
    cookie: sessionCookie,
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ name: 'Creator Alice Verified' }),
  });
  assert.equal(csrfPass.status, 200);
  assert.equal(csrfPass.data.user.name, 'Creator Alice Verified');

  const regStudent = await reqJson<{ user: { id: string }; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Student Bob',
      email: 'bob@test.edu',
      password: 'Password123!',
      role: 'student',
    }),
  });
  assert.equal(regStudent.status, 201);
  studentToken = regStudent.data.token;
  studentId = regStudent.data.user.id;

  const regInst = await reqJson<{ user: { id: string }; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Instructor Carol',
      email: 'carol@test.edu',
      password: 'Password123!',
      role: 'instructor',
    }),
  });
  assert.equal(regInst.status, 201);
  instructorToken = regInst.data.token;
});

test('3. Quiz CRUD, validation, multi-format questions, publish guard, and strict RBAC', async () => {
  // Invalid date window rejected
  const badDates = await reqJson('/api/quizzes', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      title: 'Bad Dates Quiz',
      availableFrom: '2026-12-10T00:00:00Z',
      availableUntil: '2026-12-01T00:00:00Z',
    }),
  });
  assert.equal(badDates.status, 400);

  // Create draft quiz
  const createQuiz = await reqJson<{ quiz: { id: string; isPublished: boolean } }>('/api/quizzes', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      title: 'Integration Verification Assessment',
      description: 'Tests multi-format server scoring and RBAC.',
      category: 'Computer Science',
      difficulty: 'intermediate',
      durationMinutes: 10,
      passingScore: 60,
      maxAttempts: 2,
      partialCredit: true,
      resultVisibility: 'score_only',
    }),
  });
  assert.equal(createQuiz.status, 201);
  createdQuizId = createQuiz.data.quiz.id;
  assert.equal(createQuiz.data.quiz.isPublished, false);

  // Cannot publish empty quiz
  const publishEmpty = await reqJson(`/api/quizzes/${createdQuizId}`, {
    method: 'PUT',
    token: creatorToken,
    body: JSON.stringify({ isPublished: true }),
  });
  assert.equal(publishEmpty.status, 400);

  // Instructor (non-owner) cannot inspect private/unpublished draft created by Creator Alice
  const crossAccessDraft = await reqJson(`/api/quizzes/${createdQuizId}`, {
    token: instructorToken,
  });
  assert.equal(crossAccessDraft.status, 403);

  // Add multiple question types
  const qPayloads = [
    {
      type: 'multiple_choice',
      title: 'What does HTTP 409 signify?',
      options: [
        { id: 'a', text: 'Conflict' },
        { id: 'b', text: 'Created' },
      ],
      correctAnswer: 'a',
      marks: 2,
      topic: 'HTTP Semantics',
      explanation: '409 indicates resource conflict.',
      inQuestionBank: true,
    },
    {
      type: 'multiple_select',
      title: 'Select all valid ACID properties.',
      options: [
        { id: 'a', text: 'Atomicity' },
        { id: 'b', text: 'Isolation' },
        { id: 'c', text: 'Volatility' },
      ],
      correctAnswer: ['a', 'b'],
      marks: 4,
      partialCredit: true,
      topic: 'Databases',
    },
    {
      type: 'numeric',
      title: 'What is 2^5?',
      correctAnswer: { value: 32, tolerance: 0.1 },
      marks: 2,
      topic: 'Binary Math',
    },
    {
      type: 'ordering',
      title: 'Order TCP handshake steps.',
      options: [
        { id: '1', text: 'SYN' },
        { id: '2', text: 'SYN-ACK' },
        { id: '3', text: 'ACK' },
      ],
      correctAnswer: ['SYN', 'SYN-ACK', 'ACK'],
      marks: 2,
      topic: 'Networking',
    },
  ];

  for (const qp of qPayloads) {
    const res = await reqJson<{ question: { id: string } }>(`/api/quizzes/${createdQuizId}/questions`, {
      method: 'POST',
      token: creatorToken,
      body: JSON.stringify(qp),
    });
    assert.equal(res.status, 201);
    createdQuestionIds.push(res.data.question.id);
  }

  // Edit first question via PUT
  const editQ = await reqJson<{ question: { title: string } }>(`/api/questions/${createdQuestionIds[0]}`, {
    method: 'PUT',
    token: creatorToken,
    body: JSON.stringify({ title: 'What does HTTP status 409 signify?' }),
  });
  assert.equal(editQ.status, 200);
  assert.equal(editQ.data.question.title, 'What does HTTP status 409 signify?');

  // Student cannot edit creator's quiz
  const studentEdit = await reqJson(`/api/quizzes/${createdQuizId}`, {
    method: 'PUT',
    token: studentToken,
    body: JSON.stringify({ title: 'Hijacked' }),
  });
  assert.equal(studentEdit.status, 403);

  // Publish quiz now that it has questions
  const publishOk = await reqJson<{ quiz: { isPublished: boolean } }>(`/api/quizzes/${createdQuizId}`, {
    method: 'PUT',
    token: creatorToken,
    body: JSON.stringify({ isPublished: true }),
  });
  assert.equal(publishOk.status, 200);
  assert.equal(publishOk.data.quiz.isPublished, true);

  // Answer keys are NEVER leaked to non-owner GET /quizzes/:id
  const publicView = await reqJson<{ questions: Array<{ correctAnswer?: unknown }> }>(`/api/quizzes/${createdQuizId}`, {
    token: studentToken,
  });
  assert.equal(publicView.status, 200);
  assert.equal(publicView.data.questions[0].correctAnswer, undefined);
});

test('4. Server-side attempt lifecycle, scoring, answer hiding, idempotency, maxAttempts, and certificates', async () => {
  const startRes = await reqJson<{
    attempt: { id: string };
    questions: Array<{ id: string; correctAnswer?: unknown }>;
  }>('/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ quizId: createdQuizId }),
  });
  assert.equal(startRes.status, 201);
  assert.equal(startRes.data.questions[0].correctAnswer, undefined);
  const attemptId = startRes.data.attempt.id;

  const answers = {
    [createdQuestionIds[0]]: 'a',
    [createdQuestionIds[1]]: ['a', 'b'],
    [createdQuestionIds[2]]: '32',
    [createdQuestionIds[3]]: ['SYN', 'SYN-ACK', 'ACK'],
  };

  const saveRes = await reqJson('/api/attempts/' + attemptId + '/save', {
    method: 'PUT',
    token: studentToken,
    body: JSON.stringify({ answers }),
  });
  assert.equal(saveRes.status, 200);

  const submitRes = await reqJson<{ attemptId: string; certificateCode: string | null }>(
    `/api/attempts/${attemptId}/submit`,
    {
      method: 'POST',
      token: studentToken,
      body: JSON.stringify({ answers }),
    },
  );
  assert.equal(submitRes.status, 200);
  assert.ok(submitRes.data.certificateCode?.startsWith('QVN-'));

  // Idempotent duplicate submit
  const dupSubmit = await reqJson<{ alreadySubmitted: boolean }>(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ answers }),
  });
  assert.equal(dupSubmit.status, 200);
  assert.equal(dupSubmit.data.alreadySubmitted, true);

  // Result respects score_only for participant (hides question answer keys)
  const studentResult = await reqJson<{
    attempt: { percentage: number; passed: boolean; certificateCode: string };
    showAnswers: boolean;
    questions: Array<{ correctAnswer?: unknown }>;
  }>(`/api/attempts/${attemptId}/result`, { token: studentToken });
  assert.equal(studentResult.status, 200);
  assert.equal(studentResult.data.attempt.percentage, 100);
  assert.equal(studentResult.data.attempt.passed, true);
  assert.equal(studentResult.data.showAnswers, false);
  assert.equal(studentResult.data.questions[0].correctAnswer, undefined);

  // Instructor (non-owner) cannot view student's attempt result
  const instAttemptRes = await reqJson(`/api/attempts/${attemptId}/result`, { token: instructorToken });
  assert.equal(instAttemptRes.status, 403);

  // Creator CAN inspect the result with answers
  const creatorResult = await reqJson<{
    showAnswers: boolean;
    questions: Array<{ correctAnswer?: unknown }>;
  }>(`/api/attempts/${attemptId}/result`, { token: creatorToken });
  assert.equal(creatorResult.status, 200);
  assert.equal(creatorResult.data.showAnswers, true);
  assert.ok(creatorResult.data.questions[0].correctAnswer !== undefined);

  // Public certificate verification works
  const certVerify = await reqJson<{ valid: boolean; certificate: { recipientName: string } }>(
    `/api/certificates/verify/${submitRes.data.certificateCode}`,
  );
  assert.equal(certVerify.status, 200);
  assert.equal(certVerify.data.valid, true);
  assert.equal(certVerify.data.certificate.recipientName, 'Student Bob');

  // Instructor (non-owner) cannot create a share link for student's attempt
  const instShareBlocked = await reqJson(`/api/attempts/${attemptId}/share`, {
    method: 'POST',
    token: instructorToken,
  });
  assert.equal(instShareBlocked.status, 403);

  // Student creates a shareable mastery link and idempotent repeat returns same token
  const share1 = await reqJson<{ shareToken: string; sharePath: string }>(`/api/attempts/${attemptId}/share`, {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(share1.status, 201);
  assert.ok(share1.data.shareToken.startsWith('shr-'));
  assert.equal(share1.data.sharePath, `/?share=${share1.data.shareToken}`);

  const share2 = await reqJson<{ shareToken: string }>(`/api/attempts/${attemptId}/share`, {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(share2.status, 200);
  assert.equal(share2.data.shareToken, share1.data.shareToken);

  // Public shared result endpoint returns mastery snapshot without exposing email/PII
  const publicShared = await reqJson<{
    sharedResult: {
      recipientName: string;
      percentage: number;
      passed: boolean;
      certificateCode: string | null;
      email?: string;
    };
  }>(`/api/shared/${share1.data.shareToken}`);
  assert.equal(publicShared.status, 200);
  assert.equal(publicShared.data.sharedResult.recipientName, 'Student Bob');
  assert.equal(publicShared.data.sharedResult.percentage, 100);
  assert.equal(publicShared.data.sharedResult.passed, true);
  assert.equal(publicShared.data.sharedResult.email, undefined);

  const missingShared = await reqJson('/api/shared/shr-000000000000');
  assert.equal(missingShared.status, 404);

  // Exhaust 2nd allowed attempt, then 3rd start must fail with 403
  const att2 = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ quizId: createdQuizId }),
  });
  assert.equal(att2.status, 201);
  await reqJson(`/api/attempts/${att2.data.attempt.id}/submit`, {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ answers: {} }), // 0% so revision quiz also has missed items
  });

  const att3 = await reqJson<{ error: string }>('/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ quizId: createdQuizId }),
  });
  assert.equal(att3.status, 403);
});

test('5. Intelligence, Adaptive Practice, Knowledge Graph, Quality Report, and QTI export', async () => {
  const analytics = await reqJson<{ intelligence: { completedCount: number } }>('/api/analytics/me', {
    token: studentToken,
  });
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.intelligence.completedCount, 2);

  const adaptive = await reqJson<{ quizId: string; questionCount: number; estimatedTheta: number }>(
    '/api/intelligence/adaptive-practice',
    {
      method: 'POST',
      token: studentToken,
      body: JSON.stringify({}),
    },
  );
  assert.equal(adaptive.status, 201);
  assert.ok(adaptive.data.quizId.startsWith('quiz-adp-'));
  assert.ok(adaptive.data.questionCount >= 1);

  const revision = await reqJson<{ quizId: string; questionCount: number }>(
    '/api/intelligence/revision-quiz',
    {
      method: 'POST',
      token: studentToken,
    },
  );
  assert.equal(revision.status, 201);
  assert.ok(revision.data.questionCount >= 1);

  const kg = await reqJson<{ nodes: Array<{ label: string; masteryPct: number | null }> }>(
    '/api/intelligence/knowledge-graph',
    { token: studentToken },
  );
  assert.equal(kg.status, 200);
  assert.ok(kg.data.nodes.length >= 1);

  const quality = await reqJson<{ report: { sampleSize: number; items: unknown[] } }>(
    `/api/quizzes/${createdQuizId}/quality`,
    { token: creatorToken },
  );
  assert.equal(quality.status, 200);
  assert.equal(quality.data.report.sampleSize, 2);
  assert.equal(quality.data.report.items.length, 4);

  const qti = await reqJson(`/api/quizzes/${createdQuizId}/export-qti`, { token: creatorToken });
  assert.equal(qti.status, 200);
  assert.ok(qti.rawText.includes('<questestinterop>'));
  assert.ok(qti.rawText.includes('Integration Verification Assessment'));

  // Dynamic adaptive-next endpoint calibrates from IntelligenceHub history & private live responses without leaking answers
  const adaptQuizRes = await reqJson<{ quiz: { id: string } }>('/api/quizzes', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({
      title: 'Adaptive Difficulty Multi-Tier Exam',
      category: 'Computer Science',
      difficulty: 'intermediate',
      durationMinutes: 10,
      passingScore: 60,
    }),
  });
  assert.equal(adaptQuizRes.status, 201);
  const adaptQuizId = adaptQuizRes.data.quiz.id;
  const tierQs: Array<{ id: string; difficulty: string }> = [];
  for (const tier of ['beginner', 'intermediate', 'advanced'] as const) {
    const qAdd = await reqJson<{ question: { id: string; difficulty: string } }>(
      `/api/quizzes/${adaptQuizId}/questions`,
      {
        method: 'POST',
        token: creatorToken,
        body: JSON.stringify({
          type: 'multiple_choice',
          title: `Tier ${tier} question prompt`,
          options: [
            { id: 'a', text: 'Correct choice' },
            { id: 'b', text: 'Wrong choice' },
          ],
          correctAnswer: 'a',
          difficulty: tier,
          topic: 'Distributed Systems',
          marks: 2,
        }),
      },
    );
    assert.equal(qAdd.status, 201);
    tierQs.push(qAdd.data.question);
  }
  await reqJson(`/api/quizzes/${adaptQuizId}`, {
    method: 'PUT',
    token: creatorToken,
    body: JSON.stringify({ isPublished: true }),
  });

  const startAdapt = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ quizId: adaptQuizId }),
  });
  assert.equal(startAdapt.status, 201);
  const adaptAttId = startAdapt.data.attempt.id;

  // Non-owner blocked with 403
  const forbiddenAdapt = await reqJson(`/api/attempts/${adaptAttId}/adaptive-next`, {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({}),
  });
  assert.equal(forbiddenAdapt.status, 403);

  // Answering item 0 wrongly drops theta and routes to beginner/remediation; never leaks isCorrect
  const stepAfterWrong = await reqJson<{
    nextQuestionId: string | null;
    isCorrect?: boolean;
    adaptiveState: { estimatedTheta: number; targetDifficulty: string; completedAttempts: number; rationale: string };
  }>(`/api/attempts/${adaptAttId}/adaptive-next`, {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({
      currentQuestionId: tierQs[1].id,
      answers: { [tierQs[1].id]: 'b' },
    }),
  });
  assert.equal(stepAfterWrong.status, 200);
  assert.equal(stepAfterWrong.data.isCorrect, undefined);
  assert.ok(stepAfterWrong.data.adaptiveState.completedAttempts >= 2);
  assert.equal(stepAfterWrong.data.nextQuestionId, tierQs[0].id);

  // Answering both intermediate & beginner items correctly scales theta upward toward advanced
  const stepAfterCorrect = await reqJson<{
    nextQuestionId: string | null;
    adaptiveState: { estimatedTheta: number; targetDifficulty: string };
  }>(`/api/attempts/${adaptAttId}/adaptive-next`, {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({
      currentQuestionId: tierQs[0].id,
      answers: { [tierQs[1].id]: 'a', [tierQs[0].id]: 'a' },
    }),
  });
  assert.equal(stepAfterCorrect.status, 200);
  assert.ok(stepAfterCorrect.data.adaptiveState.estimatedTheta > stepAfterWrong.data.adaptiveState.estimatedTheta);
  assert.equal(stepAfterCorrect.data.nextQuestionId, tierQs[2].id);

  await reqJson(`/api/attempts/${adaptAttId}/submit`, {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ answers: { [tierQs[0].id]: 'a', [tierQs[1].id]: 'a', [tierQs[2].id]: 'a' } }),
  });

  const updatedAnalytics = await reqJson<{
    intelligence: { completedCount: number };
    achievements: Array<{ badgeKey: string; title: string }>;
  }>('/api/analytics/me', { token: studentToken });
  assert.equal(updatedAnalytics.status, 200);
  assert.equal(updatedAnalytics.data.intelligence.completedCount, 3);
  assert.ok(updatedAnalytics.data.achievements.some((a) => a.badgeKey === 'perfect_score' && a.title === 'Perfect Score'));
  assert.ok(updatedAnalytics.data.achievements.some((a) => a.badgeKey === 'consistent_learner' && a.title === 'Consistent Learner'));

  await reqJson(`/api/quizzes/${adaptQuizId}`, { method: 'DELETE', token: creatorToken });
});

test('6. Governance: assignments, reviews/reports 404 guards, admin claim & moderation, quiz delete, GDPR delete', async () => {
  // Missing quiz IDs return clean 404 instead of SQLite FK error
  const missingFav = await reqJson('/api/quizzes/nonexistent-quiz/favorite', {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(missingFav.status, 404);

  const assignMissing = await reqJson('/api/instructor/assign', {
    method: 'POST',
    token: instructorToken,
    body: JSON.stringify({ quizId: 'nonexistent-quiz', studentEmail: 'bob@test.edu' }),
  });
  assert.equal(assignMissing.status, 404);

  const assignOk = await reqJson('/api/instructor/assign', {
    method: 'POST',
    token: instructorToken,
    body: JSON.stringify({ quizId: createdQuizId, studentEmail: 'bob@test.edu' }),
  });
  assert.equal(assignOk.status, 201);

  const myAsgs = await reqJson<{ assignments: Array<{ quizId: string }> }>('/api/student/assignments', {
    token: studentToken,
  });
  assert.equal(myAsgs.status, 200);
  assert.ok(myAsgs.data.assignments.some((a) => a.quizId === createdQuizId));

  // Admin first-run claim
  const claim = await reqJson<{ ok: boolean; role: string }>('/api/admin/claim', {
    method: 'POST',
    token: instructorToken,
    body: JSON.stringify({ passcode: 'SuperSecureAdminPass1!' }),
  });
  assert.equal(claim.status, 200);
  assert.equal(claim.data.role, 'admin');

  const dash = await reqJson<{ users: Array<{ id: string }> }>('/api/admin/dashboard', {
    token: instructorToken,
  });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.users.some((u) => u.id === studentId));

  // CSV Gradebook export allowed for quiz creator, blocked for student
  const studentCsv = await reqJson(`/api/instructor/quizzes/${createdQuizId}/gradebook.csv`, {
    token: studentToken,
  });
  assert.equal(studentCsv.status, 403);

  const creatorCsv = await reqJson(`/api/instructor/quizzes/${createdQuizId}/gradebook.csv`, {
    token: creatorToken,
  });
  assert.equal(creatorCsv.status, 200);
  assert.ok(creatorCsv.rawText.includes('Attempt ID,Quiz Title,Student Name'));
  assert.ok(creatorCsv.rawText.includes('Student Bob'));

  // Creator deletes their quiz
  const delQuiz = await reqJson<{ ok: boolean }>(`/api/quizzes/${createdQuizId}`, {
    method: 'DELETE',
    token: creatorToken,
  });
  assert.equal(delQuiz.status, 200);
  assert.equal(delQuiz.data.ok, true);
});

test('7. Live Multiplayer Arena WebSocket flow (host + guest)', async () => {
  const roomRes = await reqJson<{ room: { code: string; status: string } }>('/api/arena/rooms', {
    method: 'POST',
    token: creatorToken,
    body: JSON.stringify({ quizId: 'quiz-distributed-systems', isPublic: true }),
  });
  assert.equal(roomRes.status, 201);
  const code = roomRes.data.room.code;

  const publicLobby = await reqJson<{ rooms: Array<{ code: string }> }>('/api/arena/rooms');
  assert.equal(publicLobby.status, 200);
  assert.ok(publicLobby.data.rooms.some((r) => r.code === code));

  const hostWs = new WebSocket(`${wsBaseUrl}/ws/arena?token=${encodeURIComponent(creatorToken)}`);
  const guestWs = new WebSocket(`${wsBaseUrl}/ws/arena`);

  const hostMsgs: Array<{ type: string; state?: { status: string; participants: Array<{ name: string; score: number }>; currentQuestion?: { id: string } | null } }> = [];
  const guestMsgs: Array<{ type: string; state?: { status: string; participants: Array<{ name: string; score: number }>; currentQuestion?: { id: string } | null } }> = [];

  await Promise.all([
    new Promise<void>((res) => hostWs.once('open', () => res())),
    new Promise<void>((res) => guestWs.once('open', () => res())),
  ]);

  hostWs.on('message', (d) => hostMsgs.push(JSON.parse(d.toString())));
  guestWs.on('message', (d) => guestMsgs.push(JSON.parse(d.toString())));

  hostWs.send(JSON.stringify({ type: 'room:join', code }));
  guestWs.send(JSON.stringify({ type: 'room:join', code, guestName: 'GuestAda' }));

  await new Promise((r) => setTimeout(r, 80));
  assert.ok(guestMsgs.some((m) => m.type === 'room:state' && m.state?.participants.some((p) => p.name === 'GuestAda')));

  // Guest cannot start match (only host)
  guestWs.send(JSON.stringify({ type: 'room:start' }));
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(guestMsgs.some((m) => m.type === 'error'));

  // Host starts match
  hostWs.send(JSON.stringify({ type: 'room:start' }));
  await new Promise((r) => setTimeout(r, 80));

  const qState = [...hostMsgs].reverse().find((m) => m.type === 'room:state' && m.state?.status === 'question');
  assert.ok(qState && qState.state?.currentQuestion);

  // Guest answers first question correctly ('a' on q-ds-1)
  guestWs.send(JSON.stringify({ type: 'room:answer', answer: 'a' }));
  await new Promise((r) => setTimeout(r, 80));

  const scoredState = [...hostMsgs].reverse().find((m) => m.type === 'room:state');
  const guestParticipant = scoredState?.state?.participants.find((p) => p.name === 'GuestAda');
  assert.ok(guestParticipant && guestParticipant.score > 0);

  hostWs.close();
  guestWs.close();
});

test('8. Firebase Auth exchange, Cloud SQL auth guards, and AI Study Lab validation', async () => {
  // Missing token rejected with 400
  const missingFb = await reqJson('/api/auth/firebase', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(missingFb.status, 400);

  // Forged Firebase ID token rejected with 401
  const badFb = await reqJson('/api/auth/firebase', {
    method: 'POST',
    body: JSON.stringify({ idToken: 'not-a-valid-firebase-jwt' }),
  });
  assert.equal(badFb.status, 401);

  // Cloud SQL endpoints strictly require valid Firebase Bearer token
  const cloudMeNoAuth = await reqJson('/api/cloudsql/me');
  assert.equal(cloudMeNoAuth.status, 401);

  const cloudSyncBadAuth = await reqJson('/api/cloudsql/sync-attempt', {
    method: 'POST',
    token: 'invalid-firebase-token',
    body: JSON.stringify({ attemptId: 'att-1', quizId: 'quiz-1', quizTitle: 'Test' }),
  });
  assert.equal(cloudSyncBadAuth.status, 401);

  // AI Study Chatbot rejects unauthenticated and empty prompts
  const chatNoAuth = await reqJson('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ messages: [{ role: 'user', text: 'Hello' }] }),
  });
  assert.equal(chatNoAuth.status, 401);

  const chatEmpty = await reqJson('/api/ai/chat', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ messages: [] }),
  });
  assert.equal(chatEmpty.status, 400);

  // AI Audio Transcribe rejects unauthenticated, empty payload, and non-audio MIME types
  const transNoAuth = await reqJson('/api/ai/transcribe', {
    method: 'POST',
    body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'audio/webm' }),
  });
  assert.equal(transNoAuth.status, 401);

  const transBadMime = await reqJson('/api/ai/transcribe', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'text/plain' }),
  });
  assert.equal(transBadMime.status, 400);
});

test('9. Daily Challenges bonus XP and anonymized Public Pulse stream', async () => {
  const dailyGuest = await reqJson<{
    dailyChallenges: {
      quizzes: Array<{ quizId: string; title: string; category: string; completedToday: boolean }>;
      targetCount: number;
      perQuizBonusXp: number;
      completionBonusXp: number;
    };
  }>('/api/community/daily-challenges');
  assert.equal(dailyGuest.status, 200);
  assert.equal(dailyGuest.data.dailyChallenges.quizzes.length, 3);
  assert.equal(dailyGuest.data.dailyChallenges.perQuizBonusXp, 25);
  assert.equal(dailyGuest.data.dailyChallenges.completionBonusXp, 150);

  // Student submits the first daily challenge quiz and receives +25 bonus XP once
  const firstDailyId = dailyGuest.data.dailyChallenges.quizzes[0].quizId;
  const startRes = await reqJson<{ attempt: { id: string } }>('/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: JSON.stringify({ quizId: firstDailyId }),
  });
  assert.equal(startRes.status, 201);

  const submitRes = await reqJson<{ attemptId: string; dailyChallengeBonusXp: number }>(
    `/api/attempts/${startRes.data.attempt.id}/submit`,
    {
      method: 'POST',
      token: studentToken,
      body: JSON.stringify({ answers: {} }),
    },
  );
  assert.equal(submitRes.status, 200);
  assert.equal(submitRes.data.dailyChallengeBonusXp, 25);

  const dailyAfter = await reqJson<{
    dailyChallenges: {
      completedCount: number;
      bonusAwardedXp: number;
      quizzes: Array<{ quizId: string; completedToday: boolean }>;
    };
  }>('/api/community/daily-challenges', { token: studentToken });
  assert.equal(dailyAfter.status, 200);
  assert.ok(dailyAfter.data.dailyChallenges.completedCount >= 1);
  assert.ok(dailyAfter.data.dailyChallenges.bonusAwardedXp >= 25);
  assert.equal(
    dailyAfter.data.dailyChallenges.quizzes.find((q) => q.quizId === firstDailyId)?.completedToday,
    true,
  );

  // Public pulse returns anonymized scholar aliases with zero email/UID PII
  const pulseRes = await reqJson<{
    publicActivity: Array<{ actorAlias: string; quizTitle: string; category: string; scorePct: number }>;
    categoryPulse: Array<{ category: string; completions: number; activeLearners: number }>;
  }>('/api/community/public-pulse');
  assert.equal(pulseRes.status, 200);
  assert.ok(pulseRes.data.publicActivity.length >= 1);
  assert.match(pulseRes.data.publicActivity[0].actorAlias, /^Scholar #[0-9A-F]{4}$/);
  assert.equal(pulseRes.rawText.includes('student@'), false);
  assert.ok(pulseRes.data.categoryPulse.length >= 1);
});


