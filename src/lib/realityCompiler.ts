import type {
  OmniverseWorldObject,
  OmniverseWorldRelation,
  OmniverseWorldSchema,
  WorldDomainPresetId,
  WorldObjectVisual,
} from './omniverseWorldEngine';

export interface RealityCompileDiagnostic {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface RealityCompileStats {
  objectCount: number;
  relationCount: number;
  boundingRadius: number;
  estimatedDrawCalls: number;
  sanitizedFields: number;
}

export interface RealityCompileResult {
  ok: boolean;
  compiledWorld: OmniverseWorldSchema | null;
  diagnostics: RealityCompileDiagnostic[];
  stats: RealityCompileStats;
}

const VALID_PRESETS = new Set<WorldDomainPresetId>([
  'os_kernel',
  'cyber_topology',
  'cpu_pipeline',
  'physics_sandbox',
]);
const VALID_SHAPES = new Set<WorldObjectVisual['shape']>([
  'box',
  'sphere',
  'cylinder',
  'torus',
  'octahedron',
]);
const VALID_MATERIALS = new Set<WorldObjectVisual['materialPreset']>([
  'metallic',
  'matte',
  'glass',
  'emissive',
]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const UNSAFE_PAYLOAD_RE = /<script|eval\s*\(|new\s+Function|javascript:|on(?:error|load|click)\s*=/i;

const MAX_JSON_BYTES = 120_000;
const MAX_OBJECTS = 64;
const MAX_RELATIONS = 128;

function isFiniteTuple3(val: unknown): val is [number, number, number] {
  return (
    Array.isArray(val) &&
    val.length === 3 &&
    val.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

function clampNumber(value: number, min: number, max: number): { value: number; clamped: boolean } {
  if (!Number.isFinite(value)) return { value: min, clamped: true };
  if (value < min) return { value: min, clamped: true };
  if (value > max) return { value: max, clamped: true };
  return { value: Number(value.toFixed(4)), clamped: false };
}

function normalizeRecordPrimitives(
  raw: unknown,
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>).slice(0, 24)) {
    if (typeof val === 'string') {
      out[key] = val.slice(0, 200);
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      out[key] = val;
    } else if (typeof val === 'boolean') {
      out[key] = val;
    }
  }
  return out;
}

function detectParentCycle(objects: OmniverseWorldObject[]): string | null {
  const byId = new Map(objects.map((o) => [o.id, o]));
  for (const obj of objects) {
    const visited = new Set<string>([obj.id]);
    let curParent = obj.parentId;
    while (curParent) {
      if (visited.has(curParent)) {
        return `Cyclic parentId hierarchy detected involving "${curParent}".`;
      }
      visited.add(curParent);
      const next = byId.get(curParent);
      curParent = next ? next.parentId : null;
    }
  }
  return null;
}

export function compileRealityScene(rawInput: unknown): RealityCompileResult {
  const diagnostics: RealityCompileDiagnostic[] = [];
  let sanitizedFields = 0;

  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > MAX_JSON_BYTES) {
      return {
        ok: false,
        compiledWorld: null,
        diagnostics: [
          {
            severity: 'error',
            path: '$',
            message: `Scene JSON exceeds maximum allowed size (${MAX_JSON_BYTES} characters).`,
          },
        ],
        stats: { objectCount: 0, relationCount: 0, boundingRadius: 0, estimatedDrawCalls: 0, sanitizedFields: 0 },
      };
    }
    try {
      parsed = JSON.parse(rawInput);
    } catch (err) {
      return {
        ok: false,
        compiledWorld: null,
        diagnostics: [
          {
            severity: 'error',
            path: '$',
            message: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse failure'}.`,
          },
        ],
        stats: { objectCount: 0, relationCount: 0, boundingRadius: 0, estimatedDrawCalls: 0, sanitizedFields: 0 },
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      compiledWorld: null,
      diagnostics: [{ severity: 'error', path: '$', message: 'Scene configuration must be a JSON object.' }],
      stats: { objectCount: 0, relationCount: 0, boundingRadius: 0, estimatedDrawCalls: 0, sanitizedFields: 0 },
    };
  }

  const rawText = JSON.stringify(parsed);
  if (UNSAFE_PAYLOAD_RE.test(rawText)) {
    diagnostics.push({
      severity: 'error',
      path: '$',
      message: 'Rejected executable script or unsafe URI pattern inside scene configuration.',
    });
  }

  const w = parsed as Record<string, unknown>;
  if (w.schemaVersion !== '1.0') {
    diagnostics.push({
      severity: 'error',
      path: 'schemaVersion',
      message: 'Unsupported or missing schemaVersion (expected "1.0").',
    });
  }

  const title = typeof w.title === 'string' ? w.title.trim().slice(0, 120) : '';
  if (!title) {
    diagnostics.push({ severity: 'error', path: 'title', message: 'Scene title is required.' });
  }

  const domain = typeof w.domain === 'string' && w.domain.trim() ? w.domain.trim().slice(0, 80) : 'Custom Reality';
  if (typeof w.domain !== 'string' || !w.domain.trim()) {
    sanitizedFields += 1;
    diagnostics.push({
      severity: 'warning',
      path: 'domain',
      message: 'Missing domain label; defaulted to "Custom Reality".',
    });
  }

  const presetId: WorldDomainPresetId = VALID_PRESETS.has(w.presetId as WorldDomainPresetId)
    ? (w.presetId as WorldDomainPresetId)
    : 'physics_sandbox';
  if (!VALID_PRESETS.has(w.presetId as WorldDomainPresetId)) {
    sanitizedFields += 1;
  }

  // Environment validation
  const envRaw = (w.environment && typeof w.environment === 'object' ? w.environment : {}) as Record<string, unknown>;
  const bgHex =
    typeof envRaw.backgroundHex === 'string' && HEX_COLOR_RE.test(envRaw.backgroundHex)
      ? envRaw.backgroundHex
      : '#060B16';
  if (envRaw.backgroundHex !== undefined && !HEX_COLOR_RE.test(String(envRaw.backgroundHex))) {
    diagnostics.push({
      severity: 'error',
      path: 'environment.backgroundHex',
      message: 'environment.backgroundHex must be a 6-digit hex color (e.g. "#060B16").',
    });
  }

  const ambClamp = clampNumber(
    typeof envRaw.ambientIntensity === 'number' ? envRaw.ambientIntensity : 0.75,
    0,
    3,
  );
  const keyClamp = clampNumber(
    typeof envRaw.keyLightIntensity === 'number' ? envRaw.keyLightIntensity : 1.35,
    0,
    5,
  );
  const fogClamp = clampNumber(
    typeof envRaw.fogDensity === 'number' ? envRaw.fogDensity : 0.016,
    0,
    0.2,
  );
  if (ambClamp.clamped || keyClamp.clamped || fogClamp.clamped) {
    sanitizedFields += 1;
    diagnostics.push({
      severity: 'warning',
      path: 'environment',
      message: 'Clamped lighting or fog parameters to safe physical rendering ranges.',
    });
  }

  // Camera validation
  const camRaw = (w.camera && typeof w.camera === 'object' ? w.camera : {}) as Record<string, unknown>;
  let camPos: [number, number, number] = [0, 5.4, 10.6];
  let camTarget: [number, number, number] = [0, 0.4, 0];
  if (camRaw.position !== undefined) {
    if (!isFiniteTuple3(camRaw.position)) {
      diagnostics.push({
        severity: 'error',
        path: 'camera.position',
        message: 'camera.position must be a finite [x, y, z] numeric tuple.',
      });
    } else {
      camPos = [
        clampNumber(camRaw.position[0], -200, 200).value,
        clampNumber(camRaw.position[1], -200, 200).value,
        clampNumber(camRaw.position[2], -200, 200).value,
      ];
    }
  }
  if (camRaw.target !== undefined) {
    if (!isFiniteTuple3(camRaw.target)) {
      diagnostics.push({
        severity: 'error',
        path: 'camera.target',
        message: 'camera.target must be a finite [x, y, z] numeric tuple.',
      });
    } else {
      camTarget = [
        clampNumber(camRaw.target[0], -200, 200).value,
        clampNumber(camRaw.target[1], -200, 200).value,
        clampNumber(camRaw.target[2], -200, 200).value,
      ];
    }
  }
  if (
    camPos[0] === camTarget[0] &&
    camPos[1] === camTarget[1] &&
    camPos[2] === camTarget[2]
  ) {
    diagnostics.push({
      severity: 'error',
      path: 'camera',
      message: 'camera.position and camera.target cannot be identical.',
    });
  }

  // Objects validation
  if (!Array.isArray(w.objects) || w.objects.length === 0) {
    diagnostics.push({
      severity: 'error',
      path: 'objects',
      message: 'objects must be a non-empty array with at least 1 3D entity.',
    });
  } else if (w.objects.length > MAX_OBJECTS) {
    diagnostics.push({
      severity: 'error',
      path: 'objects',
      message: `objects exceeds maximum budget of ${MAX_OBJECTS} entities.`,
    });
  }

  const compiledObjects: OmniverseWorldObject[] = [];
  const seenIds = new Set<string>();
  let maxRadius = 0;

  if (Array.isArray(w.objects)) {
    w.objects.slice(0, MAX_OBJECTS).forEach((rawObj, idx) => {
      const basePath = `objects[${idx}]`;
      if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
        diagnostics.push({ severity: 'error', path: basePath, message: 'Object entry must be a JSON object.' });
        return;
      }
      const o = rawObj as Record<string, unknown>;
      const id = typeof o.id === 'string' ? o.id.trim().slice(0, 64) : '';
      const name = typeof o.name === 'string' ? o.name.trim().slice(0, 100) : '';
      if (!id) {
        diagnostics.push({ severity: 'error', path: `${basePath}.id`, message: 'Object id is required.' });
      } else if (seenIds.has(id)) {
        diagnostics.push({ severity: 'error', path: `${basePath}.id`, message: `Duplicate object id "${id}".` });
      } else {
        seenIds.add(id);
      }
      if (!name) {
        diagnostics.push({ severity: 'error', path: `${basePath}.name`, message: 'Object name is required.' });
      }

      const vis = (o.visual && typeof o.visual === 'object' ? o.visual : null) as Record<string, unknown> | null;
      if (!vis) {
        diagnostics.push({ severity: 'error', path: `${basePath}.visual`, message: 'Object visual configuration is required.' });
        return;
      }
      const shape = vis.shape as WorldObjectVisual['shape'];
      if (!VALID_SHAPES.has(shape)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.visual.shape`,
          message: 'visual.shape must be one of box, sphere, cylinder, torus, octahedron.',
        });
      }
      const materialPreset = vis.materialPreset as WorldObjectVisual['materialPreset'];
      if (!VALID_MATERIALS.has(materialPreset)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.visual.materialPreset`,
          message: 'visual.materialPreset must be one of metallic, matte, glass, emissive.',
        });
      }
      const color = typeof vis.color === 'string' && HEX_COLOR_RE.test(vis.color) ? vis.color : '';
      if (!color) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.visual.color`,
          message: 'visual.color must be a valid 6-digit hex string (e.g. "#38BDF8").',
        });
      }

      let position: [number, number, number] = [0, 0.8, 0];
      if (!isFiniteTuple3(vis.position)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.visual.position`,
          message: 'visual.position must be a finite [x, y, z] tuple.',
        });
      } else {
        position = [
          clampNumber(vis.position[0], -100, 100).value,
          clampNumber(vis.position[1], -100, 100).value,
          clampNumber(vis.position[2], -100, 100).value,
        ];
        maxRadius = Math.max(
          maxRadius,
          Math.hypot(position[0], position[1], position[2]),
        );
      }

      let scale: [number, number, number] = [1, 1, 1];
      if (vis.scale !== undefined) {
        if (!isFiniteTuple3(vis.scale)) {
          diagnostics.push({
            severity: 'error',
            path: `${basePath}.visual.scale`,
            message: 'visual.scale must be a finite [sx, sy, sz] tuple.',
          });
        } else {
          const sx = clampNumber(vis.scale[0], 0.05, 20);
          const sy = clampNumber(vis.scale[1], 0.05, 20);
          const sz = clampNumber(vis.scale[2], 0.05, 20);
          if (sx.clamped || sy.clamped || sz.clamped) {
            sanitizedFields += 1;
            diagnostics.push({
              severity: 'warning',
              path: `${basePath}.visual.scale`,
              message: 'Clamped object scale to safe bounds [0.05, 20].',
            });
          }
          scale = [sx.value, sy.value, sz.value];
        }
      }

      let rotation: [number, number, number] = [0, 0, 0];
      if (vis.rotation !== undefined) {
        if (!isFiniteTuple3(vis.rotation)) {
          diagnostics.push({
            severity: 'error',
            path: `${basePath}.visual.rotation`,
            message: 'visual.rotation must be a finite [rx, ry, rz] tuple.',
          });
        } else {
          rotation = [vis.rotation[0], vis.rotation[1], vis.rotation[2]];
        }
      }

      const interactionRules = Array.isArray(o.interactionRules)
        ? o.interactionRules
            .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
            .slice(0, 12)
            .map((r, rIdx) => ({
              actionId: typeof r.actionId === 'string' && r.actionId.trim() ? r.actionId.trim().slice(0, 48) : `action_${rIdx}`,
              label: typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 80) : 'Trigger Action',
              effectSummary: typeof r.effectSummary === 'string' ? r.effectSummary.slice(0, 240) : '',
              statePatch: normalizeRecordPrimitives(r.statePatch),
            }))
        : [];

      compiledObjects.push({
        id,
        name,
        type: typeof o.type === 'string' && o.type.trim() ? o.type.trim().slice(0, 60) : 'entity',
        parentId: typeof o.parentId === 'string' && o.parentId.trim() ? o.parentId.trim() : null,
        groupId: typeof o.groupId === 'string' && o.groupId.trim() ? o.groupId.trim() : null,
        properties: normalizeRecordPrimitives(o.properties),
        educationalExplanation:
          typeof o.educationalExplanation === 'string'
            ? o.educationalExplanation.slice(0, 600)
            : 'Compiled declarative 3D learning node.',
        interactionRules,
        relatedConcepts: Array.isArray(o.relatedConcepts)
          ? o.relatedConcepts.filter((c): c is string => typeof c === 'string').slice(0, 8)
          : [],
        visual: {
          shape: VALID_SHAPES.has(shape) ? shape : 'box',
          materialPreset: VALID_MATERIALS.has(materialPreset) ? materialPreset : 'metallic',
          color: color || '#38BDF8',
          position,
          scale,
          rotation,
        },
        state: normalizeRecordPrimitives(o.state),
        learningObjective:
          typeof o.learningObjective === 'string' && o.learningObjective.trim()
            ? o.learningObjective.slice(0, 280)
            : `Inspect ${name || 'object'} interactions in 3D space.`,
      });
    });
  }

  // Referential parent checks & cycle detection
  for (const obj of compiledObjects) {
    if (obj.parentId && !seenIds.has(obj.parentId)) {
      diagnostics.push({
        severity: 'error',
        path: `objects[${obj.id}].parentId`,
        message: `parentId "${obj.parentId}" does not exist in objects.`,
      });
    }
  }
  const cycleMsg = detectParentCycle(compiledObjects);
  if (cycleMsg) {
    diagnostics.push({ severity: 'error', path: 'objects', message: cycleMsg });
  }

  // Relations validation
  const compiledRelations: OmniverseWorldRelation[] = [];
  if (w.relations !== undefined && !Array.isArray(w.relations)) {
    diagnostics.push({ severity: 'error', path: 'relations', message: 'relations must be an array when provided.' });
  } else if (Array.isArray(w.relations)) {
    if (w.relations.length > MAX_RELATIONS) {
      diagnostics.push({
        severity: 'error',
        path: 'relations',
        message: `relations exceeds maximum budget of ${MAX_RELATIONS}.`,
      });
    }
    w.relations.slice(0, MAX_RELATIONS).forEach((rawRel, idx) => {
      const rPath = `relations[${idx}]`;
      if (!rawRel || typeof rawRel !== 'object' || Array.isArray(rawRel)) {
        diagnostics.push({ severity: 'error', path: rPath, message: 'Relation entry must be an object.' });
        return;
      }
      const r = rawRel as Record<string, unknown>;
      const fromId = typeof r.fromId === 'string' ? r.fromId.trim() : '';
      const toId = typeof r.toId === 'string' ? r.toId.trim() : '';
      if (!fromId || !seenIds.has(fromId)) {
        diagnostics.push({
          severity: 'error',
          path: `${rPath}.fromId`,
          message: `fromId "${fromId}" does not reference a valid object id.`,
        });
      }
      if (!toId || !seenIds.has(toId)) {
        diagnostics.push({
          severity: 'error',
          path: `${rPath}.toId`,
          message: `toId "${toId}" does not reference a valid object id.`,
        });
      }
      if (fromId && toId && fromId === toId) {
        diagnostics.push({
          severity: 'warning',
          path: rPath,
          message: `Self-referential relation on "${fromId}" skipped cleanly in tube routing.`,
        });
      }
      const relColor = typeof r.color === 'string' && HEX_COLOR_RE.test(r.color) ? r.color : '#38BDF8';
      compiledRelations.push({
        id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : `rel-${idx}`,
        fromId,
        toId,
        label: typeof r.label === 'string' ? r.label.slice(0, 80) : 'links',
        direction: r.direction === 'bidirectional' ? 'bidirectional' : 'unidirectional',
        color: relColor,
      });
    });
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  const estimatedDrawCalls = compiledObjects.length * 3 + compiledRelations.length + 2;

  if (hasErrors) {
    return {
      ok: false,
      compiledWorld: null,
      diagnostics,
      stats: {
        objectCount: compiledObjects.length,
        relationCount: compiledRelations.length,
        boundingRadius: Number(maxRadius.toFixed(2)),
        estimatedDrawCalls,
        sanitizedFields,
      },
    };
  }

  const compiledWorld: OmniverseWorldSchema = {
    schemaVersion: '1.0',
    presetId,
    title,
    domain,
    prompt: typeof w.prompt === 'string' && w.prompt.trim() ? w.prompt.trim().slice(0, 400) : title,
    environment: {
      backgroundHex: bgHex,
      gridVisible: typeof envRaw.gridVisible === 'boolean' ? envRaw.gridVisible : true,
      ambientIntensity: ambClamp.value,
      keyLightIntensity: keyClamp.value,
      fogDensity: fogClamp.value,
    },
    camera: {
      position: camPos,
      target: camTarget,
    },
    objects: compiledObjects,
    relations: compiledRelations,
    simulationAssumptions: Array.isArray(w.simulationAssumptions)
      ? w.simulationAssumptions.filter((s): s is string => typeof s === 'string').slice(0, 10)
      : ['Compiled and verified by RealityCompiler schema v1.0.'],
  };

  return {
    ok: true,
    compiledWorld,
    diagnostics,
    stats: {
      objectCount: compiledWorld.objects.length,
      relationCount: compiledWorld.relations.length,
      boundingRadius: Number(maxRadius.toFixed(2)),
      estimatedDrawCalls,
      sanitizedFields,
    },
  };
}

export function serializeWorldToRealityJson(world: OmniverseWorldSchema): string {
  return JSON.stringify(world, null, 2);
}

export const SAMPLE_REALITY_COMPILER_JSON = JSON.stringify(
  {
    schemaVersion: '1.0',
    presetId: 'cyber_topology',
    title: 'Compiled Distributed Consensus Ring',
    domain: 'Distributed Systems',
    prompt: 'Compile a 3D Raft leader-follower consensus cluster',
    environment: {
      backgroundHex: '#060B16',
      gridVisible: true,
      ambientIntensity: 0.78,
      keyLightIntensity: 1.4,
      fogDensity: 0.015,
    },
    camera: { position: [0, 5.2, 10.2], target: [0, 0.6, 0] },
    objects: [
      {
        id: 'raft-leader',
        name: 'Term-4 Raft Leader',
        type: 'consensus_leader',
        parentId: null,
        groupId: 'quorum',
        properties: { term: 4, commitIndex: 128 },
        educationalExplanation: 'Accepts client log mutations and replicates AppendEntries RPCs to a majority quorum.',
        interactionRules: [
          {
            actionId: 'append_entry',
            label: 'Replicate Log Entry',
            effectSummary: 'Advances commitIndex after majority follower acknowledgment.',
            statePatch: { commitIndex: 129, role: 'Leader' },
          },
        ],
        relatedConcepts: ['Quorum Intersection', 'Heartbeat', 'Log Matching'],
        visual: {
          shape: 'octahedron',
          materialPreset: 'emissive',
          color: '#38BDF8',
          position: [0, 1.1, 0],
          scale: [1.1, 1.1, 1.1],
          rotation: [0, 0.3, 0],
        },
        state: { commitIndex: 128, role: 'Leader' },
        learningObjective: 'Trace how Raft achieves linearizable commits once a majority quorum persists an entry.',
      },
      {
        id: 'raft-f1',
        name: 'Follower Replica A',
        type: 'replica',
        parentId: 'raft-leader',
        groupId: 'quorum',
        properties: { term: 4, synced: true },
        educationalExplanation: 'Appends replicated entries and responds to leader heartbeats before election timeout.',
        interactionRules: [],
        relatedConcepts: ['Election Timeout', 'Follower'],
        visual: {
          shape: 'cylinder',
          materialPreset: 'metallic',
          color: '#10B981',
          position: [-2.8, 0.8, 1.5],
          scale: [0.95, 1.2, 0.95],
          rotation: [0, 0, 0],
        },
        state: { synced: true },
        learningObjective: 'Verify follower log prefix consistency checks.',
      },
      {
        id: 'raft-f2',
        name: 'Follower Replica B',
        type: 'replica',
        parentId: 'raft-leader',
        groupId: 'quorum',
        properties: { term: 4, synced: true },
        educationalExplanation: 'Forms the minimum 3-node majority intersection alongside the leader.',
        interactionRules: [],
        relatedConcepts: ['Majority Quorum', 'Fault Tolerance'],
        visual: {
          shape: 'cylinder',
          materialPreset: 'metallic',
          color: '#A855F7',
          position: [2.8, 0.8, 1.5],
          scale: [0.95, 1.2, 0.95],
          rotation: [0, 0, 0],
        },
        state: { synced: true },
        learningObjective: 'Explain why 3 replicas tolerate 1 node failure cleanly.',
      },
    ],
    relations: [
      { id: 'rr-1', fromId: 'raft-leader', toId: 'raft-f1', label: 'AppendEntries', direction: 'bidirectional', color: '#10B981' },
      { id: 'rr-2', fromId: 'raft-leader', toId: 'raft-f2', label: 'AppendEntries', direction: 'bidirectional', color: '#A855F7' },
    ],
    simulationAssumptions: [
      'Illustrates symmetric Raft quorum replication with bounded network delay.',
    ],
  },
  null,
  2,
);

export const RealityCompiler = {
  compile: compileRealityScene,
  serialize: serializeWorldToRealityJson,
  sampleJson: SAMPLE_REALITY_COMPILER_JSON,
} as const;

