import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createComposerState,
  duplicateComposerObject,
  generateProceduralWorld,
  moveComposerObject,
  redoComposer,
  triggerWorldObjectInteraction,
  undoComposer,
  validateOmniverseWorldSchema,
} from './omniverseWorldEngine';
import {
  compareMultiverseBranches,
  createDefaultPhysicsBodies,
  createMultiverseBranch,
  runDeterministicPhysicsRollout,
} from './omniversePhysicsAndMultiverse';
import {
  evaluateCharacterInteractionTurn,
  executeVisualWorkflowStepwise,
  traceAlgorithmExecution,
  validateVisualWorkflowGraph,
  createSampleVisualWorkflow,
} from './omniverseCharactersAndVisualProg';
import {
  computeArmForwardKinematics,
  createDigitalTwinSnapshot,
  planArmTrajectory,
  simulateLidarRays,
  DEFAULT_ARM_LINKS,
  DEFAULT_ROBOTICS_OBSTACLES,
} from './omniverseRoboticsAndTwins';
import {
  analyzeScientificCurve,
  compileSourceToKnowledgePipeline,
  evaluateSafeMathExpression,
  parseAndAnalyzeTabularDataset,
  verifyAlgebraicIdentityWithCounterexamples,
} from './ascendantCompute';
import {
  buildGenesisExperience,
  buildTimeMachineDiff,
  promoteGenesisToPublished,
  runAgentArenaBenchmark,
  runDeterministicQaChecks,
  runGenesisStaticAnalysis,
} from './omniverseAgentsAndFactory';

test('World Engine generates valid procedural worlds and Reality Composer supports undo/redo & snap', () => {
  const world = generateProceduralWorld('Create an interactive 3D environment that teaches me operating systems');
  assert.equal(world.presetId, 'os_kernel');
  const schemaCheck = validateOmniverseWorldSchema(world);
  assert.equal(schemaCheck.valid, true);

  let composer = createComposerState(world);
  const initialCount = composer.present.objects.length;
  composer = duplicateComposerObject(composer, world.objects[0].id);
  assert.equal(composer.present.objects.length, initialCount + 1);

  const dupId = composer.selectedObjectId!;
  composer = moveComposerObject(composer, dupId, [2.33, 0.8, -1.74]);
  assert.deepEqual(composer.present.objects.find((o) => o.id === dupId)?.visual.position, [2.5, 1, -1.5]);

  composer = undoComposer(composer);
  assert.equal(composer.present.objects.length, initialCount + 1);
  composer = undoComposer(composer);
  assert.equal(composer.present.objects.length, initialCount);
  composer = redoComposer(composer);
  assert.equal(composer.present.objects.length, initialCount + 1);

  const triggered = triggerWorldObjectInteraction(composer, world.objects[0].id, world.objects[0].interactionRules[0].actionId);
  assert.ok(triggered.summary.length > 0);

  // Security guard rejects script payloads
  const poisoned = structuredClone(world);
  poisoned.objects[0].name = '<script>alert(1)</script>';
  assert.equal(validateOmniverseWorldSchema(poisoned).valid, false);
});

test('Physics Multiverse deterministically rolls out branches and quantifies counterfactual deltas', () => {
  const baselineFrames = runDeterministicPhysicsRollout(createDefaultPhysicsBodies(), {
    gravityMs2: 9.81,
    springStiffness: 6.5,
    springDamping: 0.35,
    fluidDragCoeff: 0.05,
    waveAmplitude: 0.45,
    waveFrequencyHz: 1.2,
    floorY: 0,
  }, 30);
  assert.equal(baselineFrames.length, 31);

  const branchA = createMultiverseBranch({ id: 'b-base', name: 'Low Drag', physicsParams: { fluidDragCoeff: 0.02 } });
  const branchB = createMultiverseBranch({ id: 'b-drag', name: 'High Drag', physicsParams: { fluidDragCoeff: 1.25 } });
  const diff = compareMultiverseBranches(branchA, branchB);
  assert.ok(branchA.assumptions.length >= 2);
  assert.ok(branchA.limitations.length >= 1);
  assert.ok(diff.kineticEnergyDeltaJ < 0);
});

test('Character Matrix evaluates rubrics & suggests domain handoffs; Visual Programming & Tracer work deterministically', () => {
  const world = generateProceduralWorld('Operating systems kernel', 'os_kernel');
  const turn = evaluateCharacterInteractionTurn({
    characterId: 'char-ada-kernel',
    style: 'oral_exam',
    learnerResponse: 'The kernel isolates user processes in ring 3 via syscall traps and updates the scheduler and page TLB because isolation prevents memory corruption.',
    world,
    selectedObjectId: world.objects[0].id,
  });
  assert.ok(turn.rubricScore >= 75);
  assert.equal(turn.expression, 'impressed');

  const sampleGraph = createSampleVisualWorkflow();
  assert.equal(validateVisualWorkflowGraph(sampleGraph).valid, true);
  const exec = executeVisualWorkflowStepwise(sampleGraph);
  assert.equal(exec.valid, true);
  assert.equal(exec.finalOutputs['Safety Alert Output'], true);

  // Type mismatch caught
  const badGraph = structuredClone(sampleGraph);
  badGraph.edges.push({ id: 'e-bad', fromNodeId: 'n-cond', toNodeId: 'n-math' });
  assert.equal(validateVisualWorkflowGraph(badGraph).valid, false);

  const fibTrace = traceAlgorithmExecution('fibonacci_recursive', 4);
  assert.ok(fibTrace.frames.length >= 6);
  const binTrace = traceAlgorithmExecution('binary_search', 5);
  assert.ok(binTrace.frames.length >= 1);
});

test('Robotics Kinematics, LiDAR raycasting, Waypoint Planner, and Digital Twin provenance checks', () => {
  const safeFk = computeArmForwardKinematics(
    { baseYawDeg: 180, shoulderPitchDeg: 55, elbowPitchDeg: -20, wristPitchDeg: 0 },
    DEFAULT_ARM_LINKS,
    DEFAULT_ROBOTICS_OBSTACLES,
  );
  assert.equal(safeFk.safeWorkspace, true);
  assert.ok(safeFk.reachM > 0.5);

  const rays = simulateLidarRays({ x: 0, y: 0.5, z: 0 }, DEFAULT_ROBOTICS_OBSTACLES, 24, 5);
  assert.equal(rays.length, 24);
  assert.ok(rays.some((r) => r.hitObstacleId !== null));

  const plan = planArmTrajectory(
    { baseYawDeg: 140, shoulderPitchDeg: 60, elbowPitchDeg: -30, wristPitchDeg: 0 },
    { baseYawDeg: 210, shoulderPitchDeg: 55, elbowPitchDeg: -25, wristPitchDeg: 0 },
    6,
  );
  assert.equal(plan.waypoints.length, 7);
  assert.ok(plan.totalDistanceM > 0);

  const simTwin = createDigitalTwinSnapshot({ domain: 'thermal_reactor', loadFactor: 0.7 });
  assert.equal(simTwin.provenanceSummary, 'simulated');
  assert.equal(simTwin.alerts.length, 0);

  const liveTwin = createDigitalTwinSnapshot({
    domain: 'thermal_reactor',
    liveOverrides: [{ sensorKey: 'core_temp_c', value: 105 }],
  });
  assert.equal(liveTwin.provenanceSummary, 'live_ingested');
  assert.equal(liveTwin.alerts.length, 1);
  assert.equal(liveTwin.alerts[0].severity, 'critical');
});

test('Ascendant Compute: recursive math evaluator (no eval), proof counterexample detection, Data Observatory, Knowledge Compiler', () => {
  const mathRes = evaluateSafeMathExpression('sin(0) + 2^3 * (4 - 1) / 3', { x: 2 });
  assert.equal(mathRes.ok, true);
  assert.equal(mathRes.value, 8);

  const divZero = evaluateSafeMathExpression('10 / (x - 2)', { x: 2 });
  assert.equal(divZero.ok, false);

  const curve = analyzeScientificCurve({ expression: 'x^2', xMin: 0, xMax: 2, steps: 40 });
  assert.ok(Math.abs(curve.trapezoidIntegral - 2.6667) < 0.02);

  const falseIdentity = verifyAlgebraicIdentityWithCounterexamples({
    lhs: '(x + 1)^2',
    rhs: 'x^2 + 1',
  });
  assert.equal(falseIdentity.status, 'refuted_by_counterexample');
  assert.ok(falseIdentity.counterexample !== null);

  const trueIdentity = verifyAlgebraicIdentityWithCounterexamples({
    lhs: '(x + 1)^2',
    rhs: 'x^2 + 2*x + 1',
  });
  assert.equal(trueIdentity.status, 'checked_over_sample_domain');

  const csvReport = parseAndAnalyzeTabularDataset('trial,temp,yield\n1,20,40\n2,30,60\n3,40,80\n4,50,100');
  assert.equal(csvReport.rowCount, 4);
  assert.equal(csvReport.correlations.find((c) => c.colA === 'temp' && c.colB === 'yield')?.pearsonR, 1);

  const compiled = compileSourceToKnowledgePipeline({
    title: 'TCP Handshake',
    sourceText: 'TCP initiates connections with a three-way SYN, SYN-ACK, and ACK handshake. Sequence numbers ensure ordered reliable byte delivery across packet loss.',
  });
  assert.equal(compiled.concepts.length, 2);
  assert.equal(compiled.groundingAudit.verifiedExcerptCount, 2);
});

test('Genesis Software Factory approval gate & static security scan, Agent Arena, Time Machine & QA Engine', () => {
  const draft = buildGenesisExperience({
    title: 'Harmonic Resonance Sandbox',
    goal: 'Visualize frequency response and damping ratio dynamically.',
  });
  assert.equal(draft.staticAudit.passed, true);
  assert.equal(draft.stage, 'USER_APPROVAL');

  const blocked = promoteGenesisToPublished(draft, false);
  assert.equal(blocked.ok, false);

  const published = promoteGenesisToPublished(draft, true);
  assert.equal(published.ok, true);
  assert.equal(published.spec.stage, 'PUBLISHED');

  const unsafeScan = runGenesisStaticAnalysis({ html: '<script>evil()</script>' });
  assert.equal(unsafeScan.passed, false);

  const arena = runAgentArenaBenchmark('Audit distributed raft log invariants', [
    { id: 'ag-1', name: 'Strict Grounder', role: 'Verifier', goal: 'Check citations', allowedTools: ['proof', 'audit'], maxSteps: 5, strictGrounding: true },
    { id: 'ag-2', name: 'Fast Draft', role: 'Responder', goal: 'Quick answer', allowedTools: [], maxSteps: 2, strictGrounding: false },
  ]);
  assert.equal(arena.recommendedWinnerId, 'ag-1');

  const diff = buildTimeMachineDiff(
    [
      { id: 'e1', category: 'world', title: 'Created world', detail: 'OS', timestamp: '2026-01-01T00:00:00Z' },
      { id: 'e2', category: 'genesis', title: 'Approved widget', detail: 'Published', timestamp: '2026-01-01T00:05:00Z' },
    ],
    0,
    1,
  );
  assert.equal(diff.spanCount, 2);

  const qa = runDeterministicQaChecks({
    worldsCount: 1,
    twinsWithLiveData: 0,
    unapprovedGenesisCount: 1,
    performanceProfile: 'balanced',
  });
  assert.equal(qa.status, 'attention_recommended');
});
