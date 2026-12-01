import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMemoryPalaceGraph,
  classifyTitanIntent,
  evaluateSimpleArithmeticEquality,
  runTruthEngineVerification,
  TITAN_DESKTOP_COMPANION_SPEC,
  TITAN_OPERATION_MODES,
  TITAN_SWARM_ROLES,
} from './titanEngines';
import {
  compileHolodeckSceneFromPrompt,
  detectHolodeckPresetFromPrompt,
  evaluateHolodeckStepState,
} from './titanHolodeck';
import {
  evaluateDeclarativeFormulaWidget,
  generateSkillFromRequest,
  validateForgedSkillSpec,
} from './titanSkillForge';

test('TITAN Core defines 8 Operation Modes and 11 Swarm Agent Roles with explicit boundaries', () => {
  assert.equal(TITAN_OPERATION_MODES.length, 8);
  assert.equal(TITAN_SWARM_ROLES.length, 11);
  for (const role of TITAN_SWARM_ROLES) {
    assert.ok(role.maxCostUnits > 0);
    assert.ok(role.timeoutMs >= 5000);
    assert.ok(role.allowedTools.length >= 2);
  }
  assert.ok(TITAN_DESKTOP_COMPANION_SPEC.explicitPrivacyBoundaries.length >= 3);
});

test('classifyTitanIntent distinguishes ANSWER, RECOMMEND, PREPARE, and EXECUTE cleanly', () => {
  assert.equal(classifyTitanIntent('What is a binary search tree?').intentClass, 'ANSWER');
  assert.equal(classifyTitanIntent('What should I study next to improve my score?').intentClass, 'RECOMMEND');
  assert.equal(classifyTitanIntent('Prepare a 3D holodeck visualization of binary search').intentClass, 'PREPARE');
  assert.equal(classifyTitanIntent('Create and publish a Graph Theory quiz').intentClass, 'EXECUTE');
  assert.equal(classifyTitanIntent('Explain Big O', { forceMission: true }).intentClass, 'EXECUTE');
});

test('Truth Engine catches arithmetic errors, verifies valid equations, and detects contradictions', () => {
  const mathOk = evaluateSimpleArithmeticEquality('12 * 4 = 48');
  assert.equal(mathOk.matched, true);
  assert.equal(mathOk.valid, true);

  const mathBad = evaluateSimpleArithmeticEquality('2 + 2 = 5');
  assert.equal(mathBad.matched, true);
  assert.equal(mathBad.valid, false);
  assert.equal(mathBad.computed, 4);

  const passAudit = runTruthEngineVerification({
    subject: 'Kinematics Check',
    claims: ['10 * 5 = 50', 'Velocity increases linearly under constant acceleration'],
    sourceText: 'Under constant acceleration, velocity increases linearly with time.',
  });
  assert.equal(passAudit.verdict, 'verified');
  assert.equal(passAudit.contradictions.length, 0);

  const failAudit = runTruthEngineVerification({
    subject: 'Contradiction & Bad Math',
    claims: ['2 + 2 = 5', 'Gravity pulls objects downward', 'Gravity is not pulling objects downward'],
  });
  assert.equal(failAudit.verdict, 'failed');
  assert.ok(failAudit.contradictions.length >= 1);
});

test('Holodeck compiles natural-language prompts into deterministic 3D frame states', () => {
  assert.equal(detectHolodeckPresetFromPrompt('Show how a database index works'), 'database_index');
  assert.equal(detectHolodeckPresetFromPrompt('Interactive solar system orbital mechanics'), 'solar_system');
  assert.equal(detectHolodeckPresetFromPrompt('Visualize recursion'), 'recursion_tree');

  const cfg = compileHolodeckSceneFromPrompt('Create a visualization of binary search');
  assert.equal(cfg.presetId, 'binary_search');
  assert.ok(cfg.totalSteps >= 4);

  const f0 = evaluateHolodeckStepState(cfg, 0);
  const f1 = evaluateHolodeckStepState(cfg, 1);
  assert.ok(f0.nodes.length >= 7);
  assert.notEqual(f0.stepTitle, f1.stepTitle);
});

test('Skill Forge generates declarative widgets and blocks script/eval injections', () => {
  const clean = generateSkillFromRequest({
    requestPrompt: 'Build an Ohm Law voltage calculator widget',
  });
  assert.equal(clean.validationReport.passed, true);
  assert.equal(clean.stage, 'sandbox');
  assert.equal(clean.spec.widgetType, 'formula_explorer');
  const calc = evaluateDeclarativeFormulaWidget(clean.spec.formulaExpression, 3, 10);
  assert.equal(calc.value, 30);

  const unsafeReport = validateForgedSkillSpec('<script>alert(1)</script> eval("bad")', clean.spec);
  assert.equal(unsafeReport.passed, false);
  assert.ok(unsafeReport.blockedPatterns.some((p) => p.includes('<script>')));
  assert.ok(unsafeReport.blockedPatterns.some((p) => p.includes('eval()')));
});

test('Memory Palace spatial graph builder arranges topics, memories, quizzes, and plans', () => {
  const graph = buildMemoryPalaceGraph({
    topicMastery: { Algorithms: 82, Physics: 48 },
    recentQuizzes: [{ id: 'q1', title: 'Graph Basics', category: 'Algorithms' }],
    persistentMemories: [{ id: 'm1', topic: 'Dijkstra', content: 'Use min-heap for O((V+E) log V)' }],
    studyPlans: [{ id: 'sp1', title: 'STEM Mastery Sprint' }],
  });
  assert.ok(graph.nodes.length >= 5);
  assert.ok(graph.edges.length >= 2);
});
