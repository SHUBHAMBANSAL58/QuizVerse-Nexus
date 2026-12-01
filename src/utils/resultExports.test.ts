import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResultsCsv, buildStudyNotesMarkdown, escapeCsvCell } from './resultExports';
import type { AttemptAnalysis, QuestionRecord } from '../types/quiz';

const sampleQuestions: QuestionRecord[] = [
  {
    id: 'q1',
    quizId: 'quiz1',
    creatorId: 'u1',
    type: 'multiple_choice',
    title: 'Which protocol uses Raft consensus?',
    description: '',
    options: [
      { id: 'a', text: 'etcd' },
      { id: 'b', text: 'SMTP' },
    ],
    correctAnswer: 'a',
    explanation: 'etcd coordinates cluster metadata using Raft.',
    difficulty: 'intermediate',
    topic: 'Consensus',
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
  },
  {
    id: 'q2',
    quizId: 'quiz1',
    creatorId: 'u1',
    type: 'short_answer',
    title: 'What does CAP stand for?',
    description: '',
    options: [],
    correctAnswer: ['Consistency Availability Partition tolerance'],
    explanation: 'Brewer theorem covers Consistency, Availability, and Partition tolerance.',
    difficulty: 'beginner',
    topic: 'Distributed Theory',
    subtopic: '',
    marks: 3,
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
    position: 1,
  },
];

const sampleAnalysis: AttemptAnalysis = {
  totalMarks: 5,
  earnedMarks: 2,
  percentage: 40,
  passed: false,
  correctCount: 1,
  incorrectCount: 1,
  unansweredCount: 0,
  gradeLabel: 'Needs Review',
  evaluations: [
    {
      questionId: 'q1',
      isAnswered: true,
      isCorrect: true,
      isPartial: false,
      earnedMarks: 2,
      maxMarks: 2,
      topic: 'Consensus',
      difficulty: 'intermediate',
    },
    {
      questionId: 'q2',
      isAnswered: true,
      isCorrect: false,
      isPartial: false,
      earnedMarks: 0,
      maxMarks: 3,
      topic: 'Distributed Theory',
      difficulty: 'beginner',
    },
  ],
  topicBreakdown: [],
  difficultyBreakdown: [],
  recommendations: ['Review Distributed Theory fundamentals.'],
};

test('buildStudyNotesMarkdown compiles missed questions and explanations cleanly', () => {
  const md = buildStudyNotesMarkdown({
    quizTitle: 'Distributed Systems',
    category: 'Computer Science',
    recipientName: 'Alex',
    percentage: 40,
    questions: sampleQuestions,
    answers: { q1: 'a', q2: 'Cache Availability Performance' },
    analysis: sampleAnalysis,
    showAnswers: true,
    submittedAt: '2026-11-26T10:00:00.000Z',
  });

  assert.match(md, /# Study Guide: Distributed Systems/);
  assert.match(md, /Missed & Review Questions \(1\)/);
  assert.doesNotMatch(md, /Which protocol uses Raft consensus\?/);
  assert.match(md, /What does CAP stand for\?/);
  assert.match(md, /Brewer theorem covers Consistency/);
});

test('buildResultsCsv formats summary, breakdown rows, and neutralizes CSV formula injection', () => {
  assert.equal(escapeCsvCell('=cmd()'), `"'=cmd()"`);

  const csv = buildResultsCsv({
    attemptId: 'att-1',
    quizTitle: 'Distributed Systems',
    category: 'Computer Science',
    recipientName: 'Alex',
    percentage: 40,
    earnedMarks: 2,
    totalMarks: 5,
    passed: false,
    timeTakenSec: 95,
    submittedAt: '2026-11-26T10:00:00.000Z',
    questions: sampleQuestions,
    answers: { q1: 'a', q2: '=BAD_FORMULA' },
    analysis: sampleAnalysis,
    showAnswers: true,
  });

  assert.match(csv, /"Quiz Title","Distributed Systems"/);
  assert.match(csv, /"Question #","Topic","Difficulty"/);
  assert.match(csv, /"'=BAD_FORMULA"/);
  assert.match(csv, /"Correct"/);
  assert.match(csv, /"Incorrect"/);
});
