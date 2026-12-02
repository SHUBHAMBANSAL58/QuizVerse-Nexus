import { Router, type Response } from 'express';
import { rateLimit, requireAuth, optionalAuth, type AuthedRequest } from '../auth';
import {
  generateProceduralWorld,
  PERFORMANCE_PROFILE_CONFIG,
  WORLD_DOMAIN_PRESETS,
  type OmniverseWorldSchema,
  type WorldDomainPresetId,
} from '../../src/lib/omniverseWorldEngine';
import {
  AVATAR_PROVIDER_COMPARISON,
  OMNIVERSE_CHARACTERS,
  traceAlgorithmExecution,
  type CharacterInteractionStyle,
  type VisualProgramGraph,
} from '../../src/lib/omniverseCharactersAndVisualProg';
import {
  computeArmForwardKinematics,
  DEFAULT_ROBOTICS_OBSTACLES,
  planArmTrajectory,
  ROBOTICS_EXTERNAL_STACK_NOTES,
  simulateLidarRays,
  type ArmJointConfig,
  type DigitalTwinSnapshot,
} from '../../src/lib/omniverseRoboticsAndTwins';
import {
  analyzeScientificCurve,
  compileSourceToKnowledgePipeline,
  parseAndAnalyzeTabularDataset,
  verifyAlgebraicIdentityWithCounterexamples,
} from '../../src/lib/ascendantCompute';
import {
  GENESIS_PIPELINE_STAGES,
  MISSION_MULTIVERSE_TEMPLATES,
  type GenesisArtifactSpec,
} from '../../src/lib/omniverseAgentsAndFactory';
import {
  approveAndPublishGenesisProject,
  cloneMarketplaceTemplate,
  createCustomAgent,
  createDigitalTwin,
  createGenesisProject,
  createSpatialRoom,
  evaluateAndLogCharacterTurn,
  executeAndSaveAgentArena,
  getSpatialRoomByCode,
  ingestIotTelemetry,
  listAgentArenaRuns,
  listCustomAgents,
  listGenesisProjects,
  listMarketplaceTemplates,
  listSpatialRooms,
  listTimeMachineEvents,
  listUserDigitalTwins,
  listUserMultiverseRuns,
  listUserWorlds,
  mutateSpatialRoom,
  publishMarketplaceTemplate,
  registerIotDeviceForTwin,
  restoreWorldRevision,
  revokeIotDevice,
  runAndSaveMultiverseComparison,
  runUserQaSelfAudit,
  saveAndExecuteWorkflow,
  saveOrUpdateWorld,
  listVisualWorkflows,
} from '../omniverseService';

function handleServiceError(res: Response, err: unknown) {
  const msg = err instanceof Error ? err.message : 'Operation failed.';
  if (msg === 'FORBIDDEN' || msg === 'HOST_ONLY') {
    return res.status(403).json({ error: msg === 'HOST_ONLY' ? 'Only the room instructor can change this control.' : 'Permission denied.' });
  }
  if (msg === 'ROOM_LOCKED') {
    return res.status(403).json({ error: 'Room editing is currently locked by the instructor.' });
  }
  if (msg === 'DEVICE_REVOKED') {
    return res.status(403).json({ error: 'IoT device credential has been revoked.' });
  }
  if (msg.endsWith('_NOT_FOUND')) {
    return res.status(404).json({ error: 'Requested Omniverse resource was not found.' });
  }
  if (msg.startsWith('APPROVAL_REQUIRED:') || msg.startsWith('WORLD_SCHEMA_INVALID:') || msg.startsWith('WORKFLOW_INVALID:')) {
    return res.status(400).json({ error: msg.split(':').slice(1).join(':') });
  }
  return res.status(400).json({ error: msg });
}

export function createOmniverseRouter(): Router {
  const router = Router();

  // Public bootstrap metadata + optional user state
  router.get('/omniverse/bootstrap', optionalAuth, (req: AuthedRequest, res: Response) => {
    const marketplace = listMarketplaceTemplates();
    const base = {
      presets: WORLD_DOMAIN_PRESETS,
      performanceProfiles: PERFORMANCE_PROFILE_CONFIG,
      characters: OMNIVERSE_CHARACTERS,
      avatarProviders: AVATAR_PROVIDER_COMPARISON,
      roboticsStack: ROBOTICS_EXTERNAL_STACK_NOTES,
      missions: MISSION_MULTIVERSE_TEMPLATES,
      genesisStages: GENESIS_PIPELINE_STAGES,
      marketplace,
      authenticated: Boolean(req.user),
    };

    if (!req.user) {
      return res.json({
        ...base,
        worlds: [],
        multiverseRuns: [],
        agents: [],
        arenaRuns: [],
        twins: [],
        workflows: [],
        spatialRooms: [],
        genesisProjects: [],
        timeMachineEvents: [],
      });
    }

    const uid = req.user.id;
    res.json({
      ...base,
      worlds: listUserWorlds(uid),
      multiverseRuns: listUserMultiverseRuns(uid),
      agents: listCustomAgents(uid),
      arenaRuns: listAgentArenaRuns(uid),
      twins: listUserDigitalTwins(uid),
      workflows: listVisualWorkflows(uid),
      spatialRooms: listSpatialRooms(uid),
      genesisProjects: listGenesisProjects(uid),
      timeMachineEvents: listTimeMachineEvents(uid),
    });
  });

  // Procedural World Generation & Reality Composer Persistence
  router.post('/omniverse/worlds/generate', optionalAuth, (req: AuthedRequest, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    const presetId = req.body?.presetId ? (String(req.body.presetId) as WorldDomainPresetId) : undefined;
    const schema = generateProceduralWorld(prompt, presetId);
    res.json({ schema });
  });

  router.get('/omniverse/worlds', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ worlds: listUserWorlds(req.user!.id) });
  });

  router.post('/omniverse/worlds', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const saved = saveOrUpdateWorld({
        userId: req.user!.id,
        worldId: req.body?.worldId ? String(req.body.worldId) : undefined,
        title: req.body?.title ? String(req.body.title) : undefined,
        prompt: req.body?.prompt ? String(req.body.prompt) : undefined,
        presetId: req.body?.presetId ? (String(req.body.presetId) as WorldDomainPresetId) : undefined,
        schema: req.body?.schema as OmniverseWorldSchema | undefined,
        versionSummary: req.body?.versionSummary ? String(req.body.versionSummary) : undefined,
      });
      res.status(req.body?.worldId ? 200 : 201).json({ world: saved });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  router.post('/omniverse/worlds/:id/restore', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const targetVersion = Number(req.body?.version || 1);
      const restored = restoreWorldRevision(req.user!.id, String(req.params.id), targetVersion);
      res.json({ world: restored });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  // Physics Multiverse
  router.post('/omniverse/multiverse/simulate', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const run = runAndSaveMultiverseComparison({
        userId: req.user!.id,
        title: String(req.body?.title || 'Physics Counterfactual Run'),
        baseParams: (req.body?.baseParams || {}) as Record<string, number>,
        branchParams: (req.body?.branchParams || {}) as Record<string, number>,
        branchName: req.body?.branchName ? String(req.body.branchName) : undefined,
      });
      res.status(201).json({ run });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  // Character Matrix Interaction & Rubric Grading
  router.post('/omniverse/characters/interact', requireAuth, (req: AuthedRequest, res: Response) => {
    const characterId = String(req.body?.characterId || 'char-ada-kernel');
    const style = (String(req.body?.style || 'oral_exam') as CharacterInteractionStyle);
    const learnerResponse = String(req.body?.learnerResponse || '').slice(0, 2000);
    const result = evaluateAndLogCharacterTurn({
      userId: req.user!.id,
      characterId,
      style,
      learnerResponse,
      worldId: req.body?.worldId ? String(req.body.worldId) : undefined,
      selectedObjectId: req.body?.selectedObjectId ? String(req.body.selectedObjectId) : null,
    });
    res.json(result);
  });

  // Robotics Kinematics & Sensor Sim
  router.post('/omniverse/robotics/evaluate', optionalAuth, (req: AuthedRequest, res: Response) => {
    const angles: ArmJointConfig = {
      baseYawDeg: Number(req.body?.baseYawDeg ?? 180),
      shoulderPitchDeg: Number(req.body?.shoulderPitchDeg ?? 55),
      elbowPitchDeg: Number(req.body?.elbowPitchDeg ?? -20),
      wristPitchDeg: Number(req.body?.wristPitchDeg ?? 0),
    };
    const fk = computeArmForwardKinematics(angles);
    const lidar = simulateLidarRays({ x: 0, y: 0.55, z: 0 }, DEFAULT_ROBOTICS_OBSTACLES, 24, 5);
    const target: ArmJointConfig = {
      baseYawDeg: Number(req.body?.targetYawDeg ?? 220),
      shoulderPitchDeg: Number(req.body?.targetShoulderDeg ?? 48),
      elbowPitchDeg: Number(req.body?.targetElbowDeg ?? -15),
      wristPitchDeg: 0,
    };
    const trajectory = planArmTrajectory(angles, target, 8, DEFAULT_ROBOTICS_OBSTACLES);
    res.json({ fk, lidar, trajectory, stackNotice: ROBOTICS_EXTERNAL_STACK_NOTES.hardwareIsolationNotice });
  });

  // Digital Twin Studio & Authenticated IoT Telemetry
  router.get('/omniverse/twins', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ twins: listUserDigitalTwins(req.user!.id) });
  });

  router.post('/omniverse/twins', requireAuth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const rawDomain = String(req.body?.domain || 'thermal_reactor');
    const domain = (['thermal_reactor', 'smart_microgrid', 'cleanroom_hvac', 'datacenter_rack'].includes(rawDomain)
      ? rawDomain
      : 'thermal_reactor') as DigitalTwinSnapshot['domain'];
    const twin = createDigitalTwin({
      userId: req.user!.id,
      name,
      domain,
      loadFactor: Number(req.body?.loadFactor ?? 0.72),
    });
    res.status(201).json({ twin });
  });

  router.post('/omniverse/twins/:id/devices', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const deviceName = String(req.body?.deviceName || '').trim();
      const sensorKey = String(req.body?.sensorKey || '').trim();
      if (!deviceName || !sensorKey) {
        return res.status(400).json({ error: 'Device name and sensor key are required.' });
      }
      const created = registerIotDeviceForTwin({
        userId: req.user!.id,
        twinId: String(req.params.id),
        deviceName,
        sensorKey,
        unit: req.body?.unit ? String(req.body.unit) : '',
      });
      res.status(201).json(created);
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  router.post('/iot/devices/:id/ingest', optionalAuth, rateLimit('iot-ingest', 60, 60_000), (req: AuthedRequest, res: Response) => {
    try {
      const value = Number(req.body?.value);
      if (!Number.isFinite(value)) {
        return res.status(400).json({ error: 'Numeric sensor reading value required.' });
      }
      const result = ingestIotTelemetry({
        deviceId: String(req.params.id),
        value,
        sessionUserId: req.user?.id,
        deviceKeyHeader: typeof req.headers['x-device-key'] === 'string' ? req.headers['x-device-key'] : undefined,
      });
      res.json(result);
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  router.delete('/iot/devices/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const result = revokeIotDevice(req.user!.id, String(req.params.id));
      res.json(result);
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  // Ascendant Compute: Safe Scientific Evaluator, Proofs, Data Observatory & Knowledge Compiler
  router.post('/omniverse/compute/curve', optionalAuth, (req: AuthedRequest, res: Response) => {
    const result = analyzeScientificCurve({
      expression: String(req.body?.expression || 'x^2'),
      xMin: Number(req.body?.xMin ?? 0),
      xMax: Number(req.body?.xMax ?? 4),
      steps: Number(req.body?.steps ?? 24),
    });
    res.json(result);
  });

  router.post('/omniverse/compute/proof', optionalAuth, (req: AuthedRequest, res: Response) => {
    const result = verifyAlgebraicIdentityWithCounterexamples({
      lhs: String(req.body?.lhs || '(x + 1)^2'),
      rhs: String(req.body?.rhs || 'x^2 + 2*x + 1'),
    });
    res.json(result);
  });

  router.post('/omniverse/compute/dataset', optionalAuth, (req: AuthedRequest, res: Response) => {
    const rawText = String(req.body?.rawText || '').slice(0, 60000);
    res.json(parseAndAnalyzeTabularDataset(rawText));
  });

  router.post('/omniverse/compute/compile-knowledge', optionalAuth, (req: AuthedRequest, res: Response) => {
    const sourceText = String(req.body?.sourceText || '').slice(0, 20000);
    const title = req.body?.title ? String(req.body.title) : undefined;
    res.json(compileSourceToKnowledgePipeline({ title, sourceText }));
  });

  // Visual Programming & Algorithm Tracer
  router.post('/omniverse/workflows/execute', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const graph = req.body?.graph as VisualProgramGraph;
      if (!graph || !Array.isArray(graph.nodes)) {
        return res.status(400).json({ error: 'Valid visual program graph required.' });
      }
      const result = saveAndExecuteWorkflow(req.user!.id, graph);
      res.status(201).json({ workflow: result });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  router.post('/omniverse/code-trace', optionalAuth, (req: AuthedRequest, res: Response) => {
    const algo = String(req.body?.algorithm || 'binary_search');
    const validAlgo = algo === 'fibonacci_recursive' || algo === 'quicksort_partition' ? algo : 'binary_search';
    res.json(traceAlgorithmExecution(validAlgo, Number(req.body?.inputParam ?? 5)));
  });

  // Spatial Academy Collaborative Rooms
  router.post('/omniverse/spatial-rooms', requireAuth, (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim();
    if (title.length < 2) return res.status(400).json({ error: 'Room title required (min 2 characters).' });
    const room = createSpatialRoom({
      userId: req.user!.id,
      userName: req.user!.name,
      title,
      worldId: req.body?.worldId ? String(req.body.worldId) : undefined,
      isPrivate: req.body?.isPrivate !== false,
    });
    res.status(201).json({ room });
  });

  router.get('/omniverse/spatial-rooms/:code', requireAuth, rateLimit('spatial_room_code', 40, 60_000), (req: AuthedRequest, res: Response) => {
    const room = getSpatialRoomByCode(String(req.params.code));
    if (!room) return res.status(404).json({ error: 'Spatial room not found.' });
    const isAllowed =
      !room.isPrivate ||
      room.hostUserId === req.user!.id ||
      req.user!.role === 'admin' ||
      room.participants.some((p) => p.userId === req.user!.id);
    if (!isAllowed) {
      return res.status(403).json({ error: 'Join this private spatial room with the room invite code first.' });
    }
    res.json({ room });
  });

  router.post('/omniverse/spatial-rooms/:code/action', requireAuth, rateLimit('spatial_room_code', 60, 60_000), (req: AuthedRequest, res: Response) => {
    try {
      const action = String(req.body?.action || 'join');
      if (!['join', 'add_annotation', 'add_object', 'toggle_lock', 'toggle_recording'].includes(action)) {
        return res.status(400).json({ error: 'Unsupported spatial room action.' });
      }
      const room = mutateSpatialRoom({
        roomCode: String(req.params.code),
        userId: req.user!.id,
        userName: req.user!.name,
        action: action as 'join' | 'add_annotation' | 'add_object' | 'toggle_lock' | 'toggle_recording',
        annotationText: req.body?.annotationText ? String(req.body.annotationText) : undefined,
        objectSpec: req.body?.objectSpec as { label: string; x?: number; y?: number; z?: number } | undefined,
      });
      res.json({ room });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  // Agent Lab & Arena
  router.post('/omniverse/agents', requireAuth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const role = String(req.body?.role || '').trim();
    const goal = String(req.body?.goal || '').trim();
    if (!name || !role || !goal) {
      return res.status(400).json({ error: 'Agent name, role, and goal are required.' });
    }
    const agent = createCustomAgent({
      userId: req.user!.id,
      name,
      role,
      goal,
      allowedTools: Array.isArray(req.body?.allowedTools) ? req.body.allowedTools.map(String) : ['proof_checker'],
      maxSteps: Number(req.body?.maxSteps ?? 5),
      strictGrounding: req.body?.strictGrounding !== false,
    });
    res.status(201).json({ agent });
  });

  router.post('/omniverse/arena/run', requireAuth, (req: AuthedRequest, res: Response) => {
    const taskPrompt = String(req.body?.taskPrompt || '').trim();
    if (taskPrompt.length < 6) return res.status(400).json({ error: 'Provide a task prompt (min 6 characters).' });
    const run = executeAndSaveAgentArena(req.user!.id, taskPrompt);
    res.status(201).json({ run });
  });

  // Genesis AI Software Factory (Explicit Approval Gate)
  router.post('/omniverse/genesis', requireAuth, (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const goal = String(req.body?.goal || '').trim();
    if (!title || !goal) return res.status(400).json({ error: 'Project title and goal are required.' });
    const rawKind = String(req.body?.kind || 'interactive_lab');
    const kind = (['interactive_lab', 'simulation_module', 'assessment_pack', 'utility_widget'].includes(rawKind)
      ? rawKind
      : 'interactive_lab') as GenesisArtifactSpec['kind'];
    const project = createGenesisProject({ userId: req.user!.id, title, goal, kind });
    res.status(201).json({ project });
  });

  router.post('/omniverse/genesis/:id/publish', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const explicitApproval = req.body?.explicitApproval === true;
      const project = approveAndPublishGenesisProject(req.user!.id, String(req.params.id), explicitApproval);
      res.json({ project });
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  // Autonomous QA & Creator Marketplace
  router.post('/omniverse/qa/run', requireAuth, (req: AuthedRequest, res: Response) => {
    const profile = String(req.body?.performanceProfile || 'balanced');
    res.json(runUserQaSelfAudit(req.user!.id, profile));
  });

  router.get('/omniverse/marketplace', (_req, res) => {
    res.json({ templates: listMarketplaceTemplates() });
  });

  router.post('/omniverse/marketplace', requireAuth, (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = String(req.body?.category || 'scene');
    if (!title || !description || !['scene', 'character', 'agent', 'workflow', 'mission'].includes(category)) {
      return res.status(400).json({ error: 'Valid category, title, and description required.' });
    }
    const created = publishMarketplaceTemplate({
      userId: req.user!.id,
      userName: req.user!.name,
      category: category as 'scene' | 'character' | 'agent' | 'workflow' | 'mission',
      title,
      description,
      license: req.body?.license ? String(req.body.license) : 'CC-BY-4.0',
      payload: req.body?.payload || {},
    });
    res.status(201).json({ template: created });
  });

  router.post('/omniverse/marketplace/:id/clone', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const result = cloneMarketplaceTemplate(req.user!.id, String(req.params.id));
      res.status(201).json(result);
    } catch (err) {
      handleServiceError(res, err);
    }
  });

  return router;
}
