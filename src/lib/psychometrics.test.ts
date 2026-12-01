import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClassicalTestTheory,
  evaluateSafeArithmetic,
  selectNextAdaptiveQuestion,
  updateBayesianKnowledgeMastery,
} from './psychometrics';
import type { QuestionRecord } from '../types/quiz';

function makeQ(id: string, difficulty: 'beginner' | 'intermediate' | 'advanced'): QuestionRecord {
  return {
    id,
    quizId: 'qz1',
    creatorId: 'u1',
    type: 'multiple_choice',
    title: `Question ${id}`,
    description: '',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctAnswer: 'a',
    explanation: '',
    difficulty,
    topic: 'Math',
    subtopic: '',
    marks: 1,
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

test('CTT computes item difficulty, discrimination, and flags small samples honestly', () => {
  const qs = [makeQ('q1', 'beginner'), makeQ('q2', 'advanced')];
  const attempts = [
    {
      percentage: 100,
      answers: { q1: 'a', q2: 'a' },
      evaluations: [{ questionId: 'q1', isCorrect: true }, { questionId: 'q2', isCorrect: true }],
    },
    {
      percentage: 50,
      answers: { q1: 'a', q2: 'b' },
      evaluations: [{ questionId: 'q1', isCorrect: true }, { questionId: 'q2', isCorrect: false }],
    },
    {
      percentage: 0,
      answers: { q1: 'b', q2: 'b' },
      evaluations: [{ questionId: 'q1', isCorrect: false }, { questionId: 'q2', isCorrect: false }],
    },
  ];

  const report = computeClassicalTestTheory('qz1', qs, attempts);
  assert.equal(report.sampleSize, 3);
  assert.equal(report.sufficientForCalibration, false);
  assert.equal(report.items[0].pValueDifficulty, 0.67);
  assert.equal(report.items[0].qualityFlag, 'insufficient_sample');
  assert.equal(report.items[1].discriminationIndex, 1);
});

test('BKT posterior mastery increases on correct and adjusts on incorrect', () => {
  const afterCorrect = updateBayesianKnowledgeMastery(0.3, true);
  assert.ok(afterCorrect > 0.3);
  const afterIncorrect = updateBayesianKnowledgeMastery(0.8, false);
  assert.ok(afterIncorrect < 0.8);
});

test('evaluateSafeArithmetic handles expressions safely and rejects unsafe strings', () => {
  assert.equal(evaluateSafeArithmetic('(3 + 5) * 2 - 4 / 2'), 14);
  assert.equal(evaluateSafeArithmetic('process.exit(1)'), null);
  assert.equal(evaluateSafeArithmetic('10 / 0'), null);
});

test('selectNextAdaptiveQuestion matches proficiency tier and excludes answered items', () => {
  const pool = [makeQ('q1', 'beginner'), makeQ('q2', 'intermediate'), makeQ('q3', 'advanced')];
  const picked = selectNextAdaptiveQuestion(pool, new Set(['q1']), 1.2);
  assert.equal(picked?.id, 'q3');
});
