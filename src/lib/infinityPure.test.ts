import test from 'node:test';
import assert from 'node:assert/strict';
import { computeConfidenceCalibration } from './assessmentEngine';
import { buildVerificationMatrix } from './qrMatrix';
import { isPrivateOrBlockedIpAddress, validatePublicWebhookUrl } from './interopStandards';

test('computeConfidenceCalibration calculates accuracy tiers and calibration score', () => {
  const result = computeConfidenceCalibration(
    [
      { questionId: 'q1', isAnswered: true, isCorrect: true, isPartial: false, earnedMarks: 2, maxMarks: 2, topic: 'A', difficulty: 'intermediate' },
      { questionId: 'q2', isAnswered: true, isCorrect: false, isPartial: false, earnedMarks: 0, maxMarks: 2, topic: 'A', difficulty: 'intermediate' },
      { questionId: 'q3', isAnswered: true, isCorrect: true, isPartial: false, earnedMarks: 2, maxMarks: 2, topic: 'B', difficulty: 'intermediate' },
      { questionId: 'q4', isAnswered: true, isCorrect: true, isPartial: false, earnedMarks: 2, maxMarks: 2, topic: 'B', difficulty: 'intermediate' },
    ],
    {
      q1: 'high',
      q2: 'high',
      q3: 'medium',
      q4: 'low',
    },
  );

  assert.ok(result);
  assert.equal(result.answeredWithConfidenceCount, 4);
  assert.equal(result.highConfidenceCount, 2);
  assert.equal(result.highConfidenceAccuracyPct, 50);
  assert.equal(result.mediumConfidenceAccuracyPct, 100);
  assert.equal(result.lowConfidenceAccuracyPct, 100);
  assert.equal(result.overconfidentMissCount, 1);
  assert.equal(result.underconfidentHitCount, 1);
  assert.ok(result.calibrationScore >= 0 && result.calibrationScore <= 100);
});

test('buildVerificationMatrix creates deterministic 21x21 finder-patterned matrices', () => {
  const m1 = buildVerificationMatrix('QVN-2026-ALPHA|Alice|92%');
  const m2 = buildVerificationMatrix('QVN-2026-ALPHA|Alice|92%');
  const m3 = buildVerificationMatrix('QVN-2026-BETA|Bob|78%');

  assert.equal(m1.size, 21);
  assert.equal(m1.cells.length, 21);
  assert.equal(m1.cells[0].length, 21);
  assert.deepEqual(m1.cells, m2.cells);
  assert.notDeepEqual(m1.cells, m3.cells);
  // Top-left finder corners
  assert.equal(m1.cells[0][0], true);
  assert.equal(m1.cells[1][1], false);
  assert.equal(m1.cells[2][2], true);
});

test('hardened SSRF validator blocks obfuscated IPv4, IPv4-mapped IPv6, NAT64, and private addresses', () => {
  assert.equal(isPrivateOrBlockedIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIpAddress('0.0.0.0'), true);
  assert.equal(isPrivateOrBlockedIpAddress('100.64.0.1'), true);
  assert.equal(isPrivateOrBlockedIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIpAddress('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrBlockedIpAddress('64:ff9b::10.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIpAddress('2002:7f00:0001::'), true);
  assert.equal(isPrivateOrBlockedIpAddress('93.184.216.34'), false);

  assert.equal(validatePublicWebhookUrl('http://[::ffff:7f00:1]/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('https://0x7f.0.0.1/hook').valid, false);
  assert.equal(validatePublicWebhookUrl('https://hooks.example.org/nexus-events').valid, true);
});
