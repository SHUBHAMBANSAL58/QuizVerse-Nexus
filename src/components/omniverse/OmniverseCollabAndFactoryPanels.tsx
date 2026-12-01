import {
  Bot,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  ShieldCheck,
  Sparkles,
  Store,
  Unlock,
  Users,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import {
  buildTimeMachineDiff,
  GENESIS_PIPELINE_STAGES,
  type OmniverseMission,
  type QaCheckDefect,
  type TimeMachineTimelineEvent,
} from '../../lib/omniverseAgentsAndFactory';
import type { User } from '../../types/quiz';
import { apiFetch } from '../../utils/api';

export interface SpatialRoomRecord {
  id: string;
  roomCode: string;
  hostUserId: string;
  hostName: string;
  title: string;
  isPrivate: boolean;
  instructorLocked: boolean;
  recordingEnabled: boolean;
  participants: Array<{ userId: string; name: string; role: string }>;
  objects: Array<{ id: string; label: string; x: number; y: number; z: number; author: string }>;
  annotations: Array<{ id: string; text: string; author: string; createdAt: string }>;
}

export interface GenesisProjectRecord {
  id: string;
  title: string;
  goal: string;
  kind: string;
  stage: string;
  version: number;
  approved: boolean;
  published: boolean;
  spec: {
    staticAudit?: { passed: boolean; findings: string[] };
    sandboxTests?: { total: number; passed: number; summary: string };
    declarativeManifest?: {
      controls: Array<{ id: string; label: string; type: string; defaultValue: unknown }>;
      metrics: string[];
    };
  };
}

export interface CustomAgentRecord {
  id: string;
  name: string;
  role: string;
  goal: string;
  allowedTools: string[];
  maxSteps: number;
  strictGrounding: boolean;
}

export interface MarketplaceTemplateRecord {
  id: string;
  authorName: string;
  category: string;
  title: string;
  description: string;
  license: string;
  clonesCount: number;
  avgRating: number;
}

interface OmniverseCollabAndFactoryPanelsProps {
  section: 'spatial' | 'genesis_agents' | 'time_market';
  user: User | null;
  spatialRooms: SpatialRoomRecord[];
  genesisProjects: GenesisProjectRecord[];
  agents: CustomAgentRecord[];
  missions: OmniverseMission[];
  timeEvents: TimeMachineTimelineEvent[];
  marketplace: MarketplaceTemplateRecord[];
  performanceProfile: string;
  onRequireAuth: () => void;
  onRefreshBootstrap: () => Promise<void>;
  onLaunchMissionPreset: (presetId: 'os_kernel' | 'cpu_pipeline' | 'cyber_topology' | 'physics_sandbox') => void;
}

export function OmniverseCollabAndFactoryPanels({
  section,
  user,
  spatialRooms,
  genesisProjects,
  agents,
  missions,
  timeEvents,
  marketplace,
  performanceProfile,
  onRequireAuth,
  onRefreshBootstrap,
  onLaunchMissionPreset,
}: OmniverseCollabAndFactoryPanelsProps) {
  // Spatial Academy state
  const [roomTitle, setRoomTitle] = useState('OS & Distributed Systems Cohort');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [activeRoom, setActiveRoom] = useState<SpatialRoomRecord | null>(spatialRooms[0] || null);
  const [annotationDraft, setAnnotationDraft] = useState('');
  const [markerLabel, setMarkerLabel] = useState('Scheduler Checkpoint');
  const [spatialMsg, setSpatialMsg] = useState('');

  // Genesis & Agents state
  const [genTitle, setGenTitle] = useState('Queue Latency Explorer');
  const [genGoal, setGenGoal] = useState('Demonstrate Little’s Law with interactive arrival rate controls.');
  const [genConsent, setGenConsent] = useState<Record<string, boolean>>({});
  const [agentName, setAgentName] = useState('Curriculum Grounder');
  const [agentRole, setAgentRole] = useState('Strict Reviewer');
  const [agentGoal, setAgentGoal] = useState('Audit claims against verifiable evidence.');
  const [arenaPrompt, setArenaPrompt] = useState('Verify Raft leader election safety under minority network partition');
  const [arenaResult, setArenaResult] = useState<{
    methodologyNote: string;
    scores: Array<{
      agentId: string;
      agentName: string;
      accuracyScore: number;
      evidenceGroundingScore: number;
      latencyMs: number;
      estimatedCostUsd: number;
      compositeScore: number;
    }>;
  } | null>(null);
  const [qaResult, setQaResult] = useState<{
    status: string;
    recommendationOnlyNotice: string;
    defects: QaCheckDefect[];
  } | null>(null);
  const [factoryMsg, setFactoryMsg] = useState('');

  // Marketplace & Time Machine state
  const [marketCategory, setMarketCategory] = useState('all');
  const [pubTitle, setPubTitle] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [pubCat, setPubCat] = useState<'scene' | 'agent' | 'workflow' | 'mission'>('scene');
  const [marketMsg, setMarketMsg] = useState('');

  if (section === 'spatial') {
    const current = activeRoom || spatialRooms[0] || null;

    const handleCreateRoom = async () => {
      if (!user) return onRequireAuth();
      setSpatialMsg('');
      try {
        const res = await apiFetch<{ room: SpatialRoomRecord }>('/api/omniverse/spatial-rooms', {
          method: 'POST',
          body: JSON.stringify({ title: roomTitle, isPrivate: true }),
        });
        setActiveRoom(res.room);
        setSpatialMsg(`Created private room ${res.room.roomCode}.`);
        await onRefreshBootstrap();
      } catch (err) {
        setSpatialMsg(err instanceof Error ? err.message : 'Unable to create spatial room.');
      }
    };

    const handleRoomAction = async (
      action: 'join' | 'add_annotation' | 'add_object' | 'toggle_lock' | 'toggle_recording',
      codeOverride?: string,
    ) => {
      if (!user) return onRequireAuth();
      const code = (codeOverride || current?.roomCode || '').trim().toUpperCase();
      if (!code) return;
      setSpatialMsg('');
      try {
        const res = await apiFetch<{ room: SpatialRoomRecord }>(`/api/omniverse/spatial-rooms/${code}/action`, {
          method: 'POST',
          body: JSON.stringify({
            action,
            annotationText: annotationDraft,
            objectSpec: { label: markerLabel, x: 1.5, y: 1.0, z: 0 },
          }),
        });
        setActiveRoom(res.room);
        if (action === 'add_annotation') setAnnotationDraft('');
        await onRefreshBootstrap();
      } catch (err) {
        setSpatialMsg(err instanceof Error ? err.message : 'Action rejected.');
      }
    };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Spatial Academy</h3>
            <Users className="w-5 h-5 text-blue-600 dark:text-sky-400" />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Private multi-learner cohort rooms with shared markers, annotations, instructor lock, and opt-in session recording.
          </p>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              New Room Title
              <input
                type="text"
                value={roomTitle}
                onChange={(e) => setRoomTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleCreateRoom()}
              className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Create Private Room
            </button>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Join Existing Room Code
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  placeholder="SP-XXXXXX"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleRoomAction('join', joinCodeInput)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  Join
                </button>
              </div>
            </label>
          </div>

          {spatialMsg && <p className="text-xs font-medium text-blue-600 dark:text-sky-400">{spatialMsg}</p>}
        </section>

        <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          {!current ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Create or join a Spatial Academy room to share spatial markers and concept annotations.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <p className="font-mono-tabular text-xs text-blue-600 dark:text-sky-400 font-semibold">
                    Room {current.roomCode} · Host: {current.hostName} · {current.participants.length} Participant(s)
                  </p>
                  <h4 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">{current.title}</h4>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRoomAction('toggle_lock')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                  >
                    {current.instructorLocked ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <Unlock className="w-3.5 h-3.5 text-emerald-500" />}
                    <span>{current.instructorLocked ? 'Unlock Edits' : 'Lock Edits'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRoomAction('toggle_recording')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      current.recordingEnabled
                        ? 'border-red-500 text-red-600 dark:text-red-400'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {current.recordingEnabled ? 'Recording Authorized' : 'Opt-In Recording Off'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Shared 3D Markers</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={markerLabel}
                      onChange={(e) => setMarkerLabel(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRoomAction('add_object')}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      Place Marker
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {current.objects.map((o) => (
                      <div key={o.id} className="rounded border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs flex justify-between">
                        <span className="font-medium">{o.label}</span>
                        <span className="text-slate-500">{o.author}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Cohort Annotations</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add technical note..."
                      value={annotationDraft}
                      onChange={(e) => setAnnotationDraft(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRoomAction('add_annotation')}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      Post Note
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {current.annotations.map((a) => (
                      <div key={a.id} className="rounded border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs">
                        <span className="font-semibold text-blue-600 dark:text-sky-400">{a.author}: </span>
                        <span>{a.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  if (section === 'genesis_agents') {
    const handleGenerateProject = async () => {
      if (!user) return onRequireAuth();
      setFactoryMsg('');
      try {
        await apiFetch('/api/omniverse/genesis', {
          method: 'POST',
          body: JSON.stringify({ title: genTitle, goal: genGoal, kind: 'interactive_lab' }),
        });
        setFactoryMsg('Genesis pipeline compiled and paused at USER_APPROVAL gate.');
        await onRefreshBootstrap();
      } catch (err) {
        setFactoryMsg(err instanceof Error ? err.message : 'Genesis generation failed.');
      }
    };

    const handlePublishGenesis = async (projectId: string) => {
      if (!user) return onRequireAuth();
      setFactoryMsg('');
      try {
        await apiFetch(`/api/omniverse/genesis/${projectId}/publish`, {
          method: 'POST',
          body: JSON.stringify({ explicitApproval: Boolean(genConsent[projectId]) }),
        });
        setFactoryMsg('Experience approved and published.');
        await onRefreshBootstrap();
      } catch (err) {
        setFactoryMsg(err instanceof Error ? err.message : 'Approval required.');
      }
    };

    const handleAddAgent = async () => {
      if (!user) return onRequireAuth();
      setFactoryMsg('');
      try {
        await apiFetch('/api/omniverse/agents', {
          method: 'POST',
          body: JSON.stringify({
            name: agentName,
            role: agentRole,
            goal: agentGoal,
            allowedTools: ['proof_checker', 'data_observatory'],
            maxSteps: 5,
            strictGrounding: true,
          }),
        });
        await onRefreshBootstrap();
      } catch (err) {
        setFactoryMsg(err instanceof Error ? err.message : 'Agent registration failed.');
      }
    };

    const handleRunArena = async () => {
      if (!user) return onRequireAuth();
      setFactoryMsg('');
      try {
        const res = await apiFetch<{ run: { report: typeof arenaResult } }>('/api/omniverse/arena/run', {
          method: 'POST',
          body: JSON.stringify({ taskPrompt: arenaPrompt }),
        });
        setArenaResult(res.run.report);
        await onRefreshBootstrap();
      } catch (err) {
        setFactoryMsg(err instanceof Error ? err.message : 'Arena benchmark failed.');
      }
    };

    const handleRunQa = async () => {
      if (!user) return onRequireAuth();
      const res = await apiFetch<typeof qaResult>('/api/omniverse/qa/run', {
        method: 'POST',
        body: JSON.stringify({ performanceProfile }),
      });
      setQaResult(res);
    };

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Genesis Software Factory */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  Genesis AI Software Factory
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {GENESIS_PIPELINE_STAGES.length}-stage declarative builder with static security audit &amp; mandatory user approval gate.
                </p>
              </div>
              <Wrench className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
            </div>

            <div className="space-y-2">
              <input
                type="text"
                aria-label="Genesis project title"
                value={genTitle}
                onChange={(e) => setGenTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
              />
              <textarea
                rows={2}
                aria-label="Genesis engineering goal"
                value={genGoal}
                onChange={(e) => setGenGoal(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleGenerateProject()}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Run 10-Stage Build Pipeline
              </button>
            </div>

            <div className="space-y-3">
              {genesisProjects.map((proj) => (
                <div key={proj.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{proj.title}</span>
                    <span className="font-mono-tabular text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                      {proj.stage} · v{proj.version}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">
                    Static Audit: {proj.spec.staticAudit?.passed ? 'Passed' : 'Blocked'} · {proj.spec.sandboxTests?.summary}
                  </p>
                  {!proj.published && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={Boolean(genConsent[proj.id])}
                          onChange={(e) => setGenConsent((prev) => ({ ...prev, [proj.id]: e.target.checked }))}
                        />
                        <span>Confirm explicit publish approval</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => void handlePublishGenesis(proj.id)}
                        className="rounded bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Approve &amp; Publish
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Agent Lab & Agent Arena */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  Agent Lab &amp; Benchmark Arena
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Create custom strict-grounding agents and compare empirical rubric accuracy vs cost &amp; latency.
                </p>
              </div>
              <Bot className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Agent Name"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Role"
                value={agentRole}
                onChange={(e) => setAgentRole(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleAddAgent()}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Register Agent ({agents.length})
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Arena benchmark prompt"
                value={arenaPrompt}
                onChange={(e) => setArenaPrompt(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleRunArena()}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                Run Arena
              </button>
            </div>

            {arenaResult && (
              <div className="space-y-2 text-xs">
                <p className="text-slate-600 dark:text-slate-400">{arenaResult.methodologyNote}</p>
                {arenaResult.scores.map((s) => (
                  <div key={s.agentId} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex flex-wrap justify-between gap-2 font-mono-tabular">
                    <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">{s.agentName}</span>
                    <span>
                      Acc {s.accuracyScore}% · Evidence {s.evidenceGroundingScore}% · {s.latencyMs}ms · ${s.estimatedCostUsd}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Mission Multiverse + Autonomous QA Engine */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Mission Multiverse Operations
            </h3>
            {missions.map((m) => (
              <div key={m.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{m.title}</span>
                  <button
                    type="button"
                    onClick={() => onLaunchMissionPreset(m.linkedWorldPreset)}
                    className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap"
                  >
                    Load Mission World
                  </button>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{m.briefing}</p>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Autonomous QA Engine (Read-Only)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleRunQa()}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Run Diagnostics
              </button>
            </div>
            {qaResult ? (
              <div className="space-y-2 text-xs">
                <p className="text-slate-600 dark:text-slate-400">{qaResult.recommendationOnlyNotice}</p>
                {qaResult.defects.map((d) => (
                  <div key={d.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                    <p className="font-semibold">[{d.severity.toUpperCase()}] {d.surface}: {d.finding}</p>
                    <p className="text-slate-500 mt-0.5">{d.recommendedAction}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Run diagnostics to inspect unapproved builds, twin telemetry provenance, and saved world coverage without automatic code mutation.
              </p>
            )}
            {factoryMsg && <p className="text-xs font-medium text-blue-600 dark:text-sky-400">{factoryMsg}</p>}
          </section>
        </div>
      </div>
    );
  }

  // Time Machine & Creator Marketplace
  const tmDiff = buildTimeMachineDiff(timeEvents, 0, Math.min(4, Math.max(0, timeEvents.length - 1)));
  const filteredMarket = marketCategory === 'all' ? marketplace : marketplace.filter((m) => m.category === marketCategory);

  const handleCloneTemplate = async (id: string) => {
    if (!user) return onRequireAuth();
    setMarketMsg('');
    try {
      const res = await apiFetch<{ category: string }>(`/api/omniverse/marketplace/${id}/clone`, { method: 'POST' });
      setMarketMsg(`Cloned ${res.category} template into your personal workspace.`);
      await onRefreshBootstrap();
    } catch (err) {
      setMarketMsg(err instanceof Error ? err.message : 'Clone failed.');
    }
  };

  const handlePublishTemplate = async () => {
    if (!user) return onRequireAuth();
    if (!pubTitle.trim() || !pubDesc.trim()) {
      setMarketMsg('Enter template title and description before publishing.');
      return;
    }
    try {
      await apiFetch('/api/omniverse/marketplace', {
        method: 'POST',
        body: JSON.stringify({
          category: pubCat,
          title: pubTitle,
          description: pubDesc,
          license: 'CC-BY-4.0',
          payload: { presetId: 'os_kernel', prompt: pubDesc },
        }),
      });
      setPubTitle('');
      setPubDesc('');
      setMarketMsg('Published template to Creator Marketplace.');
      await onRefreshBootstrap();
    } catch (err) {
      setMarketMsg(err instanceof Error ? err.message : 'Publish failed.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Time Machine */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Nexus Time Machine</h3>
          <Clock className="w-5 h-5 text-blue-600 dark:text-sky-400" />
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">{tmDiff.summary}</p>
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {timeEvents.length === 0 ? (
            <p className="text-xs text-slate-500">Sign in and interact with Worlds, Twins, or Genesis to populate timeline deltas.</p>
          ) : (
            timeEvents.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{ev.title}</span>
                  <span className="font-mono-tabular text-[11px] text-slate-500">{ev.category}</span>
                </div>
                {ev.detail && <p className="text-slate-600 dark:text-slate-400 mt-0.5">{ev.detail}</p>}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Creator Marketplace */}
      <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Omniverse Creator Marketplace
            </h3>
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1">
            {['all', 'scene', 'agent', 'workflow', 'mission'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setMarketCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  marketCategory === cat
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {cat === 'all' ? 'All' : cat.charAt(0).toUpperCase() + cat.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredMarket.map((tpl) => (
            <div key={tpl.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  {tpl.category} · {tpl.license} · {tpl.clonesCount} clones · Rating {tpl.avgRating}/5
                </p>
                <h4 className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">{tpl.title}</h4>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{tpl.description}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] text-slate-500">By {tpl.authorName}</span>
                <button
                  type="button"
                  onClick={() => void handleCloneTemplate(tpl.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Copy className="w-3 h-3" />
                  <span>Clone Template</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
            Publish New Marketplace Template
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={pubCat}
              onChange={(e) => setPubCat(e.target.value as typeof pubCat)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
            >
              <option value="scene">3D World Scene</option>
              <option value="agent">Custom Agent</option>
              <option value="workflow">Visual Program</option>
              <option value="mission">Mission Pack</option>
            </select>
            <input
              type="text"
              placeholder="Template Title"
              value={pubTitle}
              onChange={(e) => setPubTitle(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => void handlePublishTemplate()}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white inline-flex items-center justify-center gap-1"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Publish</span>
            </button>
          </div>
          <input
            type="text"
            placeholder="Brief description & licensing summary..."
            value={pubDesc}
            onChange={(e) => setPubDesc(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          />
          {marketMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{marketMsg}</p>}
        </div>
      </section>
    </div>
  );
}
