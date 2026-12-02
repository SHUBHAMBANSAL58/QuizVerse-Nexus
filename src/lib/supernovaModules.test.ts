import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { computeTwoParameterIrtSummary } from './psychometrics';
import { composeAssessmentFromPool, parseScenarioBrief } from './assessmentComposer';
import {
  CODING_CHALLENGES,
  buildSandboxedWorkerSource,
  buildSimulationQuizQuestions,
  simulateAlgorithmTrace,
  simulateChemistryReaction,
} from './scienceSimulations';
import {
  buildAttemptXapiStatement,
  buildQuizXapiStatements,
  validatePublicWebhookUrl,
} from './interopStandards';
import { evaluateTeachBackLocally, getTutoringPersonality } from './tutoringPersonas';
import type { AttemptSummary, QuestionRecord, QuizRecord } from '../types/quiz';

function makeQuestion(partial: Partial<QuestionRecord> & { id: string }): QuestionRecord {
  return {
    id: partial.id,
    quizId: 'qz-1',
    creatorId: 'user-1',
    type: 'multiple_choice',
    title: partial.title || `Question ${partial.id}`,
    description: '',
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
    ],
    matchingPairs: [],
    correctAnswer: 'a',
    explanation: 'Explanation',
    difficulty: partial.difficulty || 'intermediate',
    topic: partial.topic || 'Systems',
    subtopic: '',
    marks: partial.marks ?? 2,
    negativeMarks: 0,
    partialCredit: false,
    timeLimitSec: partial.timeLimitSec ?? null,
    mediaUrl: '',
    mediaType: '',
    tags: [],
    learningObjective: 'Objective',
    cognitiveLevel: partial.cognitiveLevel || 'apply',
    sourceOrigin: 'manual',
    inQuestionBank: true,
    isAiDraft: false,
    aiSourceRef: '',
    version: 1,
    position: 0,
  };
}

test('computeTwoParameterIrtSummary strictly withholds item parameters when N < 15 and computes 2PL parameters when N >= 15', () => {
  const qs = [
    makeQuestion({ id: 'q1', title: 'Easy item' }),
    makeQuestion({ id: 'q2', title: 'Hard discriminating item' }),
  ];

  // N = 14 -> gated
  const underSample = Array.from({ length: 14 }, (_, idx) => ({
    percentage: idx < 7 ? 40 : 90,
    evaluations: [
      { questionId: 'q1', isCorrect: true },
      { questionId: 'q2', isCorrect: idx >= 7 },
    ],
  }));

  const gated = computeTwoParameterIrtSummary('qz-1', qs, underSample);
  assert.equal(gated.sufficientForIrt, false);
  assert.equal(gated.sampleSize, 14);
  assert.equal(gated.meanDiscriminationA, null);
  assert.equal(gated.meanDifficultyB, null);
  assert.equal(gated.items.length, 0);
  assert.match(gated.statisticalNotice, /N = 14 < 15/);

  // N = 16 -> active 2PL calibration
  const validSample = Array.from({ length: 16 }, (_, idx) => ({
    percentage: idx < 8 ? 35 : 92,
    evaluations: [
      { questionId: 'q1', isCorrect: idx >= 2 }, // mostly easy (p = 14/16)
      { questionId: 'q2', isCorrect: idx >= 10 }, // harder & discriminating (p = 6/16)
    ],
  }));

  const calibrated = computeTwoParameterIrtSummary('qz-1', qs, validSample);
  assert.equal(calibrated.sufficientForIrt, true);
  assert.equal(calibrated.sampleSize, 16);
  assert.equal(calibrated.items.length, 2);
  assert.ok(calibrated.meanDiscriminationA !== null && calibrated.meanDiscriminationA >= 0.25);
  const easy = calibrated.items.find((i) => i.questionId === 'q1')!;
  const hard = calibrated.items.find((i) => i.questionId === 'q2')!;
  assert.ok(hard.difficultyB > easy.difficultyB);
  assert.ok(hard.discriminationA >= 0.25 && hard.discriminationA <= 2.8);
});

test('composeAssessmentFromPool satisfies topic quotas, enforces duration caps, and reports exact deficits', () => {
  const pool: QuestionRecord[] = [
    makeQuestion({ id: '1', topic: 'Raft', difficulty: 'beginner', cognitiveLevel: 'understand', timeLimitSec: 120 }),
    makeQuestion({ id: '2', topic: 'Raft', difficulty: 'intermediate', cognitiveLevel: 'apply', timeLimitSec: 120 }),
    makeQuestion({ id: '3', topic: 'SQL', difficulty: 'advanced', cognitiveLevel: 'analyze', timeLimitSec: 180 }),
    makeQuestion({ id: '4', topic: 'Crypto', difficulty: 'intermediate', cognitiveLevel: 'apply', timeLimitSec: 180 }),
  ];

  const composed = composeAssessmentFromPool(pool, {
    totalQuestions: 5,
    durationBudgetMinutes: 7,
    topicQuotas: [
      { topic: 'Raft', count: 2 },
      { topic: 'Quantum', count: 1 },
    ],
    difficultyMix: { beginner: 1, intermediate: 1, advanced: 1 },
    cognitiveMix: { analyze: 1 },
  });

  assert.equal(composed.coverageReport.byTopic.Raft, 2);
  assert.ok(composed.allocatedCount <= 4);
  assert.ok(composed.deficits.some((d) => d.includes('Topic "Quantum"')));
  assert.ok(composed.deficits.some((d) => d.includes('Total item count')));
});

test('parseScenarioBrief parses JSON, labeled text, and plain backward-compatible strings', () => {
  const jsonBrief = parseScenarioBrief(
    JSON.stringify({
      context: 'Primary region DB failed over.',
      constraints: ['RPO < 30s', 'Zero data loss'],
      objective: 'Select safest quorum reconfiguration.',
    }),
  );
  assert.equal(jsonBrief.context, 'Primary region DB failed over.');
  assert.deepEqual(jsonBrief.constraints, ['RPO < 30s', 'Zero data loss']);
  assert.equal(jsonBrief.objective, 'Select safest quorum reconfiguration.');

  const textBrief = parseScenarioBrief(
    'Scenario: API latency spiked 8x.\nConstraints: Budget $200 | Max 2 nodes\nObjective: Stabilize p99.',
  );
  assert.equal(textBrief.context, 'API latency spiked 8x.');
  assert.deepEqual(textBrief.constraints, ['Budget $200', 'Max 2 nodes']);
  assert.equal(textBrief.objective, 'Stabilize p99.');

  const plainBrief = parseScenarioBrief('Plain legacy scenario text.');
  assert.equal(plainBrief.context, 'Plain legacy scenario text.');
  assert.deepEqual(plainBrief.constraints, []);
});

test('simulateChemistryReaction and simulateAlgorithmTrace produce accurate stoichiometry, traces, and quiz questions', () => {
  // Exact Haber stoichiometry: 1 mol N2 (28.014 g) + 3 mol H2 (6.048 g) -> 2 mol NH3 (34.062 g)
  const excessRun = simulateChemistryReaction({
    reactionId: 'haber_ammonia',
    massAGrams: 28.014,
    massBGrams: 10.0,
  });
  assert.equal(excessRun.limitingReagent, 'N₂');
  assert.equal(excessRun.excessReagent, 'H₂');
  assert.ok(Math.abs(excessRun.theoreticalYieldGrams - 34.06) < 0.15);
  assert.ok(excessRun.excessRemainingGrams > 3.5 && excessRun.excessRemainingGrams < 4.5);

  const chemQuiz = buildSimulationQuizQuestions({
    simType: 'chemistry',
    chemistry: excessRun,
    chemistryParams: { reactionId: 'haber_ammonia', massAGrams: 28.014, massBGrams: 10.0 },
  });
  assert.equal(chemQuiz.length, 4);

  const quick = simulateAlgorithmTrace({ algorithmId: 'quick_sort', inputArray: [40, 10, 30, 20] });
  assert.equal(quick.kind, 'sorting');
  assert.deepEqual(quick.frames[quick.frames.length - 1].arrayState, [10, 20, 30, 40]);

  const bfs = simulateAlgorithmTrace({ algorithmId: 'bfs', startNode: 'A' });
  assert.equal(bfs.kind, 'graph');
  assert.deepEqual(bfs.frames[bfs.frames.length - 1].visitedNodes, ['A', 'B', 'C', 'D', 'E', 'F']);

  const algoQuiz = buildSimulationQuizQuestions({
    simType: 'algorithm',
    algorithm: bfs,
    algorithmParams: { algorithmId: 'bfs', inputArray: [40, 10, 30, 20] },
  });
  assert.equal(algoQuiz.length, 4);
});

test('validatePublicWebhookUrl blocks SSRF internal/metadata targets and buildQuizXapiStatements emits ADL xAPI 1.0.3 JSON', () => {
  assert.equal(validatePublicWebhookUrl('https://hooks.example.org/events').valid, true);
  assert.equal(validatePublicWebhookUrl('https://localhost/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('http://127.0.0.1:8080/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validatePublicWebhookUrl('https://10.0.0.5/internal').valid, false);
  assert.equal(validatePublicWebhookUrl('https://192.168.1.10/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('http://[::1]:3000/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('https://user:pass@hooks.example.org/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('https://2130706433/hook').valid, false);

  const quiz: QuizRecord = {
    id: 'qz-xapi',
    creatorId: 'u-1',
    orgId: null,
    title: 'Distributed Systems',
    description: 'Consensus exam',
    category: 'CS',
    difficulty: 'intermediate',
    instructions: '',
    durationMinutes: 15,
    passingScore: 70,
    maxAttempts: 0,
    isPublished: true,
    visibility: 'public',
    randomizeQuestions: false,
    randomizeOptions: false,
    extendedTime: false,
    negativeMarking: false,
    partialCredit: false,
    resultVisibility: 'immediate_with_answers',
    availableFrom: null,
    availableUntil: null,
    tags: [],
    resources: [],
    moderationStatus: 'approved',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const statements = buildQuizXapiStatements({
    quiz,
    questions: [makeQuestion({ id: 'q-x1' })],
    actorName: 'Ada',
    actorEmail: 'ada@example.org',
  });
  assert.equal(statements.length, 2);
  assert.equal(statements[0].version, '1.0.3');

  const attempt: AttemptSummary = {
    id: 'att-1',
    quizId: 'qz-xapi',
    quizTitle: 'Distributed Systems',
    category: 'CS',
    status: 'submitted',
    earnedMarks: 8,
    totalMarks: 10,
    percentage: 80,
    passed: true,
    correctCount: 8,
    incorrectCount: 2,
    unansweredCount: 0,
    timeTakenSec: 125,
    startedAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2026-01-01T00:15:00.000Z',
    submittedAt: '2026-01-01T00:02:05.000Z',
  };
  const attStmt = buildAttemptXapiStatement({
    attempt,
    learnerName: 'Grace',
    learnerEmail: 'grace@example.org',
  });
  assert.equal(attStmt.result?.score?.scaled, 0.8);
  assert.equal(attStmt.result?.duration, 'PT2M5S');
});

test('tutoringPersonas resolves personas and evaluateTeachBackLocally checks causal reasoning & concept coverage', () => {
  const socratic = getTutoringPersonality('socratic_mentor');
  assert.equal(socratic.label, 'Socratic Mentor');
  assert.equal(getTutoringPersonality('unknown_id').id, 'professor');

  const evalResult = evaluateTeachBackLocally({
    topic: 'Raft Leader Election',
    expectedConcepts: ['quorum', 'term', 'split vote'],
    explanation:
      'In Raft, a candidate increments its term and requests votes because it needs a majority quorum to avoid split-brain. For example, if a split vote happens, randomized election timeouts resolve the tie.',
  });
  assert.equal(evalResult.evaluationSource, 'local_rubric');
  assert.ok(evalResult.conceptualAccuracyScore >= 75);
  assert.ok(evalResult.strengths.length >= 2);
});

test('buildSandboxedWorkerSource permanently neutralizes fetch/WebSocket/storage/postMessage on worker global while running valid code', () => {
  const posted: unknown[] = [];
  const fakeWorkerGlobal: Record<string, unknown> = {
    fetch: () => 'SHOULD_BE_BLOCKED',
    XMLHttpRequest: function FakeXHR() {},
    WebSocket: function FakeWS() {},
    importScripts: () => {},
    indexedDB: { open: () => {} },
    navigator: { userAgent: 'mock' },
    location: { href: 'https://quizverse.local' },
    postMessage: (msg: unknown) => posted.push(msg),
    performance,
  };
  fakeWorkerGlobal.self = fakeWorkerGlobal;

  const probeSource = buildSandboxedWorkerSource({
    userCode: `
      function twoSum(nums, target) {
        const escapedFetch = Function('return self')().fetch;
        const escapedPost = Function('return self')().postMessage;
        if (typeof escapedFetch !== 'undefined' || typeof escapedPost !== 'undefined') {
          throw new Error('Global escape detected');
        }
        const seen = new Map();
        for (let i = 0; i < nums.length; i++) {
          const need = target - nums[i];
          if (seen.has(need)) return [seen.get(need), i];
          seen.set(nums[i], i);
        }
        return [];
      }
    `,
    functionName: 'twoSum',
    testCases: CODING_CHALLENGES[0].testCases,
  });

  vm.runInNewContext(probeSource, fakeWorkerGlobal);
  assert.equal(typeof fakeWorkerGlobal.onmessage, 'function');
  assert.equal(fakeWorkerGlobal.fetch, undefined);
  assert.equal(fakeWorkerGlobal.WebSocket, undefined);
  assert.equal(fakeWorkerGlobal.indexedDB, undefined);
  assert.equal(fakeWorkerGlobal.postMessage, undefined);

  (fakeWorkerGlobal.onmessage as (ev: { data: unknown }) => void)({ data: {} });
  assert.equal(posted.length, 1);
  const outcome = posted[0] as { ok: boolean; results: Array<{ passed: boolean }> };
  assert.equal(outcome.ok, true);
  assert.ok(outcome.results.every((r) => r.passed));
});

