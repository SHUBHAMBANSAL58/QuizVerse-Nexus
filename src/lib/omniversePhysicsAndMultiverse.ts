export interface PhysicsBodySpec {
  id: string;
  label: string;
  massKg: number;
  radius: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  restitution: number;
  color: string;
}

export interface PhysicsSimulationParams {
  gravityMs2: number;
  springStiffness: number;
  springDamping: number;
  fluidDragCoeff: number;
  waveAmplitude: number;
  waveFrequencyHz: number;
  floorY: number;
}

export interface PhysicsSimulationSnapshot {
  step: number;
  timeSec: number;
  bodies: PhysicsBodySpec[];
  totalKineticEnergyJ: number;
  totalMomentumMag: number;
  waveHeightCenter: number;
  collisionCount: number;
  events: string[];
}

export interface MultiverseScenarioBranch {
  id: string;
  parentBranchId: string | null;
  name: string;
  domain: 'physics' | 'distributed_systems' | 'network_routing' | 'algorithm';
  seed: number;
  params: PhysicsSimulationParams;
  initialBodies: PhysicsBodySpec[];
  history: PhysicsSimulationSnapshot[];
  assumptions: string[];
  limitations: string[];
  score: number;
}

export const DEFAULT_PHYSICS_PARAMS: PhysicsSimulationParams = {
  gravityMs2: 9.81,
  springStiffness: 6.5,
  springDamping: 0.35,
  fluidDragCoeff: 0.08,
  waveAmplitude: 0.45,
  waveFrequencyHz: 1.2,
  floorY: 0,
};

export function createDefaultPhysicsBodies(): PhysicsBodySpec[] {
  return [
    {
      id: 'body-alpha',
      label: 'Sphere A (Elastic)',
      massKg: 2.0,
      radius: 0.45,
      x: -2.2,
      y: 3.4,
      z: 0,
      vx: 1.8,
      vy: 0,
      vz: 0,
      restitution: 0.9,
      color: '#38BDF8',
    },
    {
      id: 'body-beta',
      label: 'Sphere B (Heavy)',
      massKg: 4.5,
      radius: 0.55,
      x: 1.4,
      y: 2.6,
      z: 0,
      vx: -1.1,
      vy: 0,
      vz: 0,
      restitution: 0.85,
      color: '#F59E0B',
    },
    {
      id: 'body-spring',
      label: 'Spring Oscillator',
      massKg: 1.5,
      radius: 0.38,
      x: 0,
      y: 2.2,
      z: 1.5,
      vx: 0,
      vy: 0.4,
      vz: 0,
      restitution: 0.75,
      color: '#10B981',
    },
  ];
}

export function stepPhysicsWorld(
  snapshot: PhysicsSimulationSnapshot,
  params: PhysicsSimulationParams,
  dtSec = 0.05,
): PhysicsSimulationSnapshot {
  const dt = Math.max(0.005, Math.min(0.1, dtSec));
  const nextBodies = snapshot.bodies.map((b) => ({ ...b }));
  const events: string[] = [];
  let collisionCount = snapshot.collisionCount;

  // Integrate forces (gravity + fluid quadratic/linear drag + spring anchor on body-spring)
  for (const b of nextBodies) {
    let ay = -params.gravityMs2;
    let ax = 0;
    let az = 0;

    if (b.id === 'body-spring') {
      const anchorY = 2.0;
      const disp = b.y - anchorY;
      ay += (-params.springStiffness * disp - params.springDamping * b.vy) / Math.max(0.1, b.massKg);
    }

    // Fluid drag
    ax -= (params.fluidDragCoeff * b.vx) / Math.max(0.1, b.massKg);
    ay -= (params.fluidDragCoeff * b.vy) / Math.max(0.1, b.massKg);
    az -= (params.fluidDragCoeff * b.vz) / Math.max(0.1, b.massKg);

    b.vx += ax * dt;
    b.vy += ay * dt;
    b.vz += az * dt;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    // Floor bounce
    const minY = params.floorY + b.radius;
    if (b.y < minY) {
      b.y = minY;
      if (b.vy < 0) {
        b.vy = -b.vy * b.restitution;
        collisionCount += 1;
        events.push(`t=${(snapshot.timeSec + dt).toFixed(2)}s: ${b.label} floor rebound`);
      }
    }

    // Bounds containment [-4.5, 4.5]
    if (b.x < -4.5 + b.radius) {
      b.x = -4.5 + b.radius;
      b.vx = Math.abs(b.vx) * b.restitution;
    } else if (b.x > 4.5 - b.radius) {
      b.x = 4.5 - b.radius;
      b.vx = -Math.abs(b.vx) * b.restitution;
    }
  }

  // Pairwise elastic collision resolution
  for (let i = 0; i < nextBodies.length; i++) {
    for (let j = i + 1; j < nextBodies.length; j++) {
      const a = nextBodies[i];
      const b = nextBodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dy, dz);
      const minDist = a.radius + b.radius;
      if (dist > 0 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        a.z -= nz * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;
        b.z += nz * overlap * 0.5;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;
        if (velAlongNormal < 0) {
          const e = Math.min(a.restitution, b.restitution);
          const jImp = (-(1 + e) * velAlongNormal) / (1 / a.massKg + 1 / b.massKg);
          a.vx -= (jImp / a.massKg) * nx;
          a.vy -= (jImp / a.massKg) * ny;
          a.vz -= (jImp / a.massKg) * nz;
          b.vx += (jImp / b.massKg) * nx;
          b.vy += (jImp / b.massKg) * ny;
          b.vz += (jImp / b.massKg) * nz;
          collisionCount += 1;
          events.push(`t=${(snapshot.timeSec + dt).toFixed(2)}s: Collision ${a.label} ↔ ${b.label}`);
        }
      }
    }
  }

  let ke = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (const b of nextBodies) {
    const vSq = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
    ke += 0.5 * b.massKg * vSq;
    px += b.massKg * b.vx;
    py += b.massKg * b.vy;
    pz += b.massKg * b.vz;
  }

  const nextTime = Number((snapshot.timeSec + dt).toFixed(3));
  const waveHeightCenter = Number(
    (params.waveAmplitude * Math.sin(2 * Math.PI * params.waveFrequencyHz * nextTime)).toFixed(3),
  );

  return {
    step: snapshot.step + 1,
    timeSec: nextTime,
    bodies: nextBodies,
    totalKineticEnergyJ: Number(ke.toFixed(2)),
    totalMomentumMag: Number(Math.hypot(px, py, pz).toFixed(2)),
    waveHeightCenter,
    collisionCount,
    events: events.slice(0, 6),
  };
}

export function runDeterministicPhysicsRollout(
  initialBodies: PhysicsBodySpec[],
  params: PhysicsSimulationParams,
  steps = 40,
  dtSec = 0.05,
): PhysicsSimulationSnapshot[] {
  const initial: PhysicsSimulationSnapshot = {
    step: 0,
    timeSec: 0,
    bodies: initialBodies.map((b) => ({ ...b })),
    totalKineticEnergyJ: Number(
      initialBodies.reduce((s, b) => s + 0.5 * b.massKg * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz), 0).toFixed(2),
    ),
    totalMomentumMag: Number(
      Math.hypot(
        initialBodies.reduce((s, b) => s + b.massKg * b.vx, 0),
        initialBodies.reduce((s, b) => s + b.massKg * b.vy, 0),
        initialBodies.reduce((s, b) => s + b.massKg * b.vz, 0),
      ).toFixed(2),
    ),
    waveHeightCenter: 0,
    collisionCount: 0,
    events: ['t=0.00s: Deterministic simulation seeded'],
  };
  const frames: PhysicsSimulationSnapshot[] = [initial];
  let cur = initial;
  for (let i = 0; i < Math.min(200, Math.max(1, steps)); i++) {
    cur = stepPhysicsWorld(cur, params, dtSec);
    frames.push(cur);
  }
  return frames;
}

export function createMultiverseBranch(params: {
  id: string;
  name: string;
  parentBranchId?: string | null;
  domain?: MultiverseScenarioBranch['domain'];
  seed?: number;
  physicsParams?: Partial<PhysicsSimulationParams>;
  initialBodies?: PhysicsBodySpec[];
  steps?: number;
}): MultiverseScenarioBranch {
  const mergedParams: PhysicsSimulationParams = {
    ...DEFAULT_PHYSICS_PARAMS,
    ...(params.physicsParams || {}),
  };
  const bodies = params.initialBodies ? params.initialBodies.map((b) => ({ ...b })) : createDefaultPhysicsBodies();
  const history = runDeterministicPhysicsRollout(bodies, mergedParams, params.steps ?? 36);
  const last = history[history.length - 1];
  const score = Math.max(0, Math.min(100, Math.round(50 + last.collisionCount * 6 + Math.min(30, last.totalKineticEnergyJ * 0.4))));

  return {
    id: params.id,
    parentBranchId: params.parentBranchId ?? null,
    name: params.name,
    domain: params.domain ?? 'physics',
    seed: params.seed ?? 42,
    params: mergedParams,
    initialBodies: bodies,
    history,
    assumptions: [
      'Uses semi-implicit Euler integration at Δt = 0.05s with rigid-sphere approximations.',
      'Ignores aerodynamic lift, rotational spin inertia, and thermal energy dissipation.',
    ],
    limitations: [
      'Educational simplified model: do not extrapolate directly to structural engineering or aerospace flight certification.',
    ],
    score,
  };
}

export function compareMultiverseBranches(
  branchA: MultiverseScenarioBranch,
  branchB: MultiverseScenarioBranch,
): {
  kineticEnergyDeltaJ: number;
  collisionDelta: number;
  scoreDelta: number;
  summary: string;
} {
  const lastA = branchA.history[branchA.history.length - 1];
  const lastB = branchB.history[branchB.history.length - 1];
  const keDelta = Number((lastB.totalKineticEnergyJ - lastA.totalKineticEnergyJ).toFixed(2));
  const collDelta = lastB.collisionCount - lastA.collisionCount;
  const scoreDelta = branchB.score - branchA.score;
  return {
    kineticEnergyDeltaJ: keDelta,
    collisionDelta: collDelta,
    scoreDelta,
    summary: `Branch "${branchB.name}" vs "${branchA.name}": ΔKE = ${keDelta >= 0 ? '+' : ''}${keDelta} J, ΔCollisions = ${collDelta >= 0 ? '+' : ''}${collDelta}, ΔScore = ${scoreDelta >= 0 ? '+' : ''}${scoreDelta}.`,
  };
}
