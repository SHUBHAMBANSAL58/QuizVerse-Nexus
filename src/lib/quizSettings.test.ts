import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveTimerSeconds,
  computeExpertMultiplier,
  isTimeWarningActive,
  shuffleQuestionList,
} from './quizSettings';
import type { QuestionRecord } from '../types/quiz';

function makeQuestion(id: string): QuestionRecord {
  return {
    id,
    quizId: 'qz1',
    creatorId: 'u1',
    type: 'multiple_choice',
    title: `Question ${id}`,
    description: '',
    options: [],
    difficulty: 'intermediate',
    topic: 'Core',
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

test('shuffleQuestionList preserves all items without mutating input', () => {
  const original = [makeQuestion('1'), makeQuestion('2'), makeQuestion('3'), makeQuestion('4')];
  let seed = 0.25;
  const deterministicRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const shuffled = shuffleQuestionList(original, deterministicRng);
  assert.equal(original.map((q) => q.id).join(','), '1,2,3,4');
  assert.equal(shuffled.length, 4);
  assert.deepEqual(
    shuffled.map((q) => q.id).sort(),
    ['1', '2', '3', '4'],
  );
});

test('computeEffectiveTimerSeconds applies extendedTime and expertMode modifiers', () => {
  assert.equal(computeEffectiveTimerSeconds(20, false, false), 1200);
  assert.equal(computeEffectiveTimerSeconds(20, true, false), 1800);
  assert.equal(computeEffectiveTimerSeconds(20, false, true), 900);
  assert.equal(computeEffectiveTimerSeconds(1, false, true), 60);
  assert.equal(computeExpertMultiplier(true), 1.5);
  assert.equal(computeExpertMultiplier(false), 1);
});

test('isTimeWarningActive triggers strictly below 60 seconds remaining', () => {
  assert.equal(isTimeWarningActive(60), false);
  assert.equal(isTimeWarningActive(59), true);
  assert.equal(isTimeWarningActive(1), true);
  assert.equal(isTimeWarningActive(0), false);
});
