import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStudyDocument } from './documentParser';
import {
  buildQuestionGenome,
  computeStemSimilarity,
  findSimilarQuestions,
  normalizeBloomLevel,
  summarizeAssessmentGenomeReport,
} from './questionGenome';
import { analyzeMemoryRetentionProfile, computeRetentionDecay } from './memoryRetention';
import {
  buildSandboxedWorkerSource,
  buildSimulationQuizQuestions,
  CODING_CHALLENGES,
  evaluateCalculusLab,
  simulatePendulumMotion,
  simulateProjectileMotion,
  tokenizeJsCode,
} from './scienceSimulations';
import { BLOOM_COGNITIVE_LEVELS, vetQuestionForBiasAndClarity } from './biasVetting';
import { MODEL_CATALOG, estimateTokenCostUsd, selectModelRoute } from './modelRouterPolicy';

test('parseStudyDocument extracts Markdown sections with traceable sourceRef', () => {
  const md = `# Consensus Protocols\nRaft separates leader election and log replication.\n\n## Quorum Math\nA cluster of 2f+1 tolerates f crash failures.`;
  const parsed = parseStudyDocument(md, 'distributed-notes.md');
  assert.equal(parsed.format, 'markdown');
  assert.equal(parsed.sections.length, 2);
  assert.equal(parsed.sections[0].sourceRef, '[Section 1: Consensus Protocols]');
  assert.equal(parsed.sections[1].sourceRef, '[Section 2: Quorum Math]');
  assert.ok(parsed.wordCount > 10);
});

test('parseStudyDocument chunks CSV files and flags scanned PDFs cleanly', () => {
  const csv = 'term,definition\nCAP,Consistency Availability Partition\nACID,Atomicity Consistency Isolation Durability';
  const csvRes = parseStudyDocument(csv, 'terms.csv');
  assert.equal(csvRes.format, 'csv');
  assert.equal(csvRes.sections.length, 1);
  assert.ok(csvRes.sections[0].content.includes('CAP,Consistency'));

  const fakeScannedPdf = '%PDF-1.4\n1 0 obj << /Type /Page >> endobj';
  const pdfRes = parseStudyDocument(fakeScannedPdf, 'scan.pdf');
  assert.equal(pdfRes.format, 'pdf_text');
  assert.ok(pdfRes.warnings.length >= 1);
});

test('questionGenome detects duplicate stems cleanly', () => {
  const corpus = [
    { id: 'q1', title: 'What minimum quorum size is required in a 7-node Raft cluster?', topic: 'Consensus' },
    { id: 'q2', title: 'Evaluate the definite integral of x squared from 0 to 2.', topic: 'Calculus' },
  ];
  const sim = computeStemSimilarity(
    'What is the minimum quorum size required for a 7-node Raft cluster?',
    corpus[0].title,
  );
  assert.ok(sim > 0.65);
  const matches = findSimilarQuestions(
    'What is the minimum quorum size required for a 7-node Raft cluster?',
    corpus,
    0.3,
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].questionId, 'q1');
  assert.equal(matches[0].isLikelyDuplicate, true);
});

test('simulateProjectileMotion reproduces 45 degree max range without drag and drag reduces range', () => {
  const r30 = simulateProjectileMotion({ velocityMps: 30, angleDeg: 30, gravityMps2: 9.81, dragCoeff: 0 });
  const r45 = simulateProjectileMotion({ velocityMps: 30, angleDeg: 45, gravityMps2: 9.81, dragCoeff: 0 });
  const r45Drag = simulateProjectileMotion({ velocityMps: 30, angleDeg: 45, gravityMps2: 9.81, dragCoeff: 0.04 });

  assert.ok(r45.rangeM > r30.rangeM);
  assert.ok(r45.rangeM > r45Drag.rangeM);
  assert.ok(r45.maxHeightM > 20);
});

test('evaluateCalculusLab approximates definite integral close to exact analytical value', () => {
  const quad = evaluateCalculusLab({ presetId: 'quadratic', xMin: 0, xMax: 3, steps: 40 });
  assert.equal(quad.exactIntegral, 9);
  assert.ok(quad.absError < 0.05);
});

test('buildSandboxedWorkerSource shadows network APIs cleanly', () => {
  const src = buildSandboxedWorkerSource({
    userCode: CODING_CHALLENGES[0].starterCode,
    functionName: CODING_CHALLENGES[0].functionName,
    testCases: CODING_CHALLENGES[0].testCases,
  });
  assert.ok(src.includes('const fetch = undefined;'));
  assert.ok(src.includes('const WebSocket = undefined;'));
  assert.ok(src.includes('twoSum'));
});

test('BLOOM_COGNITIVE_LEVELS defines all six taxonomy tiers and vetQuestionForBiasAndClarity enforces bias gate', () => {
  assert.deepEqual(
    BLOOM_COGNITIVE_LEVELS.map((lvl) => lvl.id),
    ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'],
  );

  const clean = vetQuestionForBiasAndClarity({
    title: 'Which Raft invariant ensures two leaders cannot be elected in the same term?',
    options: [
      { id: 'a', text: 'Election safety via majority quorum intersection' },
      { id: 'b', text: 'Unbounded client heartbeat intervals' },
      { id: 'c', text: 'Static single-node failover' },
      { id: 'd', text: 'Asynchronous broadcast without term numbers' },
    ],
    explanation: 'Any two majorities share at least one voter, preventing split-brain elections.',
    learningObjective: 'Analyze distributed consensus safety invariants.',
  });
  assert.equal(clean.passed, true);
  assert.equal(clean.status, 'vetted_clean');
  assert.equal(clean.biasScore, 100);
  assert.equal(clean.clarityScore, 100);

  const biased = vetQuestionForBiasAndClarity({
    title: 'Why are women naturally worse at systems programming than men?',
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
    ],
  });
  assert.equal(biased.passed, false);
  assert.equal(biased.status, 'rejected_bias');
  assert.ok(biased.flags.length >= 1);
  assert.ok(biased.biasScore < 70);

  const advisory = vetQuestionForBiasAndClarity({
    title: 'Which distributed cache strategy is not without fault tolerance and a home run for latency?',
    options: [
      { id: 'a', text: 'Write-through replication' },
      { id: 'b', text: 'Write-through replication' },
    ],
  });
  assert.equal(advisory.passed, true);
  assert.equal(advisory.status, 'advisory_warning');
  assert.ok(advisory.warnings.length >= 2);
});

test('selectModelRoute dynamically switches models by task, agent, cost profile, and circuit breaker state', () => {
  assert.ok(MODEL_CATALOG['gemini-3.1-flash-lite'].inputCostPer1MUsd < MODEL_CATALOG['gemini-4-hydrogen'].inputCostPer1MUsd);

  // Balanced lightweight agent -> Flash Lite
  const calibRoute = selectModelRoute({
    taskType: 'audit_verification',
    agentId: 'difficulty_calibrator_agent',
    costPreference: 'balanced',
  });
  assert.equal(calibRoute.selectedModel, 'gemini-3.1-flash-lite');
  assert.equal(calibRoute.fallbackModel, 'gemini-4-hydrogen');

  // Balanced authoring agent -> Gemini 4 Hydrogen
  const archBalanced = selectModelRoute({
    taskType: 'question_generation',
    agentId: 'question_architect_agent',
    costPreference: 'balanced',
  });
  assert.equal(archBalanced.selectedModel, 'gemini-4-hydrogen');

  // Economy cost profile -> switches Question Architect to Flash Lite
  const archEconomy = selectModelRoute({
    taskType: 'question_generation',
    agentId: 'question_architect_agent',
    costPreference: 'economy',
  });
  assert.equal(archEconomy.selectedModel, 'gemini-3.1-flash-lite');

  // Open circuit breaker on primary -> fails over to fallback model
  const failover = selectModelRoute({
    taskType: 'question_generation',
    agentId: 'question_architect_agent',
    costPreference: 'balanced',
    openCircuitModels: new Set(['gemini-4-hydrogen']),
  });
  assert.equal(failover.selectedModel, 'gemini-3.1-flash-lite');
  assert.equal(failover.switchedFromPrimary, true);

  // Cost estimation
  const flashCost = estimateTokenCostUsd('gemini-3.1-flash-lite', 10_000, 2_000);
  const hydrogenCost = estimateTokenCostUsd('gemini-4-hydrogen', 10_000, 2_000);
  assert.ok(flashCost > 0 && flashCost < hydrogenCost);
});

test('Question Genome normalizes Bloom levels and summarizes assessment coverage report', () => {
  assert.equal(normalizeBloomLevel('Synthesis & Design'), 'create');
  assert.equal(normalizeBloomLevel('Critique'), 'evaluate');

  const genome = buildQuestionGenome({
    difficulty: 'advanced',
    cognitiveLevel: 'analyze',
    learningObjective: 'Compare quorum invariants under network partitions.',
    sourceOrigin: 'question_architect',
    topic: 'Consensus',
    tags: ['raft', 'quorum'],
  });
  assert.equal(genome.cognitiveLevel, 'analyze');
  assert.equal(genome.sourceOrigin, 'question_architect');

  const report = summarizeAssessmentGenomeReport([
    { difficulty: 'beginner', cognitiveLevel: 'remember', learningObjective: 'Define Raft term.', sourceOrigin: 'manual', questionGenome: buildQuestionGenome({ difficulty: 'beginner', cognitiveLevel: 'remember', learningObjective: 'Define Raft term.', sourceOrigin: 'manual' }) },
    { difficulty: 'advanced', questionGenome: genome },
  ]);
  assert.equal(report.totalQuestions, 2);
  assert.equal(report.bloomDistribution.remember, 1);
  assert.equal(report.bloomDistribution.analyze, 1);
  assert.equal(report.objectiveAlignmentPct, 100);
  assert.equal(report.sourceOrigins.question_architect, 1);
});

test('Nexus Memory retention engine models Ebbinghaus decay, repeat mistake urgency, and review reset', () => {
  const fresh = computeRetentionDecay({ accuracyPct: 90, daysSinceLastPractice: 0, repeatMistakeCount: 1 });
  const stale = computeRetentionDecay({ accuracyPct: 55, daysSinceLastPractice: 8, repeatMistakeCount: 3 });
  assert.ok(fresh.retentionPct > stale.retentionPct);
  assert.equal(stale.urgency, 'due_now');

  const profile = analyzeMemoryRetentionProfile({
    referenceDateIso: '2026-11-28T12:00:00.000Z',
    masteryHistory: [
      { percentage: 60, recordedAt: '2026-11-22T12:00:00.000Z' },
    ],
    misconceptions: [
      {
        id: 'm1',
        topic: 'Dynamic Programming',
        content: 'Confused memoization base case.',
        occurrenceCount: 3,
        updatedAt: '2026-11-20T12:00:00.000Z',
        lastReviewedAt: null,
      },
      {
        id: 'm2',
        topic: 'Binary Search',
        content: 'Off-by-one right bound.',
        occurrenceCount: 1,
        updatedAt: '2026-11-27T10:00:00.000Z',
        lastReviewedAt: '2026-11-28T10:00:00.000Z',
      },
    ],
  });

  assert.equal(profile.recommendations[0].memoryId, 'm1');
  assert.equal(profile.recommendations[0].urgency, 'due_now');
  assert.ok(profile.dueForReviewCount >= 1);
});

test('simulatePendulumMotion, buildSimulationQuizQuestions, tokenizeJsCode, and hardened worker globals work reliably', () => {
  const conservative = simulatePendulumMotion({ lengthM: 1.0, gravityMps2: 9.81, initialAngleDeg: 25, damping: 0, durationSec: 4 });
  const damped = simulatePendulumMotion({ lengthM: 1.0, gravityMps2: 9.81, initialAngleDeg: 25, damping: 0.45, durationSec: 4 });
  assert.ok(Math.abs(conservative.periodSec - 2.01) < 0.05);
  assert.ok(damped.energyLossPct > conservative.energyLossPct);

  const pendQuiz = buildSimulationQuizQuestions({
    simType: 'pendulum',
    pendulum: damped,
    pendulumParams: { lengthM: 1.0, gravityMps2: 9.81, initialAngleDeg: 25, damping: 0.45 },
  });
  assert.equal(pendQuiz.length, 4);
  assert.ok(pendQuiz.every((q) => q.sourceOrigin === 'simulation_lab'));

  const tokens = tokenizeJsCode('function maxSub(nums) {\n  // kadane\n  return "ok";\n}');
  assert.ok(tokens.some((t) => t.kind === 'keyword' && t.value === 'function'));
  assert.ok(tokens.some((t) => t.kind === 'comment'));
  assert.ok(tokens.some((t) => t.kind === 'string' && t.value === '"ok"'));

  assert.equal(CODING_CHALLENGES.length, 5);
  const src = buildSandboxedWorkerSource({
    userCode: CODING_CHALLENGES[3].starterCode,
    functionName: CODING_CHALLENGES[3].functionName,
    testCases: CODING_CHALLENGES[3].testCases,
  });
  assert.ok(src.includes('const Worker = undefined;'));
  assert.ok(src.includes('const indexedDB = undefined;'));
  assert.ok(src.includes('const navigator = undefined;'));
});



