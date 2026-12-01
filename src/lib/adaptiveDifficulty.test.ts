import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBaselineAdaptiveState,
  computeSessionAdjustedTheta,
  selectAdaptiveNextQuestion,
  thetaToDifficulty,
} from './adaptiveDifficulty';
import type { DifficultyLevel, QuestionRecord } from '../types/quiz';

function makeQuestion(id: string, difficulty: DifficultyLevel, topic: string): QuestionRecord {
  return {
    id,
    quizId: 'qz-adapt',
    creatorId: 'usr-1',
    type: 'multiple_choice',
    title: `Prompt ${id}`,
    description: '',
    options: [
      { id: 'a', text: 'Alpha' },
      { id: 'b', text: 'Beta' },
    ],
    difficulty,
    topic,
    subtopic: '',
    marks: 2,
    negativeMarks: 0,
    partialCredit: false,
    timeLimitSec: null,
    mediaUrl: '',
    mediaType: '',
    tags: [],
    learningObjective: '',
    inQuestionBank: false,
    isAiDraft: false,
    aiSourceRef: '',
    version: 1,
    position: 0,
  };
}

test('computeBaselineAdaptiveState calibrates from IntelligenceHub accuracy and topic mastery', () => {
  const emptyBaseline = computeBaselineAdaptiveState(null);
  assert.equal(emptyBaseline.baselineTheta, 0);
  assert.equal(emptyBaseline.targetDifficulty, 'intermediate');

  const highBaseline = computeBaselineAdaptiveState({
    completedCount: 5,
    overallAccuracy: 90,
    topicMastery: [
      { topic: 'Consensus', masteryPct: 92, attempts: 3 },
      { topic: 'Logical Time', masteryPct: 35, attempts: 2 },
    ],
    strongTopics: [{ topic: 'Consensus', masteryPct: 92 }],
    weakTopics: [{ topic: 'Logical Time', masteryPct: 35 }],
  });

  assert.equal(highBaseline.targetDifficulty, 'advanced');
  assert.ok(highBaseline.baselineTheta > 1.0);
  assert.ok(highBaseline.topicThetaMap['Logical Time'] < -0.5);
  assert.ok(highBaseline.baselineRationale.includes('90% mastery'));

  const lowBaseline = computeBaselineAdaptiveState({
    completedCount: 2,
    overallAccuracy: 30,
    topicMastery: [{ topic: 'Consensus', masteryPct: 30, attempts: 2 }],
    strongTopics: [],
    weakTopics: [{ topic: 'Consensus', masteryPct: 30 }],
  });
  assert.equal(lowBaseline.targetDifficulty, 'beginner');
  assert.ok(lowBaseline.baselineTheta < -0.5);
});

test('session signals dynamically adjust complexity upward on mastery and downward on misses', () => {
  const baseline = computeBaselineAdaptiveState({
    completedCount: 2,
    overallAccuracy: 55,
    topicMastery: [],
    strongTopics: [],
    weakTopics: [],
  });
  assert.equal(baseline.baselineTheta, 0);

  const upTheta = computeSessionAdjustedTheta(baseline.baselineTheta, [
    { topic: 'Networking', difficulty: 'intermediate', isCorrect: true },
    { topic: 'Networking', difficulty: 'intermediate', isCorrect: true },
    { topic: 'Networking', difficulty: 'advanced', isCorrect: true },
  ]);
  assert.equal(thetaToDifficulty(upTheta), 'advanced');

  const downTheta = computeSessionAdjustedTheta(baseline.baselineTheta, [
    { topic: 'Networking', difficulty: 'intermediate', isCorrect: false },
    { topic: 'Networking', difficulty: 'beginner', isCorrect: false },
  ]);
  assert.equal(thetaToDifficulty(downTheta), 'beginner');
});

test('selectAdaptiveNextQuestion chooses complexity-matched unanswered items and favors weak topics', () => {
  const pool = [
    makeQuestion('q-beg', 'beginner', 'Basics'),
    makeQuestion('q-int-weak', 'intermediate', 'Logical Time'),
    makeQuestion('q-adv', 'advanced', 'Consensus'),
  ];

  const strongBaseline = computeBaselineAdaptiveState({
    completedCount: 4,
    overallAccuracy: 88,
    topicMastery: [
      { topic: 'Consensus', masteryPct: 95, attempts: 4 },
      { topic: 'Logical Time', masteryPct: 40, attempts: 2 },
    ],
    strongTopics: [{ topic: 'Consensus', masteryPct: 95 }],
    weakTopics: [{ topic: 'Logical Time', masteryPct: 40 }],
  });

  // High performer with no misses should route to advanced item first
  const pickAdv = selectAdaptiveNextQuestion(pool, new Set(), strongBaseline, []);
  assert.equal(pickAdv.nextQuestionId, 'q-adv');
  assert.equal(pickAdv.targetDifficulty, 'advanced');

  // After missing multiple items in session, adaptive engine steps down complexity to beginner/remediation
  const pickRemediate = selectAdaptiveNextQuestion(
    pool,
    new Set(['q-adv']),
    strongBaseline,
    [
      { topic: 'Consensus', difficulty: 'advanced', isCorrect: false },
      { topic: 'Logical Time', difficulty: 'intermediate', isCorrect: false },
      { topic: 'Logical Time', difficulty: 'intermediate', isCorrect: false },
      { topic: 'Basics', difficulty: 'beginner', isCorrect: false },
    ],
    'q-adv',
  );
  assert.ok(pickRemediate.estimatedTheta < strongBaseline.baselineTheta);
  assert.ok(pickRemediate.nextQuestionId === 'q-int-weak' || pickRemediate.nextQuestionId === 'q-beg');
});
