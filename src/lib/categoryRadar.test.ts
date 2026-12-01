import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCategoryRadarSummary, classifyCategoryStatus } from './categoryRadar';

test('classifyCategoryStatus classifies mastery thresholds accurately', () => {
  assert.equal(classifyCategoryStatus(0, false), 'unattempted');
  assert.equal(classifyCategoryStatus(92, true), 'strength');
  assert.equal(classifyCategoryStatus(75, true), 'strength');
  assert.equal(classifyCategoryStatus(64, true), 'developing');
  assert.equal(classifyCategoryStatus(42, true), 'weakness');
});

test('buildCategoryRadarSummary builds multi-axis radar data with strengths and weaknesses', () => {
  const summary = buildCategoryRadarSummary(
    [
      { category: 'Cybersecurity', masteryPct: 95, attempts: 2 },
      { category: 'Mathematics', masteryPct: 48, attempts: 1 },
    ],
    ['Computer Science', 'Physics', 'Mathematics', 'Cybersecurity'],
  );

  assert.equal(summary.axes.length, 4);
  assert.equal(summary.attemptedCount, 2);
  assert.equal(summary.overallCategoryAvg, 71.5);
  assert.deepEqual(
    summary.strengths.map((s) => s.category),
    ['Cybersecurity'],
  );
  assert.deepEqual(
    summary.weaknesses.map((w) => w.category),
    ['Mathematics'],
  );

  const physics = summary.axes.find((a) => a.category === 'Physics');
  assert.equal(physics?.attempted, false);
  assert.equal(physics?.masteryPct, 0);
  assert.equal(physics?.status, 'unattempted');
});

test('buildCategoryRadarSummary pads to at least 4 axes when user only attempted 1 category', () => {
  const summary = buildCategoryRadarSummary(
    [{ category: 'Astronomy', masteryPct: 88, attempts: 1 }],
    [],
  );

  assert.ok(summary.axes.length >= 4);
  assert.equal(summary.axes[0].category, 'Astronomy');
  assert.equal(summary.axes[0].masteryPct, 88);
  assert.equal(summary.axes[0].status, 'strength');
});
