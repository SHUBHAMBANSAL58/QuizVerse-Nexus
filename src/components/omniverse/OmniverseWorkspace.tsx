import {
  ArrowLeft,
  Atom,
  Box,
  Cpu,
  Globe2,
  History,
  KeyRound,
  MessageSquare,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  AVATAR_PROVIDER_COMPARISON,
  evaluateCharacterInteractionTurn,
  OMNIVERSE_CHARACTERS,
  type AvatarExpression,
  type CharacterInteractionStyle,
} from '../../lib/omniverseCharactersAndVisualProg';
import {
  compareMultiverseBranches,
  createDefaultPhysicsBodies,
  createMultiverseBranch,
  DEFAULT_PHYSICS_PARAMS,
  stepPhysicsWorld,
  type PhysicsSimulationSnapshot,
} from '../../lib/omniversePhysicsAndMultiverse';
import {
  computeArmForwardKinematics,
  createDigitalTwinSnapshot,
  DEFAULT_ROBOTICS_OBSTACLES,
  planArmTrajectory,
  ROBOTICS_EXTERNAL_STACK_NOTES,
  simulateLidarRays,
  type ArmJointConfig,
  type DigitalTwinSnapshot,
} from '../../lib/omniverseRoboticsAndTwins';
import {
  createComposerState,
  duplicateComposerObject,
  generateProceduralWorld,
  moveComposerObject,
  PERFORMANCE_PROFILE_CONFIG,
  redoComposer,
  triggerWorldObjectInteraction,
  undoComposer,
  WORLD_DOMAIN_PRESETS,
  type ComposerHistoryState,
  type OmniverseWorldSchema,
  type VisualPerformanceProfile,
  type WorldDomainPresetId,
} from '../../lib/omniverseWorldEngine';
import {
  MISSION_MULTIVERSE_TEMPLATES,
  type TimeMachineTimelineEvent,
} from '../../lib/omniverseAgentsAndFactory';
import {
  compileRealityScene,
  SAMPLE_REALITY_COMPILER_JSON,
  serializeWorldToRealityJson,
} from '../../lib/realityCompiler';
import type { User } from '../../types/quiz';
import { apiFetch } from '../../utils/api';
import { WorkspacePillarBar } from '../ui/WorkspacePillarBar';
import type { AppRoute } from '../TopNav';
import { OmniverseCharacterViewport } from './OmniverseCharacterViewport';
import {
  OmniverseCollabAndFactoryPanels,
  type CustomAgentRecord,
  type GenesisProjectRecord,
  type MarketplaceTemplateRecord,
  type SpatialRoomRecord,
} from './OmniverseCollabAndFactoryPanels';
import { OmniverseComputePanels } from './OmniverseComputePanels';
import { OmniverseRoboticsViewport } from './OmniverseRoboticsViewport';
import { OmniverseWorldViewport } from './OmniverseWorldViewport';

type OmniverseSectionId =
  | 'overview'
  | 'world_composer'
  | 'physics_multiverse'
  | 'characters'
  | 'robotics_twins'
  | 'compute'
  | 'visual_code'
  | 'spatial'
  | 'genesis_agents'
  | 'time_market';

const WORKSPACE_SECTIONS: Array<{ id: OmniverseSectionId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'world_composer', label: 'World Composer' },
  { id: 'physics_multiverse', label: 'Physics Multiverse' },
  { id: 'characters', label: 'Characters' },
  { id: 'robotics_twins', label: 'Robotics & Twins' },
  { id: 'compute', label: 'Compute & Proofs' },
  { id: 'visual_code', label: 'Visual & Code' },
  { id: 'spatial', label: 'Spatial Academy' },
  { id: 'genesis_agents', label: 'Genesis & Agents' },
  { id: 'time_market', label: 'Time & Market' },
];

const INITIAL_OMNIVERSE_WORLD = generateProceduralWorld(
  WORLD_DOMAIN_PRESETS[0].samplePrompt,
  'os_kernel',
);
const INITIAL_LEARNER_RESPONSE =
  'The kernel isolates user processes in ring 3 using syscall traps, scheduler fairness, and MMU page tables because isolation prevents memory faults.';

interface SavedWorldSummary {
  id: string;
  title: string;
  presetId: WorldDomainPresetId;
  prompt: string;
  schema: OmniverseWorldSchema;
  version: number;
  versions: Array<{ version: number; savedAt: string; summary: string }>;
}

interface SavedDigitalTwinRecord {
  id: string;
  name: string;
  domain: DigitalTwinSnapshot['domain'];
  loadFactor: number;
  snapshot: DigitalTwinSnapshot;
  devices: Array<{
    id: string;
    deviceName: string;
    sensorKey: string;
    unit: string;
    keyPrefix: string;
    lastValue: number | null;
    revokedAt: string | null;
  }>;
}

interface OmniverseWorkspaceProps {
  user: User | null;
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateRoute: (route: AppRoute) => void;
}

export function OmniverseWorkspace({
  user,
  onRequireAuth,
  onBackCommand,
  onNavigateRoute,
}: OmniverseWorkspaceProps) {
  const [activeSection, setActiveSection] = useState<OmniverseSectionId>('overview');
  const [performanceProfile, setPerformanceProfile] = useState<VisualPerformanceProfile>('balanced');

  // Persisted workspace bootstrap records
  const [savedWorlds, setSavedWorlds] = useState<SavedWorldSummary[]>([]);
  const [activeWorldId, setActiveWorldId] = useState<string | null>(null);
  const [twins, setTwins] = useState<SavedDigitalTwinRecord[]>([]);
  const [spatialRooms, setSpatialRooms] = useState<SpatialRoomRecord[]>([]);
  const [genesisProjects, setGenesisProjects] = useState<GenesisProjectRecord[]>([]);
  const [agents, setAgents] = useState<CustomAgentRecord[]>([]);
  const [timeEvents, setTimeEvents] = useState<TimeMachineTimelineEvent[]>([]);
  const [marketplace, setMarketplace] = useState<MarketplaceTemplateRecord[]>([]);
  const [bootstrapLoaded, setBootstrapLoaded] = useState(false);

  // World Engine & Reality Composer / Compiler state
  const [worldPrompt, setWorldPrompt] = useState(WORLD_DOMAIN_PRESETS[0].samplePrompt);
  const [composer, setComposer] = useState<ComposerHistoryState>(() =>
    createComposerState(INITIAL_OMNIVERSE_WORLD),
  );
  const [worldStatusMsg, setWorldStatusMsg] = useState('');
  const [composerMode, setComposerMode] = useState<'inspector' | 'compiler'>('inspector');
  const [compilerJson, setCompilerJson] = useState(SAMPLE_REALITY_COMPILER_JSON);
  const [compileReport, setCompileReport] = useState(() =>
    compileRealityScene(SAMPLE_REALITY_COMPILER_JSON),
  );

  // Physics & Multiverse state
  const [gravityVal, setGravityVal] = useState(DEFAULT_PHYSICS_PARAMS.gravityMs2);
  const [dragVal, setDragVal] = useState(DEFAULT_PHYSICS_PARAMS.fluidDragCoeff);
  const [physicsSnap, setPhysicsSnap] = useState<PhysicsSimulationSnapshot>(() => ({
    step: 0,
    timeSec: 0,
    bodies: createDefaultPhysicsBodies(),
    totalKineticEnergyJ: 7.2,
    totalMomentumMag: 3.1,
    waveHeightCenter: 0,
    collisionCount: 0,
    events: ['t=0.00s: Ready'],
  }));
  const [branchComparison, setBranchComparison] = useState(() => {
    const a = createMultiverseBranch({ id: 'base', name: 'Baseline Drag', physicsParams: { fluidDragCoeff: 0.05 } });
    const b = createMultiverseBranch({ id: 'counter', name: 'Dense Medium Drag', physicsParams: { fluidDragCoeff: 0.9 } });
    return { branchA: a, branchB: b, diff: compareMultiverseBranches(a, b) };
  });

  // Character Matrix & Avatar state
  const [charId, setCharId] = useState(OMNIVERSE_CHARACTERS[0].id);
  const [charStyle, setCharStyle] = useState<CharacterInteractionStyle>('oral_exam');
  const [learnerInput, setLearnerInput] = useState(INITIAL_LEARNER_RESPONSE);
  const [charReply, setCharReply] = useState(() =>
    evaluateCharacterInteractionTurn({
      characterId: OMNIVERSE_CHARACTERS[0].id,
      style: 'oral_exam',
      learnerResponse: INITIAL_LEARNER_RESPONSE,
      world: INITIAL_OMNIVERSE_WORLD,
      selectedObjectId: INITIAL_OMNIVERSE_WORLD.objects[0]?.id ?? null,
    }),
  );

  // Robotics & Digital Twins state
  const [armAngles, setArmAngles] = useState<ArmJointConfig>({
    baseYawDeg: 180,
    shoulderPitchDeg: 55,
    elbowPitchDeg: -25,
    wristPitchDeg: 0,
  });
  const [twinDomain, setTwinDomain] = useState<DigitalTwinSnapshot['domain']>('thermal_reactor');
  const [twinLoad, setTwinLoad] = useState(0.72);
  const [newTwinName, setNewTwinName] = useState('Primary Cooling Loop Twin');
  const [deviceSecretBanner, setDeviceSecretBanner] = useState('');
  const [twinMsg, setTwinMsg] = useState('');

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<{
        worlds: SavedWorldSummary[];
        twins: SavedDigitalTwinRecord[];
        spatialRooms: SpatialRoomRecord[];
        genesisProjects: GenesisProjectRecord[];
        agents: CustomAgentRecord[];
        timeMachineEvents: TimeMachineTimelineEvent[];
        marketplace: MarketplaceTemplateRecord[];
      }>('/api/omniverse/bootstrap');
      setSavedWorlds(data.worlds || []);
      setTwins(data.twins || []);
      setSpatialRooms(data.spatialRooms || []);
      setGenesisProjects(data.genesisProjects || []);
      setAgents(data.agents || []);
      setTimeEvents(data.timeMachineEvents || []);
      setMarketplace(data.marketplace || []);
      setBootstrapLoaded(true);
    } catch {
      setBootstrapLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap, user?.id]);

  const fk = computeArmForwardKinematics(armAngles);
  const lidar = simulateLidarRays({ x: 0, y: 0.55, z: 0 }, DEFAULT_ROBOTICS_OBSTACLES, 24, 5);
  const trajectory = planArmTrajectory(
    armAngles,
    { baseYawDeg: 220, shoulderPitchDeg: 48, elbowPitchDeg: -15, wristPitchDeg: 0 },
    8,
  );

  const selectedObj =
    composer.present.objects.find((o) => o.id === composer.selectedObjectId) || composer.present.objects[0] || null;
  const activeCharacter = OMNIVERSE_CHARACTERS.find((c) => c.id === charId) || OMNIVERSE_CHARACTERS[0];

  const handleGenerateWorld = async (promptText: string, presetOverride?: WorldDomainPresetId) => {
    const schema = generateProceduralWorld(promptText, presetOverride);
    setComposer(createComposerState(schema));
    setActiveWorldId(null);
    setWorldStatusMsg(`Generated "${schema.title}" with ${schema.objects.length} interactive entities.`);
  };

  const handleSaveWorld = async () => {
    if (!user) return onRequireAuth();
    setWorldStatusMsg('');
    try {
      const res = await apiFetch<{ world: SavedWorldSummary }>('/api/omniverse/worlds', {
        method: 'POST',
        body: JSON.stringify({
          worldId: activeWorldId || undefined,
          title: composer.present.title,
          schema: composer.present,
          versionSummary: 'Updated in Reality Composer',
        }),
      });
      setActiveWorldId(res.world.id);
      setWorldStatusMsg(`Saved "${res.world.title}" (v${res.world.version}).`);
      await refreshBootstrap();
    } catch (err) {
      setWorldStatusMsg(err instanceof Error ? err.message : 'Unable to save world.');
    }
  };

  const handleRestoreWorldVersion = async (worldId: string, version: number) => {
    if (!user) return onRequireAuth();
    try {
      const res = await apiFetch<{ world: SavedWorldSummary }>(`/api/omniverse/worlds/${worldId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ version }),
      });
      setComposer(createComposerState(res.world.schema));
      setWorldStatusMsg(`Restored revision v${version} as v${res.world.version}.`);
      await refreshBootstrap();
    } catch (err) {
      setWorldStatusMsg(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleCharacterEvaluate = async () => {
    if (user) {
      try {
        const res = await apiFetch<typeof charReply>('/api/omniverse/characters/interact', {
          method: 'POST',
          body: JSON.stringify({
            characterId: charId,
            style: charStyle,
            learnerResponse: learnerInput,
            worldId: activeWorldId || undefined,
            selectedObjectId: composer.selectedObjectId,
          }),
        });
        setCharReply(res);
        void refreshBootstrap();
        return;
      } catch {
        // fallback deterministic local turn
      }
    }
    setCharReply(
      evaluateCharacterInteractionTurn({
        characterId: charId,
        style: charStyle,
        learnerResponse: learnerInput,
        world: composer.present,
        selectedObjectId: composer.selectedObjectId,
      }),
    );
  };

  const handleCreateTwin = async () => {
    if (!user) return onRequireAuth();
    setTwinMsg('');
    try {
      await apiFetch('/api/omniverse/twins', {
        method: 'POST',
        body: JSON.stringify({ name: newTwinName, domain: twinDomain, loadFactor: twinLoad }),
      });
      setTwinMsg('Provisioned digital twin baseline.');
      await refreshBootstrap();
    } catch (err) {
      setTwinMsg(err instanceof Error ? err.message : 'Twin creation failed.');
    }
  };

  const handleRegisterDevice = async (twinId: string, sensorKey: string) => {
    if (!user) return onRequireAuth();
    setDeviceSecretBanner('');
    try {
      const res = await apiFetch<{ device: { id: string; deviceName: string }; ingestSecretOnce: string }>(
        `/api/omniverse/twins/${twinId}/devices`,
        {
          method: 'POST',
          body: JSON.stringify({ deviceName: 'Field Sensor Node', sensorKey, unit: 'units' }),
        },
      );
      setDeviceSecretBanner(`Device ${res.device.id} key (shown once): ${res.ingestSecretOnce}`);
      await refreshBootstrap();
    } catch (err) {
      setTwinMsg(err instanceof Error ? err.message : 'Device registration failed.');
    }
  };

  const handleTestLiveIngest = async (deviceId: string) => {
    if (!user) return onRequireAuth();
    try {
      await apiFetch(`/api/iot/devices/${deviceId}/ingest`, {
        method: 'POST',
        body: JSON.stringify({ value: 94.2 }),
      });
      setTwinMsg('Ingested live_ingested reading (94.2); threshold alert evaluated.');
      await refreshBootstrap();
    } catch (err) {
      setTwinMsg(err instanceof Error ? err.message : 'Telemetry ingest failed.');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!user) return onRequireAuth();
    try {
      await apiFetch(`/api/iot/devices/${deviceId}`, { method: 'DELETE' });
      setTwinMsg('Revoked IoT device credentials.');
      await refreshBootstrap();
    } catch (err) {
      setTwinMsg(err instanceof Error ? err.message : 'Revocation failed.');
    }
  };

  const previewTwin = createDigitalTwinSnapshot({
    domain: twinDomain,
    name: newTwinName,
    loadFactor: twinLoad,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Top Breadcrumb + Cross-Workspace Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackCommand}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Command Center</span>
        </button>
        <WorkspacePillarBar currentRoute="omniverse" onNavigate={onNavigateRoute} />
      </div>

      {/* Omniverse Header & Adaptive Workspace Preset Switcher */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-blue-600 dark:text-sky-400">
              Interactive Worlds · Physical Simulation · Formal Compute · Spatial Co-Learning
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              Omniverse &amp; Ascendant Studio
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Generate interactive 3D worlds, branch deterministic physics timelines, converse with rubric-grading characters, inspect robotics kinematics, and verify formal proofs.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className="text-[11px] font-medium text-slate-500">Render Performance Profile</span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1">
              {(['cinematic', 'balanced', 'performance'] as VisualPerformanceProfile[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPerformanceProfile(p)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    performanceProfile === p
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {PERFORMANCE_PROFILE_CONFIG[p].label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* UI Evolution Engine: Workspace Layout Presets */}
        <nav
          aria-label="Omniverse workspace modules"
          className="flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 pt-4"
        >
          {WORKSPACE_SECTIONS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeSection === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </section>

      {/* SECTION: OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            <div className="lg:col-span-2">
              <OmniverseWorldViewport
                world={composer.present}
                selectedObjectId={composer.selectedObjectId}
                performanceProfile={performanceProfile}
                onSelectObject={(id) => setComposer((prev) => ({ ...prev, selectedObjectId: id }))}
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  Quick World Launcher
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Switch active procedural domain or open the full Reality Composer to duplicate, snap-move, and save versioned scenes.
                </p>
                <div className="space-y-2">
                  {WORLD_DOMAIN_PRESETS.map((preset) => (
                    <button
                      key={preset.presetId}
                      type="button"
                      onClick={() => {
                        setWorldPrompt(preset.samplePrompt);
                        void handleGenerateWorld(preset.samplePrompt, preset.presetId);
                      }}
                      className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
                        composer.present.presetId === preset.presetId
                          ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 font-semibold text-blue-700 dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs font-mono-tabular">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                  <p className="text-slate-500">Saved Worlds</p>
                  <p className="font-bold text-base text-slate-900 dark:text-slate-100">
                    {bootstrapLoaded ? savedWorlds.length : '—'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2.5">
                  <p className="text-slate-500">Market Templates</p>
                  <p className="font-bold text-base text-slate-900 dark:text-slate-100">
                    {bootstrapLoaded ? marketplace.length : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { id: 'world_composer' as const, icon: Box, title: 'Reality Composer', desc: 'Undo/redo, snap-to-grid, duplicate & version restore' },
              { id: 'physics_multiverse' as const, icon: Atom, title: 'Physics Multiverse', desc: 'Gravity, collisions, springs & counterfactual timeline branches' },
              { id: 'robotics_twins' as const, icon: Cpu, title: 'Robotics & Twins', desc: '4-DOF forward kinematics, LiDAR rays & IoT telemetry' },
              { id: 'compute' as const, icon: Sparkles, title: 'Formal Compute', desc: 'Recursive math, counterexample proofs, CSV stats & compiler' },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveSection(card.id)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 hover:border-blue-500 transition-colors space-y-2"
                >
                  <Icon className="w-5 h-5 text-blue-600 dark:text-sky-400" />
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">{card.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{card.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION: WORLD ENGINE & REALITY COMPOSER */}
      {activeSection === 'world_composer' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleGenerateWorld(worldPrompt);
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                aria-label="Procedural world prompt"
                value={worldPrompt}
                onChange={(e) => setWorldPrompt(e.target.value)}
                className="flex-1 min-w-[220px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Globe2 className="w-4 h-4" />
                <span>Generate 3D World</span>
              </button>
            </form>

            <OmniverseWorldViewport
              world={composer.present}
              selectedObjectId={composer.selectedObjectId}
              performanceProfile={performanceProfile}
              onSelectObject={(id) => setComposer((prev) => ({ ...prev, selectedObjectId: id }))}
              onChangeProfile={setPerformanceProfile}
            />
          </div>

          <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">Reality Studio</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Undo edit"
                  disabled={composer.past.length === 0}
                  onClick={() => setComposer((prev) => undoComposer(prev))}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Redo edit"
                  disabled={composer.future.length === 0}
                  onClick={() => setComposer((prev) => redoComposer(prev))}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveWorld()}
                  className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1 text-xs">
              <button
                type="button"
                onClick={() => setComposerMode('inspector')}
                className={`rounded-md py-1 font-semibold transition-colors ${
                  composerMode === 'inspector'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Inspector
              </button>
              <button
                type="button"
                onClick={() => setComposerMode('compiler')}
                className={`rounded-md py-1 font-semibold transition-colors ${
                  composerMode === 'compiler'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                RealityCompiler JSON
              </button>
            </div>

            {composerMode === 'compiler' ? (
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Declarative Scene Compiler
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const json = serializeWorldToRealityJson(composer.present);
                        setCompilerJson(json);
                        setCompileReport(compileRealityScene(json));
                      }}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium"
                    >
                      Load Active
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCompilerJson(SAMPLE_REALITY_COMPILER_JSON);
                        setCompileReport(compileRealityScene(SAMPLE_REALITY_COMPILER_JSON));
                      }}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium"
                    >
                      Sample Cluster
                    </button>
                  </div>
                </div>

                <textarea
                  rows={9}
                  aria-label="RealityCompiler JSON scene configuration"
                  value={compilerJson}
                  onChange={(e) => setCompilerJson(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 font-mono-tabular text-[11px] focus:border-blue-500 focus:outline-none"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCompileReport(compileRealityScene(compilerJson))}
                    className="rounded-lg border border-blue-500 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-sky-400"
                  >
                    Compile &amp; Validate
                  </button>
                  <button
                    type="button"
                    disabled={!compileReport.ok || !compileReport.compiledWorld}
                    onClick={() => {
                      const next = compileRealityScene(compilerJson);
                      setCompileReport(next);
                      if (next.ok && next.compiledWorld) {
                        setComposer(createComposerState(next.compiledWorld));
                        setWorldStatusMsg(`RealityCompiler loaded "${next.compiledWorld.title}" (${next.stats.objectCount} objects).`);
                      }
                    }}
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Render Compiled Scene
                  </button>
                </div>

                <div
                  data-testid="reality-compiler-status"
                  className={`rounded-lg border p-2.5 space-y-1 ${
                    compileReport.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                  }`}
                >
                  <p className="font-semibold">
                    {compileReport.ok
                      ? `Valid Schema · ${compileReport.stats.objectCount} nodes · ~${compileReport.stats.estimatedDrawCalls} draw calls`
                      : `Validation Failed (${compileReport.diagnostics.length} diagnostic${compileReport.diagnostics.length === 1 ? '' : 's'})`}
                  </p>
                  {compileReport.diagnostics.slice(0, 4).map((d, i) => (
                    <p key={i} className="font-mono-tabular text-[11px]">
                      [{d.severity.toUpperCase()} {d.path}] {d.message}
                    </p>
                  ))}
                </div>
              </div>
            ) : selectedObj && (
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{selectedObj.name}</span>
                  <button
                    type="button"
                    onClick={() => setComposer((prev) => duplicateComposerObject(prev, selectedObj.id))}
                    className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold"
                  >
                    Duplicate
                  </button>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{selectedObj.learningObjective}</p>

                <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                  {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                    <label key={axis} className="block">
                      {axis} ({composer.snapGrid}m snap)
                      <input
                        type="number"
                        step={composer.snapGrid}
                        value={selectedObj.visual.position[idx]}
                        onChange={(e) => {
                          const nextPos: [number, number, number] = [...selectedObj.visual.position] as [number, number, number];
                          nextPos[idx] = Number(e.target.value);
                          setComposer((prev) => moveComposerObject(prev, selectedObj.id, nextPos));
                        }}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      />
                    </label>
                  ))}
                </div>

                {selectedObj.interactionRules.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-slate-700 dark:text-slate-300">Object Interaction Triggers</p>
                    {selectedObj.interactionRules.map((rule) => (
                      <button
                        key={rule.actionId}
                        type="button"
                        onClick={() => {
                          const res = triggerWorldObjectInteraction(composer, selectedObj.id, rule.actionId);
                          setComposer(res.nextState);
                          setWorldStatusMsg(res.summary);
                        }}
                        className="w-full text-left rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:border-blue-500"
                      >
                        {rule.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {worldStatusMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{worldStatusMsg}</p>}

            {savedWorlds.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2 text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-300">Saved World Library &amp; Versions</p>
                {savedWorlds.slice(0, 4).map((w) => (
                  <div key={w.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setComposer(createComposerState(w.schema));
                          setActiveWorldId(w.id);
                        }}
                        className="font-semibold text-blue-600 dark:text-sky-400 hover:underline truncate text-left"
                      >
                        {w.title} (v{w.version})
                      </button>
                      {w.versions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreWorldVersion(w.id, w.versions[w.versions.length - 1].version)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900"
                        >
                          <History className="w-3 h-3" />
                          <span>Restore v{w.versions[w.versions.length - 1].version}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* SECTION: PHYSICS & MULTIVERSE */}
      {activeSection === 'physics_multiverse' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Nexus Physics Core (Step Integrator)
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block font-medium">
                Gravity (m/s²): <span className="font-mono-tabular font-bold">{gravityVal}</span>
                <input
                  type="range"
                  min={1.6}
                  max={19.6}
                  step={0.2}
                  value={gravityVal}
                  onChange={(e) => setGravityVal(Number(e.target.value))}
                  className="mt-1 w-full accent-blue-600"
                />
              </label>
              <label className="block font-medium">
                Fluid Drag Coeff: <span className="font-mono-tabular font-bold">{dragVal}</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={dragVal}
                  onChange={(e) => setDragVal(Number(e.target.value))}
                  className="mt-1 w-full accent-blue-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setPhysicsSnap((prev) =>
                    stepPhysicsWorld(
                      prev,
                      { ...DEFAULT_PHYSICS_PARAMS, gravityMs2: gravityVal, fluidDragCoeff: dragVal },
                      0.05,
                    ),
                  )
                }
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Step +50ms
              </button>
              <button
                type="button"
                onClick={() =>
                  setPhysicsSnap({
                    step: 0,
                    timeSec: 0,
                    bodies: createDefaultPhysicsBodies(),
                    totalKineticEnergyJ: 7.2,
                    totalMomentumMag: 3.1,
                    waveHeightCenter: 0,
                    collisionCount: 0,
                    events: ['t=0.00s: Reset'],
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Bodies</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono-tabular text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-slate-500">Time</p>
                <p className="font-bold text-sm">{physicsSnap.timeSec}s</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-slate-500">Kinetic Energy</p>
                <p className="font-bold text-sm">{physicsSnap.totalKineticEnergyJ} J</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-slate-500">Collisions</p>
                <p className="font-bold text-sm">{physicsSnap.collisionCount}</p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              {physicsSnap.bodies.map((b) => (
                <div key={b.id} className="flex justify-between rounded border border-slate-200 dark:border-slate-800 px-3 py-1.5 font-mono-tabular">
                  <span className="font-sans font-semibold">{b.label}</span>
                  <span>
                    pos ({b.x.toFixed(2)}, {b.y.toFixed(2)}) · vy={b.vy.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Simulation Multiverse Branching
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Fork deterministic parameter scenarios and compare energy, collisions, and published model assumptions.
            </p>
            <button
              type="button"
              onClick={() => {
                const a = createMultiverseBranch({ id: 'base', name: 'Baseline', physicsParams: { gravityMs2: 9.81, fluidDragCoeff: 0.05 } });
                const b = createMultiverseBranch({
                  id: 'counter',
                  name: `Custom (g=${gravityVal}, drag=${dragVal})`,
                  physicsParams: { gravityMs2: gravityVal, fluidDragCoeff: dragVal },
                });
                setBranchComparison({ branchA: a, branchB: b, diff: compareMultiverseBranches(a, b) });
              }}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Fork &amp; Compare Counterfactual Branch
            </button>

            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs font-medium text-blue-800 dark:text-sky-200">
              {branchComparison.diff.summary}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
              <p className="font-semibold text-slate-900 dark:text-slate-100">Explicit Assumptions &amp; Limitations</p>
              {branchComparison.branchA.assumptions.map((a, i) => (
                <p key={i} className="text-slate-600 dark:text-slate-400">• {a}</p>
              ))}
              {branchComparison.branchA.limitations.map((l, i) => (
                <p key={i} className="text-amber-700 dark:text-amber-300">• {l}</p>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SECTION: CHARACTER MATRIX & 3D HOLOGRAPHIC AVATAR */}
      {activeSection === 'characters' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              <OmniverseCharacterViewport
                character={activeCharacter}
                expression={charReply.expression as AvatarExpression}
                speaking={true}
                performanceProfile={performanceProfile}
              />
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Select AI Mentor</p>
                {OMNIVERSE_CHARACTERS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCharId(c.id)}
                    className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
                      c.id === charId
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 font-semibold'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <p className="text-slate-900 dark:text-slate-100">{c.name}</p>
                    <p className="text-[11px] text-slate-500">{c.title}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    Scene-Aware Interaction &amp; Rubric Studio
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Active Scene Context: {charReply.sceneContextUsed}
                  </p>
                </div>
                <select
                  aria-label="Interaction mode"
                  value={charStyle}
                  onChange={(e) => setCharStyle(e.target.value as CharacterInteractionStyle)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
                >
                  <option value="oral_exam">Oral Exam</option>
                  <option value="mock_interview">Mock Interview</option>
                  <option value="structured_debate">Structured Debate</option>
                  <option value="challenge">Socratic Challenge</option>
                  <option value="explain">Guided Explanation</option>
                </select>
              </div>

              <textarea
                rows={3}
                aria-label="Learner explanation for character evaluation"
                value={learnerInput}
                onChange={(e) => setLearnerInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm"
              />

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleCharacterEvaluate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Evaluate Response</span>
                </button>
                {charReply.suggestedHandoffId && (
                  <button
                    type="button"
                    onClick={() => setCharId(charReply.suggestedHandoffId!)}
                    className="rounded-lg border border-blue-500 px-3 py-2 text-xs font-semibold text-blue-600 dark:text-sky-400"
                  >
                    Handoff to Specialist
                  </button>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{charReply.character.name} Reply</span>
                  <span className="font-mono-tabular font-bold text-blue-600 dark:text-sky-400">
                    Rubric Score: {charReply.rubricScore}/100
                  </span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200">{charReply.reply}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                  {charReply.breakdown.map((b) => (
                    <div key={b.criterion} className="rounded bg-slate-50 dark:bg-slate-900 p-2 font-mono-tabular">
                      <p className="font-sans text-[11px] text-slate-500 truncate">{b.criterion}</p>
                      <p className="font-bold text-slate-900 dark:text-slate-100">{b.scorePct}%</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Provider Comparison Table */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-300">Avatar Architecture &amp; Provider Trade-offs</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {AVATAR_PROVIDER_COMPARISON.map((prov) => (
                    <div key={prov.provider} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                      <p className="font-bold text-slate-900 dark:text-slate-100">{prov.provider}</p>
                      <p className="font-mono-tabular text-slate-500">Latency: {prov.latencyMs} · Cost: {prov.operatingCost}</p>
                      <p className="text-slate-600 dark:text-slate-400">{prov.privacy}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: ROBOTICS & DIGITAL TWINS */}
      {activeSection === 'robotics_twins' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="space-y-4">
            <OmniverseRoboticsViewport
              angles={armAngles}
              fk={fk}
              lidar={lidar}
              performanceProfile={performanceProfile}
            />

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: 'baseYawDeg' as const, label: 'Base Yaw', min: 0, max: 360 },
                  { key: 'shoulderPitchDeg' as const, label: 'Shoulder Pitch', min: 15, max: 135 },
                  { key: 'elbowPitchDeg' as const, label: 'Elbow Pitch', min: -120, max: 90 },
                  { key: 'wristPitchDeg' as const, label: 'Wrist Pitch', min: -90, max: 90 },
                ].map((ctrl) => (
                  <label key={ctrl.key} className="block font-medium">
                    {ctrl.label}: <span className="font-mono-tabular font-bold">{armAngles[ctrl.key]}°</span>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      value={armAngles[ctrl.key]}
                      onChange={(e) => setArmAngles((prev) => ({ ...prev, [ctrl.key]: Number(e.target.value) }))}
                      className="mt-1 w-full accent-blue-600"
                    />
                  </label>
                ))}
              </div>
              <p className="font-mono-tabular text-slate-600 dark:text-slate-400">
                Planned Waypoints: {trajectory.waypoints.length} steps · Distance {trajectory.totalDistanceM}m ·{' '}
                {trajectory.collisionFree ? 'Collision-Free Path' : 'Path Obstruction Detected'}
              </p>
              <p className="text-[11px] text-slate-500">{ROBOTICS_EXTERNAL_STACK_NOTES.hardwareIsolationNotice}</p>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Digital Twin Studio &amp; IoT Credentials
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="text"
                aria-label="Digital twin name"
                value={newTwinName}
                onChange={(e) => setNewTwinName(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              />
              <select
                value={twinDomain}
                onChange={(e) => setTwinDomain(e.target.value as DigitalTwinSnapshot['domain'])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              >
                <option value="thermal_reactor">Thermal Reactor</option>
                <option value="smart_microgrid">Solar Microgrid</option>
                <option value="cleanroom_hvac">Cleanroom HVAC</option>
                <option value="datacenter_rack">Compute Rack</option>
              </select>
              <button
                type="button"
                onClick={() => void handleCreateTwin()}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 font-semibold text-white"
              >
                Create Twin
              </button>
            </div>

            <label className="block text-xs font-medium">
              Baseline Load Factor: <span className="font-mono-tabular font-bold">{twinLoad}x</span>
              <input
                type="range"
                min={0.4}
                max={1.5}
                step={0.05}
                value={twinLoad}
                onChange={(e) => setTwinLoad(Number(e.target.value))}
                className="mt-1 w-full accent-blue-600"
              />
            </label>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
              <div className="flex justify-between font-semibold">
                <span>Live Preview: {previewTwin.name}</span>
                <span className="font-mono-tabular">Health {previewTwin.healthScore}% · {previewTwin.provenanceSummary}</span>
              </div>
              {previewTwin.readings.map((r) => (
                <div key={r.sensorKey} className="flex justify-between font-mono-tabular text-slate-600 dark:text-slate-400">
                  <span>{r.label} ({r.provenance})</span>
                  <span>{r.value} {r.unit} / max {r.thresholdMax}</span>
                </div>
              ))}
            </div>

            {deviceSecretBanner && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 font-mono-tabular text-xs text-amber-800 dark:text-amber-300 break-all">
                {deviceSecretBanner}
              </div>
            )}
            {twinMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{twinMsg}</p>}

            {twins.length > 0 && (
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
                {twins.map((tw) => (
                  <div key={tw.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{tw.name} · {tw.snapshot.provenanceSummary}</span>
                      <button
                        type="button"
                        onClick={() => void handleRegisterDevice(tw.id, tw.snapshot.readings[0]?.sensorKey || 'core_temp_c')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Bind IoT Device</span>
                      </button>
                    </div>
                    {tw.devices.map((d) => (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular">
                        <span>{d.deviceName} ({d.keyPrefix}...) {d.revokedAt ? '[REVOKED]' : ''}</span>
                        {!d.revokedAt && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void handleTestLiveIngest(d.id)}
                              className="text-blue-600 dark:text-sky-400 font-semibold"
                            >
                              Push Sample Reading
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRevokeDevice(d.id)}
                              className="inline-flex items-center gap-0.5 text-red-600 dark:text-red-400 font-semibold"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION: COMPUTE & VISUAL PROG */}
      {(activeSection === 'compute' || activeSection === 'visual_code') && (
        <OmniverseComputePanels
          section={activeSection}
          user={user}
          onRequireAuth={onRequireAuth}
          onStateMutated={() => void refreshBootstrap()}
        />
      )}

      {/* SECTION: SPATIAL, GENESIS & MARKETPLACE */}
      {(activeSection === 'spatial' || activeSection === 'genesis_agents' || activeSection === 'time_market') && (
        <OmniverseCollabAndFactoryPanels
          section={activeSection}
          user={user}
          spatialRooms={spatialRooms}
          genesisProjects={genesisProjects}
          agents={agents}
          missions={MISSION_MULTIVERSE_TEMPLATES}
          timeEvents={timeEvents}
          marketplace={marketplace}
          performanceProfile={performanceProfile}
          onRequireAuth={onRequireAuth}
          onRefreshBootstrap={refreshBootstrap}
          onLaunchMissionPreset={(presetId) => {
            setActiveSection('world_composer');
            void handleGenerateWorld(`Launch mission world ${presetId}`, presetId);
          }}
        />
      )}
    </div>
  );
}
