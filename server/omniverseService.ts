import crypto from 'node:crypto';
import { db } from './db';
import { logAudit } from './auth';
import { emitDomainEvent } from './observability';
import {
  generateProceduralWorld,
  validateOmniverseWorldSchema,
  type OmniverseWorldSchema,
  type WorldDomainPresetId,
} from '../src/lib/omniverseWorldEngine';
import {
  compareMultiverseBranches,
  createMultiverseBranch,
  type MultiverseScenarioBranch,
  type PhysicsSimulationParams,
} from '../src/lib/omniversePhysicsAndMultiverse';
import {
  createSampleVisualWorkflow,
  evaluateCharacterInteractionTurn,
  executeVisualWorkflowStepwise,
  type CharacterInteractionStyle,
  type VisualProgramGraph,
} from '../src/lib/omniverseCharactersAndVisualProg';
import {
  createDigitalTwinSnapshot,
  type DigitalTwinSnapshot,
} from '../src/lib/omniverseRoboticsAndTwins';
import {
  buildGenesisExperience,
  promoteGenesisToPublished,
  runAgentArenaBenchmark,
  runDeterministicQaChecks,
  type CustomAgentDefinition,
  type GenesisArtifactSpec,
} from '../src/lib/omniverseAgentsAndFactory';

function safeJson<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

export function recordTimeMachineEvent(
  userId: string,
  category: string,
  title: string,
  detail: string,
  payload: unknown = {},
): void {
  const id = `tm-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO omniverse_time_machine_events (id, user_id, category, title, detail, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, category, title, detail, JSON.stringify(payload || {}), now);
}

// --- Worlds & Reality Composer ---
export function listUserWorlds(userId: string) {
  const rows = db
    .prepare('SELECT * FROM omniverse_worlds WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    presetId: String(r.preset_id),
    prompt: String(r.prompt || ''),
    schema: safeJson<OmniverseWorldSchema | null>(r.schema_json, null),
    version: Number(r.version || 1),
    versions: safeJson<Array<{ version: number; savedAt: string; summary: string }>>(r.versions_json, []),
    isPublic: Boolean(r.is_public),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function saveOrUpdateWorld(input: {
  userId: string;
  worldId?: string;
  title?: string;
  prompt?: string;
  presetId?: WorldDomainPresetId;
  schema?: OmniverseWorldSchema;
  versionSummary?: string;
}) {
  const now = new Date().toISOString();
  const schema = input.schema || generateProceduralWorld(input.prompt || '', input.presetId);
  const check = validateOmniverseWorldSchema(schema);
  if (!check.valid) {
    throw new Error(`WORLD_SCHEMA_INVALID:${check.errors.join(' ')}`);
  }
  const title = (input.title || schema.title || 'Untitled World').trim().slice(0, 140);
  schema.title = title;

  if (input.worldId) {
    const existing = db
      .prepare('SELECT * FROM omniverse_worlds WHERE id = ?')
      .get(input.worldId) as Record<string, unknown> | undefined;
    if (!existing) throw new Error('WORLD_NOT_FOUND');
    if (String(existing.user_id) !== input.userId) throw new Error('FORBIDDEN');

    const prevVersions = safeJson<Array<{ version: number; savedAt: string; summary: string; schema: OmniverseWorldSchema }>>(
      existing.versions_json,
      [],
    );
    const nextVersion = Number(existing.version || 1) + 1;
    const prevSchema = safeJson<OmniverseWorldSchema>(existing.schema_json, schema);
    const nextVersions = [
      ...prevVersions.slice(-11),
      {
        version: Number(existing.version || 1),
        savedAt: String(existing.updated_at),
        summary: input.versionSummary || `Revision v${Number(existing.version || 1)}`,
        schema: prevSchema,
      },
    ];

    db.prepare(`
      UPDATE omniverse_worlds
      SET title = ?, preset_id = ?, prompt = ?, schema_json = ?, version = ?, versions_json = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      title,
      schema.presetId,
      schema.prompt,
      JSON.stringify(schema),
      nextVersion,
      JSON.stringify(nextVersions),
      now,
      input.worldId,
      input.userId,
    );

    recordTimeMachineEvent(input.userId, 'world', `Updated world "${title}" (v${nextVersion})`, `${schema.objects.length} objects`, {
      worldId: input.worldId,
      version: nextVersion,
    });
    logAudit(input.userId, 'omniverse.world_update', 'omniverse_world', input.worldId, { version: nextVersion });
    return {
      id: input.worldId,
      title,
      presetId: schema.presetId,
      prompt: schema.prompt,
      schema,
      version: nextVersion,
      versions: nextVersions,
      updatedAt: now,
    };
  }

  const id = `omni-w-${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(`
    INSERT INTO omniverse_worlds (id, user_id, title, preset_id, prompt, schema_json, version, versions_json, is_public, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, '[]', 0, ?, ?)
  `).run(id, input.userId, title, schema.presetId, schema.prompt, JSON.stringify(schema), now, now);

  recordTimeMachineEvent(input.userId, 'world', `Created 3D world "${title}"`, `${schema.objects.length} objects`, {
    worldId: id,
    presetId: schema.presetId,
  });
  logAudit(input.userId, 'omniverse.world_create', 'omniverse_world', id, { presetId: schema.presetId });
  emitDomainEvent({ eventType: 'OmniverseWorldCreated', actorId: input.userId, entityType: 'world', entityId: id, payload: { title } });
  return {
    id,
    title,
    presetId: schema.presetId,
    prompt: schema.prompt,
    schema,
    version: 1,
    versions: [],
    updatedAt: now,
  };
}

export function restoreWorldRevision(userId: string, worldId: string, targetVersion: number) {
  const existing = db.prepare('SELECT * FROM omniverse_worlds WHERE id = ?').get(worldId) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('WORLD_NOT_FOUND');
  if (String(existing.user_id) !== userId) throw new Error('FORBIDDEN');

  const versions = safeJson<Array<{ version: number; savedAt: string; summary: string; schema: OmniverseWorldSchema }>>(
    existing.versions_json,
    [],
  );
  const found = versions.find((v) => v.version === targetVersion);
  if (!found) throw new Error('VERSION_NOT_FOUND');

  return saveOrUpdateWorld({
    userId,
    worldId,
    title: found.schema.title,
    schema: found.schema,
    versionSummary: `Restored from v${targetVersion}`,
  });
}

// --- Multiverse Simulation Runs ---
export function runAndSaveMultiverseComparison(input: {
  userId: string;
  title: string;
  baseParams: Partial<PhysicsSimulationParams>;
  branchParams: Partial<PhysicsSimulationParams>;
  branchName?: string;
}) {
  const branchA = createMultiverseBranch({
    id: `br-a-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Baseline Scenario',
    physicsParams: input.baseParams,
  });
  const branchB = createMultiverseBranch({
    id: `br-b-${crypto.randomUUID().slice(0, 6)}`,
    parentBranchId: branchA.id,
    name: input.branchName?.trim() || 'Counterfactual Branch',
    physicsParams: input.branchParams,
  });
  const comparison = compareMultiverseBranches(branchA, branchB);
  const id = `mv-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO omniverse_multiverse_runs (id, user_id, title, domain, branches_json, comparison_json, created_at)
    VALUES (?, ?, ?, 'physics', ?, ?, ?)
  `).run(id, input.userId, input.title.trim() || 'Physics Multiverse Experiment', JSON.stringify([branchA, branchB]), JSON.stringify(comparison), now);

  recordTimeMachineEvent(input.userId, 'multiverse', `Simulated "${input.title || 'Physics Multiverse'}"`, comparison.summary, { runId: id });
  return { id, title: input.title, branches: [branchA, branchB], comparison, createdAt: now };
}

export function listUserMultiverseRuns(userId: string) {
  const rows = db
    .prepare('SELECT * FROM omniverse_multiverse_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 12')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    domain: String(r.domain),
    branches: safeJson<MultiverseScenarioBranch[]>(r.branches_json, []),
    comparison: safeJson(r.comparison_json, {}),
    createdAt: String(r.created_at),
  }));
}

// --- Characters ---
export function evaluateAndLogCharacterTurn(input: {
  userId: string;
  characterId: string;
  style: CharacterInteractionStyle;
  learnerResponse: string;
  worldId?: string;
  selectedObjectId?: string | null;
}) {
  let world: OmniverseWorldSchema | null = null;
  if (input.worldId) {
    const row = db
      .prepare('SELECT user_id, schema_json FROM omniverse_worlds WHERE id = ?')
      .get(input.worldId) as { user_id: string; schema_json: string } | undefined;
    if (row && row.user_id === input.userId) {
      world = safeJson<OmniverseWorldSchema | null>(row.schema_json, null);
    }
  }
  const result = evaluateCharacterInteractionTurn({
    characterId: input.characterId,
    style: input.style,
    learnerResponse: input.learnerResponse,
    world,
    selectedObjectId: input.selectedObjectId ?? null,
  });

  if (input.learnerResponse.trim()) {
    recordTimeMachineEvent(
      input.userId,
      'character',
      `${result.character.name} (${input.style.replace('_', ' ')})`,
      `Rubric score ${result.rubricScore}/100`,
      { characterId: result.character.id, rubricScore: result.rubricScore },
    );
  }
  return result;
}

// --- Digital Twins & IoT Devices ---
export function listUserDigitalTwins(userId: string) {
  const rows = db
    .prepare('SELECT * FROM omniverse_digital_twins WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const devices = db
      .prepare('SELECT id, twin_id, device_name, sensor_key, unit, key_prefix, last_value, last_ingested_at, revoked_at, created_at FROM omniverse_iot_devices WHERE twin_id = ? AND user_id = ? ORDER BY created_at DESC')
      .all(String(r.id), userId) as Array<Record<string, unknown>>;

    const liveOverrides = devices
      .filter((d) => !d.revoked_at && d.last_value !== null && d.last_value !== undefined)
      .map((d) => ({
        sensorKey: String(d.sensor_key),
        value: Number(d.last_value),
        timestamp: d.last_ingested_at ? String(d.last_ingested_at) : undefined,
      }));

    const snapshot = createDigitalTwinSnapshot({
      twinId: String(r.id),
      name: String(r.name),
      domain: String(r.domain) as DigitalTwinSnapshot['domain'],
      loadFactor: Number(r.load_factor || 0.72),
      liveOverrides,
    });

    return {
      id: String(r.id),
      name: String(r.name),
      domain: String(r.domain),
      loadFactor: Number(r.load_factor || 0.72),
      snapshot,
      devices: devices.map((d) => ({
        id: String(d.id),
        twinId: String(d.twin_id),
        deviceName: String(d.device_name),
        sensorKey: String(d.sensor_key),
        unit: String(d.unit || ''),
        keyPrefix: String(d.key_prefix),
        lastValue: d.last_value !== null && d.last_value !== undefined ? Number(d.last_value) : null,
        lastIngestedAt: d.last_ingested_at ? String(d.last_ingested_at) : null,
        revokedAt: d.revoked_at ? String(d.revoked_at) : null,
      })),
      updatedAt: String(r.updated_at),
    };
  });
}

export function createDigitalTwin(input: {
  userId: string;
  name: string;
  domain: DigitalTwinSnapshot['domain'];
  loadFactor?: number;
}) {
  const id = `twin-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const load = Math.max(0.2, Math.min(1.6, Number(input.loadFactor ?? 0.72)));
  const snap = createDigitalTwinSnapshot({ twinId: id, name: input.name, domain: input.domain, loadFactor: load });
  db.prepare(`
    INSERT INTO omniverse_digital_twins (id, user_id, name, domain, load_factor, snapshot_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.userId, snap.name, input.domain, load, JSON.stringify(snap), now, now);

  recordTimeMachineEvent(input.userId, 'digital_twin', `Provisioned twin "${snap.name}"`, `Mode: ${snap.provenanceSummary}`, { twinId: id });
  return { id, name: snap.name, domain: input.domain, loadFactor: load, snapshot: snap, devices: [], updatedAt: now };
}

export function registerIotDeviceForTwin(input: {
  userId: string;
  twinId: string;
  deviceName: string;
  sensorKey: string;
  unit?: string;
}) {
  const twin = db
    .prepare('SELECT id, user_id, name FROM omniverse_digital_twins WHERE id = ?')
    .get(input.twinId) as { id: string; user_id: string; name: string } | undefined;
  if (!twin) throw new Error('TWIN_NOT_FOUND');
  if (twin.user_id !== input.userId) throw new Error('FORBIDDEN');

  const rawKey = `qvn_iot_${crypto.randomBytes(20).toString('hex')}`;
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const keyPrefix = rawKey.slice(0, 14);
  const id = `iot-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO omniverse_iot_devices (id, user_id, twin_id, device_name, sensor_key, unit, key_prefix, key_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.userId, input.twinId, input.deviceName.trim(), input.sensorKey.trim(), String(input.unit || ''), keyPrefix, keyHash, now);

  recordTimeMachineEvent(input.userId, 'iot', `Bound IoT sensor "${input.deviceName}"`, `Channel ${input.sensorKey} on ${twin.name}`, { deviceId: id });
  logAudit(input.userId, 'iot.device_register', 'omniverse_iot_device', id, { twinId: input.twinId, sensorKey: input.sensorKey });

  return {
    device: {
      id,
      twinId: input.twinId,
      deviceName: input.deviceName.trim(),
      sensorKey: input.sensorKey.trim(),
      unit: String(input.unit || ''),
      keyPrefix,
      lastValue: null,
      lastIngestedAt: null,
      revokedAt: null,
    },
    ingestSecretOnce: rawKey,
  };
}

export function ingestIotTelemetry(input: {
  deviceId: string;
  value: number;
  sessionUserId?: string;
  deviceKeyHeader?: string;
}) {
  const dev = db.prepare('SELECT * FROM omniverse_iot_devices WHERE id = ?').get(input.deviceId) as Record<string, unknown> | undefined;
  if (!dev) throw new Error('DEVICE_NOT_FOUND');
  if (dev.revoked_at) throw new Error('DEVICE_REVOKED');

  let authorized = false;
  if (input.sessionUserId && String(dev.user_id) === input.sessionUserId) {
    authorized = true;
  } else if (input.deviceKeyHeader) {
    const presentedHash = crypto.createHash('sha256').update(input.deviceKeyHeader.trim()).digest();
    const expectedHash = Buffer.from(String(dev.key_hash), 'hex');
    if (presentedHash.length === expectedHash.length && crypto.timingSafeEqual(presentedHash, expectedHash)) {
      authorized = true;
    }
  }
  if (!authorized) throw new Error('FORBIDDEN');

  const now = new Date().toISOString();
  db.prepare('UPDATE omniverse_iot_devices SET last_value = ?, last_ingested_at = ? WHERE id = ?').run(input.value, now, input.deviceId);
  db.prepare('UPDATE omniverse_digital_twins SET updated_at = ? WHERE id = ?').run(now, String(dev.twin_id));

  recordTimeMachineEvent(String(dev.user_id), 'iot', `Ingested live reading from "${String(dev.device_name)}"`, `${String(dev.sensor_key)} = ${input.value}`, {
    deviceId: input.deviceId,
    twinId: String(dev.twin_id),
    value: input.value,
  });
  return { ok: true, deviceId: input.deviceId, value: input.value, provenance: 'live_ingested', timestamp: now };
}

export function revokeIotDevice(userId: string, deviceId: string) {
  const dev = db.prepare('SELECT id, user_id, device_name FROM omniverse_iot_devices WHERE id = ?').get(deviceId) as { id: string; user_id: string; device_name: string } | undefined;
  if (!dev) throw new Error('DEVICE_NOT_FOUND');
  if (dev.user_id !== userId) throw new Error('FORBIDDEN');

  const now = new Date().toISOString();
  db.prepare('UPDATE omniverse_iot_devices SET revoked_at = ? WHERE id = ?').run(now, deviceId);
  logAudit(userId, 'iot.device_revoke', 'omniverse_iot_device', deviceId, {});
  recordTimeMachineEvent(userId, 'iot', `Revoked IoT device "${dev.device_name}"`, 'Device credentials invalidated.', { deviceId });
  return { ok: true, revokedAt: now };
}

// --- Custom Agents & Agent Arena ---
export function listCustomAgents(userId: string) {
  const rows = db.prepare('SELECT * FROM omniverse_custom_agents WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    role: String(r.role),
    goal: String(r.goal),
    allowedTools: safeJson<string[]>(r.allowed_tools_json, []),
    maxSteps: Number(r.max_steps || 5),
    strictGrounding: Boolean(r.strict_grounding),
    updatedAt: String(r.updated_at),
  }));
}

export function createCustomAgent(input: {
  userId: string;
  name: string;
  role: string;
  goal: string;
  allowedTools: string[];
  maxSteps: number;
  strictGrounding: boolean;
}) {
  const id = `ag-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const maxSteps = Math.max(1, Math.min(12, Math.round(input.maxSteps || 5)));
  db.prepare(`
    INSERT INTO omniverse_custom_agents (id, user_id, name, role, goal, allowed_tools_json, max_steps, strict_grounding, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.userId,
    input.name.trim(),
    input.role.trim(),
    input.goal.trim(),
    JSON.stringify(input.allowedTools.slice(0, 8)),
    maxSteps,
    input.strictGrounding ? 1 : 0,
    now,
    now,
  );
  recordTimeMachineEvent(input.userId, 'agent', `Registered custom agent "${input.name}"`, input.role, { agentId: id });
  return { id, name: input.name.trim(), role: input.role.trim(), goal: input.goal.trim(), allowedTools: input.allowedTools, maxSteps, strictGrounding: input.strictGrounding, updatedAt: now };
}

export function executeAndSaveAgentArena(userId: string, taskPrompt: string) {
  const custom = listCustomAgents(userId);
  const pool: CustomAgentDefinition[] =
    custom.length >= 2
      ? custom
      : [
          ...custom,
          { id: 'builtin-rigorous', name: 'Evidence Auditor (Strict)', role: 'Critic', goal: 'Cite verified bounds and evidence', allowedTools: ['proof_checker', 'observatory'], maxSteps: 5, strictGrounding: true },
          { id: 'builtin-rapid', name: 'Rapid Synthesizer', role: 'Responder', goal: 'Minimize latency', allowedTools: ['search'], maxSteps: 2, strictGrounding: false },
        ];
  const report = runAgentArenaBenchmark(taskPrompt, pool);
  const id = `arena-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO omniverse_arena_runs (id, user_id, task_prompt, report_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    userId,
    taskPrompt.trim(),
    JSON.stringify(report),
    now,
  );
  recordTimeMachineEvent(userId, 'arena', 'Ran Agent Arena benchmark', `${report.scores.length} agents compared`, { runId: id });
  return { id, report, createdAt: now };
}

export function listAgentArenaRuns(userId: string) {
  const rows = db.prepare('SELECT * FROM omniverse_arena_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    taskPrompt: String(r.task_prompt),
    report: safeJson(r.report_json, {}),
    createdAt: String(r.created_at),
  }));
}

// --- Visual Workflows ---
export function listVisualWorkflows(userId: string) {
  const rows = db.prepare('SELECT * FROM omniverse_workflows WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    version: Number(r.version || 1),
    graph: safeJson<VisualProgramGraph>(r.graph_json, createSampleVisualWorkflow()),
    lastRun: safeJson(r.last_run_json, null),
    updatedAt: String(r.updated_at),
  }));
}

export function saveAndExecuteWorkflow(userId: string, graph: VisualProgramGraph) {
  const exec = executeVisualWorkflowStepwise(graph);
  if (!exec.valid) {
    throw new Error(`WORKFLOW_INVALID:${exec.errors.join(' ')}`);
  }
  const id = `wf-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO omniverse_workflows (id, user_id, name, version, graph_json, last_run_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, graph.name || 'Untitled Pipeline', graph.version || 1, JSON.stringify(graph), JSON.stringify(exec), now, now);

  recordTimeMachineEvent(userId, 'workflow', `Executed visual program "${graph.name}"`, `${exec.trace.length} steps traced`, { workflowId: id });
  return { id, name: graph.name, graph, lastRun: exec, updatedAt: now };
}

// --- Spatial Academy Collaborative Rooms ---
export function createSpatialRoom(input: { userId: string; userName: string; title: string; worldId?: string; isPrivate?: boolean }) {
  const id = `spr-${crypto.randomUUID().slice(0, 12)}`;
  const roomCode = `SP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const participants = [{ userId: input.userId, name: input.userName, role: 'instructor', joinedAt: now }];

  db.prepare(`
    INSERT INTO omniverse_spatial_rooms (id, room_code, host_user_id, host_name, title, world_id, is_private, instructor_locked, recording_enabled, participants_json, objects_json, annotations_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, '[]', '[]', ?, ?)
  `).run(id, roomCode, input.userId, input.userName, input.title.trim(), input.worldId || null, input.isPrivate === false ? 0 : 1, JSON.stringify(participants), now, now);

  recordTimeMachineEvent(input.userId, 'spatial_room', `Created Spatial Academy room "${input.title}"`, `Join code: ${roomCode}`, { roomCode });
  return getSpatialRoomByCode(roomCode);
}

export function listSpatialRooms(userId: string) {
  const rows = db
    .prepare('SELECT * FROM omniverse_spatial_rooms WHERE is_private = 0 OR host_user_id = ? ORDER BY updated_at DESC LIMIT 20')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(mapSpatialRoomRow);
}

function mapSpatialRoomRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    roomCode: String(r.room_code),
    hostUserId: String(r.host_user_id),
    hostName: String(r.host_name),
    title: String(r.title),
    worldId: r.world_id ? String(r.world_id) : null,
    isPrivate: Boolean(r.is_private),
    instructorLocked: Boolean(r.instructor_locked),
    recordingEnabled: Boolean(r.recording_enabled),
    participants: safeJson<Array<{ userId: string; name: string; role: string; joinedAt: string }>>(r.participants_json, []),
    objects: safeJson<Array<{ id: string; label: string; x: number; y: number; z: number; author: string }>>(r.objects_json, []),
    annotations: safeJson<Array<{ id: string; text: string; author: string; createdAt: string }>>(r.annotations_json, []),
    updatedAt: String(r.updated_at),
  };
}

export function getSpatialRoomByCode(code: string) {
  const row = db.prepare('SELECT * FROM omniverse_spatial_rooms WHERE room_code = ?').get(code.trim().toUpperCase()) as Record<string, unknown> | undefined;
  return row ? mapSpatialRoomRow(row) : null;
}

export function mutateSpatialRoom(input: {
  roomCode: string;
  userId: string;
  userName: string;
  action: 'join' | 'add_annotation' | 'add_object' | 'toggle_lock' | 'toggle_recording';
  annotationText?: string;
  objectSpec?: { label: string; x?: number; y?: number; z?: number };
}) {
  const room = getSpatialRoomByCode(input.roomCode);
  if (!room) throw new Error('ROOM_NOT_FOUND');

  const isHost = room.hostUserId === input.userId;
  const now = new Date().toISOString();
  let participants = [...room.participants];
  let objects = [...room.objects];
  let annotations = [...room.annotations];
  let locked = room.instructorLocked;
  let recording = room.recordingEnabled;

  if (input.action === 'join') {
    if (!participants.some((p) => p.userId === input.userId)) {
      participants.push({ userId: input.userId, name: input.userName, role: isHost ? 'instructor' : 'learner', joinedAt: now });
    }
  } else if (input.action === 'toggle_lock') {
    if (!isHost) throw new Error('HOST_ONLY');
    locked = !locked;
  } else if (input.action === 'toggle_recording') {
    if (!isHost) throw new Error('HOST_ONLY');
    recording = !recording;
  } else if (input.action === 'add_annotation') {
    if (locked && !isHost) throw new Error('ROOM_LOCKED');
    const txt = String(input.annotationText || '').trim().slice(0, 240);
    if (!txt) throw new Error('INVALID_ANNOTATION');
    annotations = [...annotations.slice(-24), { id: `ann-${crypto.randomUUID().slice(0, 8)}`, text: txt, author: input.userName, createdAt: now }];
  } else if (input.action === 'add_object') {
    if (locked && !isHost) throw new Error('ROOM_LOCKED');
    const label = String(input.objectSpec?.label || '').trim().slice(0, 60) || 'Shared Marker';
    objects = [
      ...objects.slice(-24),
      {
        id: `sobj-${crypto.randomUUID().slice(0, 8)}`,
        label,
        x: Number(input.objectSpec?.x ?? 0),
        y: Number(input.objectSpec?.y ?? 1),
        z: Number(input.objectSpec?.z ?? 0),
        author: input.userName,
      },
    ];
  }

  db.prepare(`
    UPDATE omniverse_spatial_rooms
    SET instructor_locked = ?, recording_enabled = ?, participants_json = ?, objects_json = ?, annotations_json = ?, updated_at = ?
    WHERE id = ?
  `).run(locked ? 1 : 0, recording ? 1 : 0, JSON.stringify(participants), JSON.stringify(objects), JSON.stringify(annotations), now, room.id);

  return getSpatialRoomByCode(room.roomCode);
}

// --- Genesis Software Factory ---
export function listGenesisProjects(userId: string) {
  const rows = db.prepare('SELECT * FROM omniverse_genesis_projects WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    goal: String(r.goal),
    kind: String(r.kind),
    stage: String(r.stage),
    version: Number(r.version || 1),
    spec: safeJson<GenesisArtifactSpec>(r.spec_json, {} as GenesisArtifactSpec),
    approved: Boolean(r.approved),
    published: Boolean(r.published),
    updatedAt: String(r.updated_at),
  }));
}

export function createGenesisProject(input: {
  userId: string;
  title: string;
  goal: string;
  kind?: GenesisArtifactSpec['kind'];
}) {
  const id = `gen-${crypto.randomUUID().slice(0, 12)}`;
  const spec = buildGenesisExperience({ id, title: input.title, goal: input.goal, kind: input.kind });
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO omniverse_genesis_projects (id, user_id, title, goal, kind, stage, version, versions_json, spec_json, approved, published, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, '[]', ?, 0, 0, ?, ?)
  `).run(id, input.userId, spec.title, spec.goal, spec.kind, spec.stage, JSON.stringify(spec), now, now);

  recordTimeMachineEvent(input.userId, 'genesis', `Generated "${spec.title}"`, `Stage: ${spec.stage}`, { projectId: id });
  return { id, title: spec.title, goal: spec.goal, kind: spec.kind, stage: spec.stage, version: 1, spec, approved: false, published: false, updatedAt: now };
}

export function approveAndPublishGenesisProject(userId: string, projectId: string, explicitApproval: boolean) {
  const row = db.prepare('SELECT * FROM omniverse_genesis_projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('GENESIS_NOT_FOUND');
  if (String(row.user_id) !== userId) throw new Error('FORBIDDEN');

  const spec = safeJson<GenesisArtifactSpec>(row.spec_json, {} as GenesisArtifactSpec);
  const res = promoteGenesisToPublished(spec, explicitApproval);
  if (!res.ok) {
    throw new Error(`APPROVAL_REQUIRED:${res.error}`);
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE omniverse_genesis_projects SET stage = ?, spec_json = ?, approved = 1, published = 1, updated_at = ? WHERE id = ?').run(
    res.spec.stage,
    JSON.stringify(res.spec),
    now,
    projectId,
  );
  recordTimeMachineEvent(userId, 'genesis', `Published "${spec.title}"`, 'Explicit approval confirmed', { projectId });
  logAudit(userId, 'omniverse.genesis_publish', 'omniverse_genesis', projectId, {});
  return { id: projectId, spec: res.spec, approved: true, published: true, updatedAt: now };
}

// --- Time Machine, QA & Creator Marketplace ---
export function listTimeMachineEvents(userId: string) {
  const rows = db
    .prepare('SELECT id, category, title, detail, payload_json, created_at FROM omniverse_time_machine_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    category: String(r.category),
    title: String(r.title),
    detail: String(r.detail || ''),
    timestamp: String(r.created_at),
  }));
}

export function runUserQaSelfAudit(userId: string, performanceProfile: string) {
  const worldsCount = (db.prepare('SELECT COUNT(*) as c FROM omniverse_worlds WHERE user_id = ?').get(userId) as { c: number }).c;
  const twinsWithLiveData = (db.prepare('SELECT COUNT(*) as c FROM omniverse_iot_devices WHERE user_id = ? AND revoked_at IS NULL AND last_value IS NOT NULL').get(userId) as { c: number }).c;
  const unapprovedGenesisCount = (db.prepare('SELECT COUNT(*) as c FROM omniverse_genesis_projects WHERE user_id = ? AND approved = 0').get(userId) as { c: number }).c;

  return runDeterministicQaChecks({
    worldsCount,
    twinsWithLiveData,
    unapprovedGenesisCount,
    performanceProfile,
  });
}

export function listMarketplaceTemplates(category?: string) {
  const cleanCat = category && ['scene', 'character', 'agent', 'workflow', 'mission'].includes(category) ? category : null;
  const rows = cleanCat
    ? (db.prepare('SELECT * FROM omniverse_marketplace_templates WHERE is_public = 1 AND category = ? ORDER BY clones_count DESC, created_at DESC').all(cleanCat) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM omniverse_marketplace_templates WHERE is_public = 1 ORDER BY clones_count DESC, created_at DESC').all() as Array<Record<string, unknown>>);

  return rows.map((r) => {
    const ratingCount = Number(r.rating_count || 0);
    const avgRating = ratingCount > 0 ? Math.round((Number(r.rating_sum || 0) / ratingCount) * 10) / 10 : 5.0;
    return {
      id: String(r.id),
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      category: String(r.category),
      title: String(r.title),
      description: String(r.description),
      license: String(r.license),
      payload: safeJson(r.payload_json, {}),
      clonesCount: Number(r.clones_count || 0),
      avgRating,
      ratingCount,
      createdAt: String(r.created_at),
    };
  });
}

export function publishMarketplaceTemplate(input: {
  userId: string;
  userName: string;
  category: 'scene' | 'character' | 'agent' | 'workflow' | 'mission';
  title: string;
  description: string;
  license?: string;
  payload: unknown;
}) {
  const id = `mkt-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO omniverse_marketplace_templates (
      id, author_id, author_name, category, title, description, license, payload_json,
      clones_count, rating_sum, rating_count, is_public, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 5, 1, 1, ?, ?)
  `).run(
    id,
    input.userId,
    input.userName,
    input.category,
    input.title.trim().slice(0, 120),
    input.description.trim().slice(0, 320),
    input.license?.trim() || 'CC-BY-4.0',
    JSON.stringify(input.payload || {}),
    now,
    now,
  );
  recordTimeMachineEvent(input.userId, 'marketplace', `Published template "${input.title}"`, `License: ${input.license || 'CC-BY-4.0'}`, { templateId: id });
  return { id, title: input.title.trim(), category: input.category, license: input.license || 'CC-BY-4.0' };
}

export function cloneMarketplaceTemplate(userId: string, templateId: string) {
  const tpl = db.prepare('SELECT * FROM omniverse_marketplace_templates WHERE id = ? AND is_public = 1').get(templateId) as Record<string, unknown> | undefined;
  if (!tpl) throw new Error('TEMPLATE_NOT_FOUND');

  const payload = safeJson<Record<string, unknown>>(tpl.payload_json, {});
  const cat = String(tpl.category);
  let clonedEntity: unknown = null;

  if (cat === 'scene') {
    clonedEntity = saveOrUpdateWorld({
      userId,
      title: `${String(tpl.title)} (Cloned)`,
      prompt: String(payload.prompt || tpl.description),
      presetId: payload.presetId as WorldDomainPresetId | undefined,
    });
  } else if (cat === 'agent') {
    clonedEntity = createCustomAgent({
      userId,
      name: `${String(payload.name || tpl.title)} (Clone)`,
      role: String(payload.role || 'Assistant Agent'),
      goal: String(payload.goal || tpl.description),
      allowedTools: Array.isArray(payload.allowedTools) ? payload.allowedTools.map(String) : ['proof_checker'],
      maxSteps: Number(payload.maxSteps || 5),
      strictGrounding: payload.strictGrounding !== false,
    });
  } else if (cat === 'workflow') {
    const sample = createSampleVisualWorkflow();
    sample.name = `${String(tpl.title)} (Clone)`;
    clonedEntity = saveAndExecuteWorkflow(userId, sample);
  } else {
    clonedEntity = { note: `Cloned ${cat} template "${String(tpl.title)}" into workspace.`, payload };
  }

  db.prepare('UPDATE omniverse_marketplace_templates SET clones_count = clones_count + 1 WHERE id = ?').run(templateId);
  recordTimeMachineEvent(userId, 'marketplace', `Cloned "${String(tpl.title)}"`, `Category: ${cat}`, { templateId });
  return { templateId, category: cat, clonedEntity };
}
