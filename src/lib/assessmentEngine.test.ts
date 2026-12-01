import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLevelAndXp,
  computeLearningIntelligence,
  evaluateQuestionResponse,
  scoreAttempt,
  validateAiDraftQuestion,
} from './assessmentEngine';
import type { QuestionRecord } from '../types/quiz';

function makeQuestion(overrides: Partial<QuestionRecord>): QuestionRecord {
  return {
    id: 'q1',
    quizId: 'quiz1',
    creatorId: 'u1',
    type: 'multiple_choice',
    title: 'Sample question prompt for unit testing',
    description: '',
    options: [
      { id: 'a', text: 'Alpha' },
      { id: 'b', text: 'Beta' },
    ],
    correctAnswer: 'a',
    explanation: 'Alpha is correct.',
    difficulty: 'intermediate',
    topic: 'Physics',
    subtopic: 'Mechanics',
    marks: 2,
    negativeMarks: 0.5,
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
    ...overrides,
  };
}

test('multiple_choice evaluates standard and negative marking accurately', () => {
  const q = makeQuestion({ marks: 4, negativeMarks: 1 });
  const right = evaluateQuestionResponse(q, 'a', true, false);
  assert.equal(right.isCorrect, true);
  assert.equal(right.earnedMarks, 4);

  const wrong = evaluateQuestionResponse(q, 'b', true, false);
  assert.equal(wrong.isCorrect, false);
  assert.equal(wrong.earnedMarks, -1);

  const blank = evaluateQuestionResponse(q, '', true, false);
  assert.equal(blank.isAnswered, false);
  assert.equal(blank.earnedMarks, 0);
});

test('multiple_select supports partial credit scoring', () => {
  const q = makeQuestion({
    id: 'q-ms',
    type: 'multiple_select',
    correctAnswer: ['a', 'c'],
    marks: 4,
    partialCredit: true,
  });

  const partial = evaluateQuestionResponse(q, ['a'], false, true);
  assert.equal(partial.isCorrect, false);
  assert.equal(partial.isPartial, true);
  assert.equal(partial.earnedMarks, 2);

  const exact = evaluateQuestionResponse(q, ['a', 'c'], false, true);
  assert.equal(exact.isCorrect, true);
  assert.equal(exact.earnedMarks, 4);
});

test('numeric question respects tolerance range', () => {
  const q = makeQuestion({
    id: 'q-num',
    type: 'numeric',
    correctAnswer: { value: 9.81, tolerance: 0.05 },
    marks: 3,
  });

  assert.equal(evaluateQuestionResponse(q, '9.83', false, false).isCorrect, true);
  assert.equal(evaluateQuestionResponse(q, '10.2', false, false).isCorrect, false);
});

test('ordering and matching support partial credit and exact evaluation', () => {
  const qOrder = makeQuestion({
    id: 'q-ord',
    type: 'ordering',
    correctAnswer: ['Step 1', 'Step 2', 'Step 3', 'Step 4'],
    marks: 4,
    partialCredit: true,
  });
  const ordRes = evaluateQuestionResponse(qOrder, ['Step 1', 'Step 2', 'Step 4', 'Step 3'], false, true);
  assert.equal(ordRes.isPartial, true);
  assert.equal(ordRes.earnedMarks, 2);

  const qMatch = makeQuestion({
    id: 'q-mat',
    type: 'matching',
    correctAnswer: { Ohm: 'Resistance', Volt: 'Potential' },
    marks: 2,
    partialCredit: false,
  });
  const matExact = evaluateQuestionResponse(qMatch, { Ohm: 'Resistance', Volt: 'Potential' }, false, false);
  assert.equal(matExact.isCorrect, true);
  assert.equal(matExact.earnedMarks, 2);
});

test('scoreAttempt aggregates marks, pass threshold, and topic breakdown', () => {
  const questions = [
    makeQuestion({ id: 'q1', topic: 'Optics', marks: 2, correctAnswer: 'a' }),
    makeQuestion({ id: 'q2', topic: 'Mechanics', marks: 2, correctAnswer: 'b' }),
  ];
  const analysis = scoreAttempt(
    questions,
    { q1: 'a', q2: 'a' },
    { passingScore: 60, negativeMarking: false, partialCredit: false },
  );

  assert.equal(analysis.totalMarks, 4);
  assert.equal(analysis.earnedMarks, 2);
  assert.equal(analysis.percentage, 50);
  assert.equal(analysis.passed, false);
  assert.equal(analysis.correctCount, 1);
  assert.equal(analysis.incorrectCount, 1);
  assert.equal(analysis.topicBreakdown.length, 2);
});

test('validateAiDraftQuestion catches missing answers and duplicate stems', () => {
  const validDraft = validateAiDraftQuestion(
    {
      type: 'multiple_choice',
      title: 'What is the SI unit of electrical capacitance?',
      options: [
        { id: 'a', text: 'Farad' },
        { id: 'b', text: 'Henry' },
      ],
      correctAnswer: 'a',
    },
    ['Which planet has the most moons?'],
  );
  assert.equal(validDraft.valid, true);
  assert.equal(validDraft.isDuplicate, false);

  const dupDraft = validateAiDraftQuestion(
    {
      type: 'multiple_choice',
      title: 'What is the SI unit of electrical capacitance?',
      options: [
        { id: 'a', text: 'Farad' },
        { id: 'b', text: 'Henry' },
      ],
      correctAnswer: 'z',
    },
    ['What is the SI unit of electrical capacitance?'],
  );
  assert.equal(dupDraft.valid, false);
  assert.equal(dupDraft.isDuplicate, true);
});

test('learning intelligence and XP calculations compute expected summaries', () => {
  const q1 = makeQuestion({ id: 'q1', topic: 'Algorithms', marks: 2, correctAnswer: 'a' });
  const q2 = makeQuestion({ id: 'q2', topic: 'Databases', marks: 2, correctAnswer: 'b' });
  const analysis = scoreAttempt([q1, q2], { q1: 'a', q2: 'a' }, { passingScore: 50, negativeMarking: false, partialCredit: false });

  const intel = computeLearningIntelligence([
    {
      id: 'att1',
      quizId: 'qz1',
      quizTitle: 'CS Core',
      category: 'Computer Science',
      status: 'submitted',
      startedAt: '2026-11-24T00:00:00Z',
      expiresAt: '2026-11-24T00:15:00Z',
      submittedAt: '2026-11-24T00:05:00Z',
      timeTakenSec: 60,
      totalMarks: 4,
      earnedMarks: 2,
      percentage: 50,
      passed: true,
      correctCount: 1,
      incorrectCount: 1,
      unansweredCount: 0,
      analysis,
    },
  ]);

  assert.equal(intel.strongTopics.length, 1);
  assert.equal(intel.strongTopics[0].topic, 'Algorithms');
  assert.equal(intel.weakTopics.length, 1);
  assert.equal(intel.weakTopics[0].topic, 'Databases');
  assert.deepEqual(intel.missedQuestionIds, ['q2']);

  const xp = calculateLevelAndXp(550);
  assert.equal(xp.level, 3);
  assert.equal(xp.currentLevelXp, 50);
});
