export interface ArmJointConfig {
  baseYawDeg: number;
  shoulderPitchDeg: number;
  elbowPitchDeg: number;
  wristPitchDeg: number;
}

export interface ArmLinkLengths {
  baseHeightM: number;
  upperArmM: number;
  forearmM: number;
  wristM: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface CylindricalObstacle {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  radiusM: number;
  heightM: number;
}

export interface ArmKinematicsResult {
  joints: {
    base: Point3D;
    shoulder: Point3D;
    elbow: Point3D;
    wrist: Point3D;
    endEffector: Point3D;
  };
  reachM: number;
  endEffectorSpeedEstimateMps: number;
  collidingObstacles: string[];
  minClearanceM: number;
  safeWorkspace: boolean;
}

export interface LidarRayReading {
  angleDeg: number;
  distanceM: number;
  hitObstacleId: string | null;
  hitPoint: Point3D;
}

export interface WaypointPlanResult {
  waypoints: Array<{ step: number; angles: ArmJointConfig; endEffector: Point3D; safe: boolean }>;
  totalDistanceM: number;
  collisionFree: boolean;
}

export const DEFAULT_ARM_LINKS: ArmLinkLengths = {
  baseHeightM: 0.45,
  upperArmM: 1.15,
  forearmM: 0.95,
  wristM: 0.32,
};

export const DEFAULT_ROBOTICS_OBSTACLES: CylindricalObstacle[] = [
  { id: 'obs-column-a', label: 'Sensor Pylon A', x: 1.15, y: 0, z: 0.65, radiusM: 0.28, heightM: 1.4 },
  { id: 'obs-pallet-b', label: 'Safety Crate B', x: -0.95, y: 0, z: 0.85, radiusM: 0.34, heightM: 0.85 },
];

export const ROBOTICS_EXTERNAL_STACK_NOTES = {
  hardwareIsolationNotice:
    'Simulation runs deterministically inside QuizVerse Physics Core with zero physical actuator control. Physical ROS 2 hardware deployment requires signed safety interlocks outside browser telemetry.',
  externalAdapters: [
    {
      stack: 'ROS 2 / Gazebo',
      role: 'Heavy URDF/SDF physics & hardware-in-the-loop topic bridge',
      latencyBudget: '1–10 ms RT loop',
      useWhen: 'Real manipulator control, URDF joint limits, SLAM sensor pipelines',
    },
    {
      stack: 'MuJoCo',
      role: 'High-rate contact dynamics & reinforcement learning locomotion',
      latencyBudget: '0.5–2 ms step',
      useWhen: 'Contact-rich grasping, policy training, multi-joint torque control',
    },
    {
      stack: 'OpenUSD',
      role: 'Hierarchical scene interchange & industrial digital twin assembly',
      latencyBudget: 'Scene exchange',
      useWhen: 'Cross-studio geometry, articulation schemas, asset layering',
    },
  ],
};

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function dist3D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function computeArmForwardKinematics(
  angles: ArmJointConfig,
  links: ArmLinkLengths = DEFAULT_ARM_LINKS,
  obstacles: CylindricalObstacle[] = DEFAULT_ROBOTICS_OBSTACLES,
): ArmKinematicsResult {
  const yaw = degToRad(angles.baseYawDeg);
  const sh = degToRad(angles.shoulderPitchDeg);
  const el = degToRad(angles.shoulderPitchDeg + angles.elbowPitchDeg);
  const wr = degToRad(angles.shoulderPitchDeg + angles.elbowPitchDeg + angles.wristPitchDeg);

  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);

  const base: Point3D = { x: 0, y: 0, z: 0 };
  const shoulder: Point3D = { x: 0, y: round3(links.baseHeightM), z: 0 };

  const r1 = links.upperArmM * Math.cos(sh);
  const y1 = links.baseHeightM + links.upperArmM * Math.sin(sh);
  const elbow: Point3D = {
    x: round3(r1 * cosYaw),
    y: round3(Math.max(0.05, y1)),
    z: round3(r1 * sinYaw),
  };

  const r2 = r1 + links.forearmM * Math.cos(el);
  const y2 = y1 + links.forearmM * Math.sin(el);
  const wrist: Point3D = {
    x: round3(r2 * cosYaw),
    y: round3(Math.max(0.05, y2)),
    z: round3(r2 * sinYaw),
  };

  const r3 = r2 + links.wristM * Math.cos(wr);
  const y3 = y2 + links.wristM * Math.sin(wr);
  const endEffector: Point3D = {
    x: round3(r3 * cosYaw),
    y: round3(Math.max(0.02, y3)),
    z: round3(r3 * sinYaw),
  };

  const probePoints = [elbow, wrist, endEffector];
  const collidingSet = new Set<string>();
  let minClearanceM = 99;

  for (const obs of obstacles) {
    for (const pt of probePoints) {
      if (pt.y <= obs.heightM + 0.08) {
        const radialDist = Math.hypot(pt.x - obs.x, pt.z - obs.z);
        const clearance = radialDist - obs.radiusM - 0.06;
        if (clearance < minClearanceM) minClearanceM = clearance;
        if (clearance <= 0) collidingSet.add(obs.id);
      }
    }
  }

  // Floor clearance warning if wrist/endEffector goes below deck
  if (y3 < 0.03) {
    collidingSet.add('floor-deck');
    minClearanceM = Math.min(minClearanceM, y3 - 0.03);
  }

  const reachM = round3(Math.hypot(endEffector.x, endEffector.y - links.baseHeightM, endEffector.z));
  return {
    joints: { base, shoulder, elbow, wrist, endEffector },
    reachM,
    endEffectorSpeedEstimateMps: round3(reachM * 0.42),
    collidingObstacles: Array.from(collidingSet),
    minClearanceM: round3(minClearanceM === 99 ? 2.5 : minClearanceM),
    safeWorkspace: collidingSet.size === 0,
  };
}

export function simulateLidarRays(
  origin: Point3D,
  obstacles: CylindricalObstacle[],
  rayCount = 24,
  maxRangeM = 5,
): LidarRayReading[] {
  const safeCount = Math.max(6, Math.min(72, Math.floor(rayCount)));
  const readings: LidarRayReading[] = [];

  for (let i = 0; i < safeCount; i++) {
    const angleDeg = round3((i / safeCount) * 360);
    const rad = degToRad(angleDeg);
    const dx = Math.cos(rad);
    const dz = Math.sin(rad);

    let bestDist = maxRangeM;
    let hitId: string | null = null;

    for (const obs of obstacles) {
      if (origin.y > obs.heightM) continue;
      const fx = origin.x - obs.x;
      const fz = origin.z - obs.z;
      const b = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - obs.radiusM * obs.radiusM;
      const disc = b * b - 4 * c;
      if (disc < 0) continue;
      const sqrtD = Math.sqrt(disc);
      const t1 = (-b - sqrtD) / 2;
      const t2 = (-b + sqrtD) / 2;
      const t = t1 > 0.02 ? t1 : t2 > 0.02 ? t2 : -1;
      if (t > 0 && t < bestDist) {
        bestDist = t;
        hitId = obs.id;
      }
    }

    readings.push({
      angleDeg,
      distanceM: round3(bestDist),
      hitObstacleId: hitId,
      hitPoint: {
        x: round3(origin.x + dx * bestDist),
        y: origin.y,
        z: round3(origin.z + dz * bestDist),
      },
    });
  }

  return readings;
}

export function planArmTrajectory(
  start: ArmJointConfig,
  target: ArmJointConfig,
  steps = 8,
  obstacles: CylindricalObstacle[] = DEFAULT_ROBOTICS_OBSTACLES,
): WaypointPlanResult {
  const count = Math.max(2, Math.min(24, Math.floor(steps)));
  const waypoints: WaypointPlanResult['waypoints'] = [];
  let totalDistanceM = 0;
  let prevEnd: Point3D | null = null;
  let collisionFree = true;

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const angles: ArmJointConfig = {
      baseYawDeg: round3(start.baseYawDeg + (target.baseYawDeg - start.baseYawDeg) * t),
      shoulderPitchDeg: round3(start.shoulderPitchDeg + (target.shoulderPitchDeg - start.shoulderPitchDeg) * t),
      elbowPitchDeg: round3(start.elbowPitchDeg + (target.elbowPitchDeg - start.elbowPitchDeg) * t),
      wristPitchDeg: round3(start.wristPitchDeg + (target.wristPitchDeg - start.wristPitchDeg) * t),
    };
    const fk = computeArmForwardKinematics(angles, DEFAULT_ARM_LINKS, obstacles);
    if (!fk.safeWorkspace) collisionFree = false;
    if (prevEnd) {
      totalDistanceM += dist3D(prevEnd, fk.joints.endEffector);
    }
    prevEnd = fk.joints.endEffector;
    waypoints.push({
      step: i,
      angles,
      endEffector: fk.joints.endEffector,
      safe: fk.safeWorkspace,
    });
  }

  return {
    waypoints,
    totalDistanceM: round3(totalDistanceM),
    collisionFree,
  };
}

// --- Digital Twin Studio & IoT Universe ---
export type TelemetryProvenance = 'simulated' | 'live_ingested';

export interface TwinTelemetryReading {
  sensorKey: string;
  label: string;
  value: number;
  unit: string;
  thresholdMax: number;
  provenance: TelemetryProvenance;
  timestamp: string;
}

export interface TwinAlert {
  sensorKey: string;
  severity: 'warning' | 'critical';
  message: string;
  provenance: TelemetryProvenance;
  value: number;
  thresholdMax: number;
}

export interface DigitalTwinSnapshot {
  twinId: string;
  name: string;
  domain: 'thermal_reactor' | 'smart_microgrid' | 'cleanroom_hvac' | 'datacenter_rack';
  provenanceSummary: TelemetryProvenance;
  readings: TwinTelemetryReading[];
  alerts: TwinAlert[];
  healthScore: number;
  notes: string;
}

export function evaluateTwinAlerts(readings: TwinTelemetryReading[]): TwinAlert[] {
  const alerts: TwinAlert[] = [];
  for (const r of readings) {
    if (r.value >= r.thresholdMax) {
      alerts.push({
        sensorKey: r.sensorKey,
        severity: r.value >= r.thresholdMax * 1.15 ? 'critical' : 'warning',
        message: `${r.label} exceeded ${r.thresholdMax} ${r.unit} (${r.value} ${r.unit}).`,
        provenance: r.provenance,
        value: r.value,
        thresholdMax: r.thresholdMax,
      });
    }
  }
  return alerts;
}

export function createDigitalTwinSnapshot(input: {
  twinId?: string;
  name?: string;
  domain: DigitalTwinSnapshot['domain'];
  loadFactor?: number;
  liveOverrides?: Array<{ sensorKey: string; value: number; timestamp?: string }>;
}): DigitalTwinSnapshot {
  const factor = Math.max(0.2, Math.min(1.6, Number(input.loadFactor ?? 0.72)));
  const now = new Date().toISOString();

  const presets: Record<
    DigitalTwinSnapshot['domain'],
    { defaultName: string; sensors: Array<{ sensorKey: string; label: string; base: number; unit: string; max: number }> }
  > = {
    thermal_reactor: {
      defaultName: 'Compact Heat-Exchanger Twin',
      sensors: [
        { sensorKey: 'core_temp_c', label: 'Core Coolant Temp', base: 64, unit: '°C', max: 88 },
        { sensorKey: 'pressure_kpa', label: 'Loop Pressure', base: 210, unit: 'kPa', max: 295 },
        { sensorKey: 'flow_lpm', label: 'Pump Flow Rate', base: 42, unit: 'L/min', max: 70 },
      ],
    },
    smart_microgrid: {
      defaultName: 'Campus Solar Microgrid Twin',
      sensors: [
        { sensorKey: 'bus_voltage_v', label: 'DC Bus Voltage', base: 380, unit: 'V', max: 430 },
        { sensorKey: 'inverter_temp_c', label: 'Inverter Heatsink', base: 52, unit: '°C', max: 78 },
        { sensorKey: 'harmonic_thd', label: 'Harmonic Distortion', base: 2.1, unit: '%', max: 4.5 },
      ],
    },
    cleanroom_hvac: {
      defaultName: 'ISO-6 Cleanroom Airflow Twin',
      sensors: [
        { sensorKey: 'diff_pressure_pa', label: 'Positive Overpressure', base: 18, unit: 'Pa', max: 28 },
        { sensorKey: 'particulate_pm', label: '0.5um Particulates', base: 310, unit: 'cnt/ft3', max: 520 },
        { sensorKey: 'humidity_rh', label: 'Relative Humidity', base: 44, unit: '%RH', max: 62 },
      ],
    },
    datacenter_rack: {
      defaultName: 'Compute Rack Cooling Twin',
      sensors: [
        { sensorKey: 'inlet_temp_c', label: 'Cold Aisle Inlet', base: 23, unit: '°C', max: 32 },
        { sensorKey: 'pdu_kw', label: 'Rack Power Draw', base: 14.5, unit: 'kW', max: 21 },
        { sensorKey: 'fan_rpm', label: 'Rear Exhaust Fan', base: 3400, unit: 'RPM', max: 5200 },
      ],
    },
  };

  const preset = presets[input.domain];
  const overrideMap = new Map((input.liveOverrides || []).map((o) => [o.sensorKey, o]));

  let hasLive = false;
  const readings: TwinTelemetryReading[] = preset.sensors.map((s) => {
    const live = overrideMap.get(s.sensorKey);
    if (live && Number.isFinite(live.value)) {
      hasLive = true;
      return {
        sensorKey: s.sensorKey,
        label: s.label,
        value: Math.round(live.value * 100) / 100,
        unit: s.unit,
        thresholdMax: s.max,
        provenance: 'live_ingested',
        timestamp: live.timestamp || now,
      };
    }
    return {
      sensorKey: s.sensorKey,
      label: s.label,
      value: Math.round(s.base * factor * 100) / 100,
      unit: s.unit,
      thresholdMax: s.max,
      provenance: 'simulated',
      timestamp: now,
    };
  });

  const alerts = evaluateTwinAlerts(readings);
  const penalty = alerts.reduce((sum, a) => sum + (a.severity === 'critical' ? 28 : 14), 0);
  const healthScore = Math.max(15, 100 - penalty);

  return {
    twinId: input.twinId || `twin-${input.domain}`,
    name: input.name?.trim() || preset.defaultName,
    domain: input.domain,
    provenanceSummary: hasLive ? 'live_ingested' : 'simulated',
    readings,
    alerts,
    healthScore,
    notes: hasLive
      ? 'Includes authenticated live_ingested device readings alongside fallback simulated channels.'
      : 'Pure simulated baseline telemetry (no external sensor stream bound yet).',
  };
}
