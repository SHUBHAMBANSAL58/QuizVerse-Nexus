import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  Box,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileText,
  Globe2,
  Hammer,
  LayoutPanelLeft,
  Network,
  OctagonAlert,
  Pause,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  mapAssistantStateToVisualCore,
  type NexusCouncilRoleSpec,
  type NexusModeId,
  type NexusModeProfile,
  type NexusPermissionScope,
  type NexusPrimeState,
  type NexusToolSpec,
  type VisualCoreState,
} from '../../lib/nexusPrimeCore';
import type {
  TitanIntentAnalysis,
  TitanModeId,
  TitanOperationModeProfile,
  TitanSwarmRoleSpec,
} from '../../lib/titanEngines';
import type { User } from '../../types/quiz';
import { apiFetch, getAuthToken } from '../../utils/api';
import { NexusVisionPanel } from './NexusVisionPanel';
import { NexusVisualCore, type TitanAvatarFinish } from './NexusVisualCore';
import { NexusVoiceDock } from './NexusVoiceDock';
import { TitanHolodeckPanel, type SavedHolodeckSceneRecord } from './TitanHolodeckPanel';
import { TitanMemoryPalacePanel, type MemoryPalacePayload } from './TitanMemoryPalacePanel';
import {
  TitanMeshGuardianPanel,
  type CommandMeshConnectorRecord,
  type GuardianStatusPayload,
} from './TitanMeshGuardianPanel';
import { TitanSkillForgePanel, type ForgedSkillRecord } from './TitanSkillForgePanel';
import { TitanTruthAndSwarmPanel, type TruthAuditRecord } from './TitanTruthAndSwarmPanel';

type AnyModeId = NexusModeId | TitanModeId;

interface ConversationSummary {
  id: string;
  title: string;
  mode: AnyModeId;
  state: NexusPrimeState;
  summary: string;
  messageCount: number;
  updatedAt: string;
}

interface MessageRecord {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  stateAtEmit: NexusPrimeState;
  model: string;
  metadata?: { intent?: TitanIntentAnalysis };
  createdAt: string;
}

interface TaskStepRecord {
  id: string;
  stepIndex: number;
  title: string;
  description: string;
  agentRole: string;
  toolName: string;
  args: Record<string, unknown>;
  dependsOn: number[];
  requiresApproval: boolean;
  approved: boolean;
  status: string;
  output: Record<string, unknown>;
  verificationNotes: string;
  errorMessage: string;
}

interface SwarmHandoffEntry {
  wave: number;
  stepId: string;
  stepTitle: string;
  agentRole: string;
  toolName: string;
  status: string;
  notes: string;
  timestamp: string;
}

interface TaskRecord {
  id: string;
  conversationId: string | null;
  goal: string;
  mode: AnyModeId;
  state: NexusPrimeState;
  requiresApproval: boolean;
  approvalReason: string;
  completionCriteria: string[];
  verificationRequirements: string[];
  handoffLog: SwarmHandoffEntry[];
  completionSummary: string;
  nextSteps: string[];
  errorMessage: string;
  steps: TaskStepRecord[];
  updatedAt: string;
}

interface PermissionRecord {
  scope: NexusPermissionScope;
  label: string;
  description: string;
  granted: boolean;
  updatedAt: string | null;
}

interface PersonalizationProfile {
  mode: AnyModeId;
  voiceName: 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
  speakingRate: number;
  toneStyle: 'concise' | 'balanced' | 'socratic' | 'encouraging' | 'rigorous';
  language: string;
  detailLevel: 'brief' | 'balanced' | 'deep';
  responseSpeed: 'fast' | 'balanced' | 'thorough';
  visualTheme: 'auto' | 'dark' | 'light';
  motionLevel: 'full' | 'reduced' | '2d';
  proactivityLevel: 'off' | 'opt_in' | 'active';
  autoMemoryEnabled: boolean;
  memoryRetentionDays: number;
  avatarFinish: TitanAvatarFinish;
  showAvatar: boolean;
  deckLayout: 'cinematic' | 'compact';
}

interface SeparatedMemoryPayload {
  temporaryContext: Array<{ id: string; role: string; content: string; createdAt: string }>;
  persistentMemories: Array<{
    id: string;
    memoryType: string;
    topic: string;
    content: string;
    expiresAt: string | null;
    userApproved: boolean;
    updatedAt: string;
  }>;
  activityHistory: Array<{
    attemptId: string;
    quizId: string;
    quizTitle: string;
    category: string;
    percentage: number;
    passed: boolean;
    recordedAt: string;
  }>;
  institutionalRecords: {
    certificates: Array<{ id: string; certCode: string; quizTitle: string; scorePct: number; issuedAt: string }>;
    classrooms: Array<{ id: string; name: string; subject: string; role: string }>;
  };
}

interface ProactiveRecommendation {
  id: string;
  category: string;
  title: string;
  rationale: string;
  suggestedGoal: string;
  priority: 'high' | 'medium' | 'low';
}

interface AuditLogEntry {
  id: string;
  toolName: string;
  category: string;
  requiredScope: string;
  status: string;
  verificationStatus: string;
  errorMessage: string;
  createdAt: string;
}

interface DesktopCompanionSpec {
  browserCapabilities: string[];
  requiresNativeDesktopWrapper: string[];
  explicitPrivacyBoundaries: string[];
}

interface BootstrapPayload {
  aiConfigured: boolean;
  modes: NexusModeProfile[];
  titanModes?: TitanOperationModeProfile[];
  councilRoles: NexusCouncilRoleSpec[];
  swarmRoles?: TitanSwarmRoleSpec[];
  tools: NexusToolSpec[];
  permissions: PermissionRecord[];
  personalization: PersonalizationProfile;
  conversations: ConversationSummary[];
  tasks: TaskRecord[];
  memory: SeparatedMemoryPayload;
  proactive: {
    enabled: boolean;
    proactivityLevel: string;
    recommendations: ProactiveRecommendation[];
  };
  auditLog: AuditLogEntry[];
  guardian?: GuardianStatusPayload;
  holodeckScenes?: SavedHolodeckSceneRecord[];
  forgedSkills?: ForgedSkillRecord[];
  connectors?: CommandMeshConnectorRecord[];
  truthAudits?: TruthAuditRecord[];
  memoryPalace?: MemoryPalacePayload;
  desktopCompanionSpec?: DesktopCompanionSpec;
}

interface NexusPrimeWorkspaceProps {
  user: User | null;
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateOmniverse?: () => void;
  onQuizCatalogChanged?: () => void;
}

type PrimeTab =
  | 'assistant'
  | 'holodeck'
  | 'skill_forge'
  | 'council'
  | 'memory_palace'
  | 'multimodal'
  | 'mesh_guardian'
  | 'governance'
  | 'personalization';

export function NexusPrimeWorkspace({
  user,
  onRequireAuth,
  onBackCommand,
  onNavigateOmniverse,
  onQuizCatalogChanged,
}: NexusPrimeWorkspaceProps) {
  const [tab, setTab] = useState<PrimeTab>('assistant');
  const [loading, setLoading] = useState(false);
  const [authExpiredPrompt, setAuthExpiredPrompt] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const handleWorkspaceError = useCallback(
    (err: unknown, fallback: string) => {
      const status = (err as { statusCode?: number } | null)?.statusCode;
      const msg = err instanceof Error ? err.message : fallback;
      if (status === 401 || /authentication required/i.test(msg)) {
        setAuthExpiredPrompt(true);
        setErrorMsg('');
        onRequireAuth();
        return;
      }
      setErrorMsg(msg || fallback);
    },
    [onRequireAuth],
  );

  const [aiConfigured, setAiConfigured] = useState(false);
  const [titanModes, setTitanModes] = useState<TitanOperationModeProfile[]>([]);
  const [legacyModes, setLegacyModes] = useState<NexusModeProfile[]>([]);
  const [swarmRoles, setSwarmRoles] = useState<TitanSwarmRoleSpec[]>([]);
  const [tools, setTools] = useState<NexusToolSpec[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [personalization, setPersonalization] = useState<PersonalizationProfile | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [activeTask, setActiveTask] = useState<TaskRecord | null>(null);
  const [showMissionInspector, setShowMissionInspector] = useState(false);

  const [memory, setMemory] = useState<SeparatedMemoryPayload | null>(null);
  const [memoryPalace, setMemoryPalace] = useState<MemoryPalacePayload | null>(null);
  const [proactiveRecs, setProactiveRecs] = useState<ProactiveRecommendation[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [guardian, setGuardian] = useState<GuardianStatusPayload | null>(null);
  const [holodeckScenes, setHolodeckScenes] = useState<SavedHolodeckSceneRecord[]>([]);
  const [forgedSkills, setForgedSkills] = useState<ForgedSkillRecord[]>([]);
  const [connectors, setConnectors] = useState<CommandMeshConnectorRecord[]>([]);
  const [truthAudits, setTruthAudits] = useState<TruthAuditRecord[]>([]);
  const [desktopSpec, setDesktopSpec] = useState<DesktopCompanionSpec | null>(null);

  const [primeState, setPrimeState] = useState<NexusPrimeState>('IDLE');
  const [activeIntent, setActiveIntent] = useState<TitanIntentAnalysis | null>(null);
  const [visualHint, setVisualHint] = useState<VisualCoreState | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [avatarExpanded, setAvatarExpanded] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [untrustedDoc, setUntrustedDoc] = useState('');
  const [showDocBox, setShowDocBox] = useState(false);
  const [runAsPlan, setRunAsPlan] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const streamAbortRef = useRef<AbortController | null>(null);

  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepTitle, setEditingStepTitle] = useState('');

  // Manual memory approval form in Governance tab
  const [memTopic, setMemTopic] = useState('');
  const [memContent, setMemContent] = useState('');

  const loadBootstrap = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg('');
    setAuthExpiredPrompt(false);
    try {
      const data = await apiFetch<BootstrapPayload>('/api/nexus-prime/bootstrap');
      setAiConfigured(data.aiConfigured);
      setLegacyModes(data.modes);
      setTitanModes(data.titanModes || []);
      setSwarmRoles(data.swarmRoles || []);
      setTools(data.tools);
      setPermissions(data.permissions);
      setPersonalization(data.personalization);
      setConversations(data.conversations);
      setTasks(data.tasks);
      setMemory(data.memory);
      setMemoryPalace(data.memoryPalace || null);
      setProactiveRecs(data.proactive.recommendations);
      setAuditLog(data.auditLog);
      setGuardian(data.guardian || null);
      setHolodeckScenes(data.holodeckScenes || []);
      setForgedSkills(data.forgedSkills || []);
      setConnectors(data.connectors || []);
      setTruthAudits(data.truthAudits || []);
      setDesktopSpec(data.desktopCompanionSpec || null);

      const pendingApprovalTask = data.tasks.find((t) => t.state === 'APPROVAL_REQUIRED');
      if (pendingApprovalTask) {
        setActiveTask(pendingApprovalTask);
        setPrimeState(pendingApprovalTask.state);
      } else if (data.tasks.length > 0 && !activeTask) {
        setActiveTask(data.tasks[0]);
        setPrimeState(data.tasks[0].state);
      }

      if (data.conversations.length > 0 && !activeConvId) {
        const firstId = data.conversations[0].id;
        setActiveConvId(firstId);
        const detail = await apiFetch<{ messages: MessageRecord[]; tasks: TaskRecord[] }>(
          `/api/nexus-prime/conversations/${firstId}`,
        );
        setMessages(detail.messages);
        if (!pendingApprovalTask && detail.tasks.length > 0) {
          setActiveTask(detail.tasks[0]);
          setPrimeState(detail.tasks[0].state);
        }
      }
    } catch (err) {
      handleWorkspaceError(err, 'Unable to initialize NEXUS PRIME — TITAN PROTOCOL ∞.');
    } finally {
      setLoading(false);
    }
  }, [user, activeConvId, activeTask, handleWorkspaceError]);

  useEffect(() => {
    if (!user) {
      setAuthExpiredPrompt(false);
      setErrorMsg('');
      setStatusMsg('');
      setConversations([]);
      setActiveConvId(null);
      setMessages([]);
      setTasks([]);
      setActiveTask(null);
      return;
    }
    void loadBootstrap();
  }, [user?.id]);

  const refreshAllTelemetry = useCallback(async () => {
    if (!user) return;
    try {
      const [memRes, proRes, councilRes, tasksRes, palaceRes, guardRes] = await Promise.all([
        apiFetch<SeparatedMemoryPayload>(
          `/api/nexus-prime/memory${activeConvId ? `?conversationId=${encodeURIComponent(activeConvId)}` : ''}`,
        ),
        apiFetch<{ recommendations: ProactiveRecommendation[] }>('/api/nexus-prime/proactive'),
        apiFetch<{ auditLog: AuditLogEntry[] }>('/api/nexus-prime/council'),
        apiFetch<{ tasks: TaskRecord[] }>('/api/nexus-prime/tasks'),
        apiFetch<MemoryPalacePayload>('/api/nexus-prime/memory-palace'),
        apiFetch<{ guardian: GuardianStatusPayload }>('/api/nexus-prime/guardian/status'),
      ]);
      setMemory(memRes);
      setProactiveRecs(proRes.recommendations);
      setAuditLog(councilRes.auditLog);
      setTasks(tasksRes.tasks);
      setMemoryPalace(palaceRes);
      setGuardian(guardRes.guardian);
    } catch {
      // ignore background refresh race
    }
  }, [user, activeConvId]);

  const handleSelectConversation = async (convId: string) => {
    setActiveConvId(convId);
    setErrorMsg('');
    try {
      const detail = await apiFetch<{ messages: MessageRecord[]; tasks: TaskRecord[] }>(
        `/api/nexus-prime/conversations/${convId}`,
      );
      setMessages(detail.messages);
      if (detail.tasks.length > 0) {
        setActiveTask(detail.tasks[0]);
        setPrimeState(detail.tasks[0].state);
      }
    } catch (err) {
      handleWorkspaceError(err, 'Unable to load conversation.');
    }
  };

  const handleNewConversation = async () => {
    try {
      const res = await apiFetch<{ conversation: ConversationSummary }>('/api/nexus-prime/conversations', {
        method: 'POST',
        body: JSON.stringify({
          title: 'TITAN Command Session',
          mode: personalization?.mode || 'commander',
        }),
      });
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConvId(res.conversation.id);
      setMessages([]);
      setPrimeState('IDLE');
      setActiveIntent(null);
    } catch (err) {
      handleWorkspaceError(err, 'Unable to create session.');
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      await apiFetch(`/api/nexus-prime/conversations/${convId}`, { method: 'DELETE' });
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (activeConvId === convId) {
        setActiveConvId(remaining[0]?.id || null);
        if (remaining[0]) {
          void handleSelectConversation(remaining[0].id);
        } else {
          setMessages([]);
        }
      }
    } catch (err) {
      handleWorkspaceError(err, 'Unable to delete session.');
    }
  };

  const handleSummarizeConversation = async () => {
    if (!activeConvId) return;
    try {
      const res = await apiFetch<{ summary: string }>(`/api/nexus-prime/conversations/${activeConvId}/summarize`, {
        method: 'POST',
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConvId ? { ...c, summary: res.summary } : c)),
      );
      setStatusMsg(`Session Summary: ${res.summary}`);
    } catch (err) {
      handleWorkspaceError(err, 'Unable to summarize session.');
    }
  };

  const handleCancelStream = () => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setIsStreaming(false);
    setPrimeState('CANCELLED');
    setStatusMsg('Streaming request cancelled cleanly.');
  };

  const handleSendMessage = async (goalOverride?: string, forceTask?: boolean) => {
    const text = (goalOverride ?? promptInput).trim();
    if (!text || isStreaming) return;
    setErrorMsg('');
    setStatusMsg('');
    setIsStreaming(true);
    setStreamingReply('');
    setPrimeState('UNDERSTANDING');

    const controller = new AbortController();
    streamAbortRef.current = controller;

    if (!goalOverride) setPromptInput('');

    const token = getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'QuizVerseNexus',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    try {
      const response = await fetch('/api/nexus-prime/chat/stream', {
        method: 'POST',
        headers,
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: activeConvId || undefined,
          message: text,
          mode: personalization?.mode || 'commander',
          untrustedDocument: untrustedDoc.trim() || undefined,
          runGoalAsTask: Boolean(forceTask ?? runAsPlan),
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => ({ error: 'Streaming failed.' }));
        throw new Error((errBody as { error?: string }).error || 'Streaming failed.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let resolvedConvId = activeConvId;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          const lines = chunk.split('\n');
          const evLine = lines.find((l) => l.startsWith('event: '));
          const dataLine = lines.find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          const evName = evLine ? evLine.slice(7).trim() : 'message';
          const payload = JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
          if (typeof payload.conversationId === 'string' && !resolvedConvId) {
            resolvedConvId = payload.conversationId;
            setActiveConvId(resolvedConvId);
          }
          if (evName === 'intent' && payload.intent) {
            setActiveIntent(payload.intent as TitanIntentAnalysis);
          } else if (evName === 'state' && typeof payload.state === 'string') {
            setPrimeState(payload.state as NexusPrimeState);
          } else if (evName === 'chunk' && typeof payload.text === 'string') {
            setStreamingReply((prev) => prev + payload.text);
          } else if (evName === 'task' && payload.task) {
            setActiveTask(payload.task as TaskRecord);
          } else if (evName === 'error') {
            setErrorMsg(String(payload.error || 'Request error.'));
            if (typeof payload.state === 'string') setPrimeState(payload.state as NexusPrimeState);
          } else if (evName === 'done') {
            if (typeof payload.state === 'string') setPrimeState(payload.state as NexusPrimeState);
            if (payload.intent) setActiveIntent(payload.intent as TitanIntentAnalysis);
          }
        }
      }

      const listRes = await apiFetch<{ conversations: ConversationSummary[] }>('/api/nexus-prime/conversations');
      setConversations(listRes.conversations);
      if (resolvedConvId) {
        const detail = await apiFetch<{ messages: MessageRecord[]; tasks: TaskRecord[] }>(
          `/api/nexus-prime/conversations/${resolvedConvId}`,
        );
        setMessages(detail.messages);
        if (detail.tasks.length > 0) setActiveTask(detail.tasks[0]);
      }
      await refreshAllTelemetry();
      onQuizCatalogChanged?.();
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to complete TITAN turn.');
        setPrimeState('ERROR');
      }
    } finally {
      setIsStreaming(false);
      setStreamingReply('');
      streamAbortRef.current = null;
    }
  };

  const handleTaskAction = async (
    taskId: string,
    action: 'approve' | 'interrupt' | 'cancel' | 'retry',
  ) => {
    setErrorMsg('');
    try {
      const res = await apiFetch<{ task: TaskRecord }>(`/api/nexus-prime/tasks/${taskId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setActiveTask(res.task);
      setPrimeState(res.task.state);
      await refreshAllTelemetry();
      if (action === 'approve' && res.task.state === 'COMPLETED') {
        setStatusMsg('Approved action executed and verified cleanly.');
        onQuizCatalogChanged?.();
      }
    } catch (err) {
      handleWorkspaceError(err, `Task ${action} failed.`);
    }
  };

  const handleReorderStep = async (taskId: string, stepId: string, direction: 'up' | 'down') => {
    setErrorMsg('');
    try {
      const res = await apiFetch<{ task: TaskRecord }>(`/api/nexus-prime/tasks/${taskId}/reorder`, {
        method: 'POST',
        body: JSON.stringify({ stepId, direction }),
      });
      setActiveTask(res.task);
    } catch (err) {
      handleWorkspaceError(err, 'Unable to reorder step.');
    }
  };

  const handleSaveStepEdit = async (taskId: string, stepId: string, patch: { title?: string; skip?: boolean }) => {
    try {
      const res = await apiFetch<{ task: TaskRecord }>(`/api/nexus-prime/tasks/${taskId}/steps/${stepId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setActiveTask(res.task);
      setEditingStepId(null);
    } catch (err) {
      handleWorkspaceError(err, 'Unable to edit step.');
    }
  };

  const handleEmergencyStopHeader = async () => {
    setErrorMsg('');
    try {
      const res = await apiFetch<{ cancelledTaskCount: number; guardian: GuardianStatusPayload; tasks: TaskRecord[] }>(
        '/api/nexus-prime/guardian/emergency-stop',
        { method: 'POST', body: JSON.stringify({}) },
      );
      setGuardian(res.guardian);
      setTasks(res.tasks);
      if (activeTask) {
        const updated = res.tasks.find((t) => t.id === activeTask.id);
        if (updated) setActiveTask(updated);
      }
      setPrimeState('CANCELLED');
      setStatusMsg(`TITAN Guardian Emergency Stop executed: ${res.cancelledTaskCount} active mission(s) halted.`);
    } catch (err) {
      handleWorkspaceError(err, 'Emergency stop failed.');
    }
  };

  const handleSaveMemoryExplicit = async (topic: string, content: string) => {
    if (!topic.trim() || !content.trim()) return;
    setErrorMsg('');
    try {
      await apiFetch('/api/nexus-prime/memory/approve', {
        method: 'POST',
        body: JSON.stringify({
          topic,
          content,
          memoryType: 'topic_note',
          explicitUserApproval: true,
        }),
      });
      setStatusMsg(`Saved "${topic}" to User-Approved Persistent Memory.`);
      setMemTopic('');
      setMemContent('');
      await refreshAllTelemetry();
    } catch (err) {
      handleWorkspaceError(err, 'Unable to save memory.');
    }
  };

  const handleTogglePermission = async (scope: NexusPermissionScope, nextGranted: boolean) => {
    try {
      const res = await apiFetch<{ permissions: PermissionRecord[] }>(`/api/nexus-prime/permissions/${scope}`, {
        method: 'PATCH',
        body: JSON.stringify({ granted: nextGranted }),
      });
      setPermissions(res.permissions);
      await refreshAllTelemetry();
    } catch (err) {
      handleWorkspaceError(err, 'Unable to update permission.');
    }
  };

  const handleSavePersonalization = async (patch: Partial<PersonalizationProfile>) => {
    try {
      const res = await apiFetch<{ personalization: PersonalizationProfile }>('/api/nexus-prime/personalization', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setPersonalization(res.personalization);
      await refreshAllTelemetry();
    } catch (err) {
      handleWorkspaceError(err, 'Unable to save preferences.');
    }
  };

  const handleExportMemory = () => {
    if (!memory) return;
    const blob = new Blob([JSON.stringify({ memory, memoryPalace }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `titan-memory-palace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const permissionMap = useMemo(
    () => new Map(permissions.map((p) => [p.scope, p.granted])),
    [permissions],
  );

  const visualState: VisualCoreState = useMemo(() => {
    if (visualHint) return visualHint;
    if (isStreaming && primeState === 'IDLE') return 'THINKING';
    return mapAssistantStateToVisualCore(primeState, {
      isSpeaking: false,
    });
  }, [visualHint, isStreaming, primeState]);

  const pendingApprovalsCount = useMemo(
    () => tasks.filter((t) => t.state === 'APPROVAL_REQUIRED').length,
    [tasks],
  );

  const displayedModes: Array<{ id: AnyModeId; label: string; description: string }> =
    titanModes.length > 0 ? titanModes : legacyModes;

  const isCompactDeck = personalization?.deckLayout === 'compact';

  if (!user) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 space-y-6">
        <button
          type="button"
          onClick={onBackCommand}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-blue-600"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Command Center
        </button>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-7 space-y-4">
            <p className="font-mono-tabular text-xs font-semibold text-blue-600 dark:text-sky-400">
              NEXUS PRIME — TITAN PROTOCOL ∞
            </p>
            <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-50">
              AI Command Operating Layer
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Sign in to unlock TITAN Mission Control with Swarm concurrent execution, 3D Holodeck simulation compiling, 7-stage Skill Forge, 3D Memory Palace, independent Truth Engine verification, and Guardian controls.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Sign In to Activate TITAN Protocol ∞
            </button>
          </div>
          <div className="md:col-span-5">
            <NexusVisualCore visualState="IDLE" motionMode="full" avatarFinish="obsidian" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      {/* Command Deck Header + Telemetry Strip + Mode Selector */}
      <div className="flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <button
              type="button"
              onClick={onBackCommand}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Command Center
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
                NEXUS PRIME · TITAN PROTOCOL ∞
              </h1>
              <span
                data-testid="nexus-prime-state"
                className="rounded border border-blue-500/40 bg-blue-500/10 px-2.5 py-0.5 font-mono-tabular text-xs font-semibold text-blue-700 dark:text-sky-300"
              >
                {primeState}
              </span>
              {activeIntent && (
                <span
                  data-testid="titan-intent-badge"
                  className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-700 dark:text-amber-300"
                >
                  INTENT: {activeIntent.intentClass}
                </span>
              )}
              <span className="font-mono-tabular text-[11px] text-slate-500">
                {aiConfigured ? 'Gemini Neural Online' : 'Deterministic Swarm Engine'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateOmniverse && (
              <button
                type="button"
                onClick={onNavigateOmniverse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-500/20"
              >
                <Globe2 className="w-3.5 h-3.5" />
                Omniverse ∞
              </button>
            )}
            <button
              type="button"
              data-testid="deck-layout-toggle"
              onClick={() =>
                void handleSavePersonalization({
                  deckLayout: isCompactDeck ? 'cinematic' : 'compact',
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LayoutPanelLeft className="w-3.5 h-3.5" />
              {isCompactDeck ? 'Compact Deck' : 'Cinematic Deck'}
            </button>
            <button
              type="button"
              onClick={() => void handleEmergencyStopHeader()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20"
            >
              <OctagonAlert className="w-3.5 h-3.5" />
              Emergency Stop
            </button>
          </div>
        </div>

        {/* 8 TITAN Operation Modes Bar */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="TITAN Operation Mode">
          {displayedModes.map((m) => {
            const active = personalization?.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`titan-mode-${m.id}`}
                onClick={() => void handleSavePersonalization({ mode: m.id })}
                title={m.description}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-blue-500/50'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Refresh-Safe Pending Approval Notification Bar */}
      {pendingApprovalsCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <span>
            <strong>{pendingApprovalsCount} Mission(s) Pending Explicit Approval:</strong> Review Mission Control before executing sensitive workspace actions.
          </span>
          <button
            type="button"
            onClick={() => setTab('assistant')}
            className="font-semibold underline hover:text-amber-600"
          >
            Jump to Mission Control →
          </button>
        </div>
      )}

      {/* Command Deck Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: 'assistant' as PrimeTab, label: 'Command & Mission', icon: Bot },
          { id: 'holodeck' as PrimeTab, label: 'Holodeck 3D', icon: Box },
          { id: 'skill_forge' as PrimeTab, label: 'Skill Forge', icon: Hammer },
          { id: 'council' as PrimeTab, label: `Swarm (${swarmRoles.length || 11}) & Truth`, icon: Cpu },
          { id: 'memory_palace' as PrimeTab, label: 'Memory Palace', icon: Network },
          { id: 'multimodal' as PrimeTab, label: 'Voice & Vision', icon: Sparkles },
          { id: 'mesh_guardian' as PrimeTab, label: 'Mesh & Guardian', icon: ShieldCheck },
          { id: 'governance' as PrimeTab, label: 'Permissions', icon: Shield },
          { id: 'personalization' as PrimeTab, label: 'Preferences', icon: Sliders },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`prime-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {authExpiredPrompt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <span>Your session expired or needs verification. Sign in again to restore TITAN Command Deck controls.</span>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shrink-0"
          >
            Sign In to Continue
          </button>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {loading && conversations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
          Initializing TITAN Command Deck...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Main Column */}
          <div className={`${isCompactDeck ? 'lg:col-span-9' : 'lg:col-span-8'} space-y-6 min-w-0`}>
            {tab === 'assistant' && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  {/* Persistent Conversation List */}
                  <aside className="md:col-span-4 min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-xs font-bold uppercase tracking-wide text-slate-500">
                        Sessions ({conversations.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => void handleNewConversation()}
                        className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white"
                      >
                        <Plus className="w-3 h-3" />
                        New
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-80 overflow-y-auto">
                      {conversations.map((c) => (
                        <div
                          key={c.id}
                          className={`group flex items-center justify-between gap-1 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                            activeConvId === c.id
                              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-sky-300'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleSelectConversation(c.id)}
                            className="flex-1 text-left truncate font-medium"
                          >
                            {c.title}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${c.title}`}
                            onClick={() => void handleDeleteConversation(c.id)}
                            className="text-slate-400 hover:text-red-500 p-0.5 shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                    {activeConvId && (
                      <button
                        type="button"
                        onClick={() => void handleSummarizeConversation()}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FileText className="w-3 h-3" />
                        Summarize Session
                      </button>
                    )}
                  </aside>

                  {/* Unified Chat & Intent Stream */}
                  <section className="md:col-span-8 min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-4">
                    <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
                      {messages.length === 0 && !streamingReply ? (
                        <div className="py-10 text-center space-y-2.5 text-xs text-slate-500">
                          <p className="font-semibold text-slate-700 dark:text-slate-300">
                            Command Core Ready · Mode: {personalization?.mode || 'commander'}
                          </p>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPromptInput('Create and publish a Graph Theory quiz')}
                              className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:border-blue-500"
                            >
                              Create &amp; publish Graph Theory quiz
                            </button>
                            <button
                              type="button"
                              onClick={() => setPromptInput('Create a visualization of binary search')}
                              className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:border-blue-500"
                            >
                              Compile 3D Holodeck Binary Search
                            </button>
                            <button
                              type="button"
                              onClick={() => setPromptInput('Build a complete learning pathway for Algorithms')}
                              className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:border-blue-500"
                            >
                              Parallel Swarm Pathway
                            </button>
                          </div>
                        </div>
                      ) : (
                        messages.map((m) => (
                          <div
                            key={m.id}
                            className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                              m.role === 'user'
                                ? 'border-blue-500/30 bg-blue-50/70 dark:bg-blue-950/20'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-500">
                              <div className="flex items-center gap-2">
                                <span className="uppercase font-semibold">{m.role}</span>
                                {m.metadata?.intent?.intentClass && (
                                  <span className="text-amber-600 dark:text-amber-400">
                                    [{m.metadata.intent.intentClass}]
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {m.model && <span>{m.model}</span>}
                                {m.role === 'assistant' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleSaveMemoryExplicit('Session Takeaway', m.content.slice(0, 300))
                                    }
                                    className="text-blue-600 dark:text-sky-400 hover:underline font-sans font-semibold"
                                  >
                                    Save to Memory
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-200 leading-relaxed">
                              {m.content}
                            </p>
                          </div>
                        ))
                      )}

                      {streamingReply && (
                        <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-xs space-y-1">
                          <p className="font-mono-tabular text-[10px] uppercase text-sky-500 font-semibold">
                            assistant (streaming)
                          </p>
                          <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-200 leading-relaxed">
                            {streamingReply}
                          </p>
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSendMessage();
                      }}
                      className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={runAsPlan}
                            onChange={(e) => setRunAsPlan(e.target.checked)}
                            className="rounded accent-blue-600"
                          />
                          Execute as Multi-Agent Swarm Mission
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowDocBox((v) => !v)}
                          className="text-blue-600 dark:text-sky-400 hover:underline font-semibold"
                        >
                          {showDocBox ? 'Hide Reference Text' : '+ Attach Isolated Study Text'}
                        </button>
                      </div>

                      {showDocBox && (
                        <textarea
                          rows={2}
                          value={untrustedDoc}
                          onChange={(e) => setUntrustedDoc(e.target.value)}
                          placeholder="Paste study excerpts (isolated in untrusted data delimiters against prompt injection)..."
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs"
                        />
                      )}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          data-testid="nexus-prime-input"
                          value={promptInput}
                          onChange={(e) => setPromptInput(e.target.value)}
                          placeholder="Ask TITAN or command a mission (quizzes, 3D Holodeck, study pathways)..."
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                        />
                        {isStreaming ? (
                          <button
                            type="button"
                            onClick={handleCancelStream}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            <Square className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        ) : (
                          <button
                            type="submit"
                            data-testid="nexus-prime-send"
                            disabled={!promptInput.trim()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Send
                          </button>
                        )}
                      </div>
                    </form>
                  </section>
                </div>

                {/* TITAN Mission Control Timeline with Step Reorder & Verification Criteria */}
                {activeTask && (
                  <section
                    data-testid="nexus-prime-task-panel"
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                          TITAN Mission Control · {activeTask.goal}
                        </h3>
                        <p className="font-mono-tabular text-[11px] text-slate-500">
                          State: {activeTask.state} · {activeTask.steps.length} step(s) ·{' '}
                          {activeTask.handoffLog?.length || 0} Swarm handoff(s)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="mission-inspect-toggle"
                          onClick={() => setShowMissionInspector((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold"
                        >
                          {showMissionInspector ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          Criteria &amp; Handoffs
                        </button>
                        {activeTask.state === 'APPROVAL_REQUIRED' && (
                          <button
                            type="button"
                            data-testid="nexus-prime-approve-btn"
                            onClick={() => void handleTaskAction(activeTask.id, 'approve')}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve &amp; Execute
                          </button>
                        )}
                        {(activeTask.state === 'EXECUTING' || activeTask.state === 'APPROVAL_REQUIRED') && (
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(activeTask.id, 'interrupt')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Pause className="w-3 h-3" />
                            Pause
                          </button>
                        )}
                        {(activeTask.state === 'ERROR' || activeTask.state === 'INTERRUPTED') && (
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(activeTask.id, 'retry')}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Retry / Resume
                          </button>
                        )}
                        {activeTask.state !== 'COMPLETED' && activeTask.state !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(activeTask.id, 'cancel')}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 px-2.5 py-1.5 text-xs font-semibold text-red-600"
                          >
                            <XCircle className="w-3 h-3" />
                            Cancel Mission
                          </button>
                        )}
                      </div>
                    </div>

                    {showMissionInspector && (
                      <div
                        data-testid="mission-criteria-drawer"
                        className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 text-xs"
                      >
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">Completion Criteria</p>
                          {(activeTask.completionCriteria || []).map((c, idx) => (
                            <p key={idx} className="text-[11px] text-slate-600 dark:text-slate-300">• {c}</p>
                          ))}
                        </div>
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            Swarm Handoff Audit ({activeTask.handoffLog?.length || 0})
                          </p>
                          {(activeTask.handoffLog || []).slice(-4).map((h, idx) => (
                            <p key={idx} className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                              Wave {h.wave} · {h.agentRole} → {h.toolName} ({h.status})
                            </p>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeTask.state === 'APPROVAL_REQUIRED' && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                        <strong>Explicit User Confirmation Required:</strong> {activeTask.approvalReason}
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {activeTask.steps.map((step, sIdx) => (
                        <div
                          key={step.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-tabular text-[11px] font-bold text-slate-400">
                                0{step.stepIndex + 1}
                              </span>
                              {editingStepId === step.id ? (
                                <input
                                  type="text"
                                  value={editingStepTitle}
                                  onChange={(e) => setEditingStepTitle(e.target.value)}
                                  className="rounded border border-blue-500 bg-white dark:bg-slate-900 px-2 py-0.5 text-xs"
                                />
                              ) : (
                                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {step.title}
                                </span>
                              )}
                              <span className="font-mono-tabular text-[10px] text-slate-500">
                                [{step.agentRole} · {step.toolName}]
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono-tabular text-[10px] font-semibold uppercase ${
                                  step.status === 'completed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : step.status === 'approval_required'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : step.status === 'failed'
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-500'
                                }`}
                              >
                                {step.status}
                              </span>

                              {step.status !== 'completed' && step.status !== 'cancelled' && (
                                <>
                                  {sIdx > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => void handleReorderStep(activeTask.id, step.id, 'up')}
                                      title="Move step up"
                                      className="p-0.5 text-slate-400 hover:text-blue-600"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {sIdx < activeTask.steps.length - 1 && (
                                    <button
                                      type="button"
                                      onClick={() => void handleReorderStep(activeTask.id, step.id, 'down')}
                                      title="Move step down"
                                      className="p-0.5 text-slate-400 hover:text-blue-600"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {editingStepId === step.id ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleSaveStepEdit(activeTask.id, step.id, { title: editingStepTitle })
                                      }
                                      className="text-emerald-600 font-semibold"
                                    >
                                      Save
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingStepId(step.id);
                                        setEditingStepTitle(step.title);
                                      }}
                                      className="text-blue-600 dark:text-sky-400 hover:underline"
                                    >
                                      Edit
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleSaveStepEdit(activeTask.id, step.id, {
                                        skip: step.status !== 'skipped',
                                      })
                                    }
                                    className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                  >
                                    {step.status === 'skipped' ? 'Restore' : 'Skip'}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {step.verificationNotes || step.errorMessage || step.description}
                          </p>
                        </div>
                      ))}
                    </div>

                    {activeTask.completionSummary && (
                      <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs space-y-1.5">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                          Verified Completion Summary
                        </p>
                        <p className="text-slate-700 dark:text-slate-200">{activeTask.completionSummary}</p>
                        {activeTask.nextSteps.length > 0 && (
                          <ul className="list-disc pl-4 text-[11px] text-slate-600 dark:text-slate-300">
                            {activeTask.nextSteps.map((ns, i) => (
                              <li key={i}>{ns}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}

            {tab === 'holodeck' && (
              <TitanHolodeckPanel
                initialScenes={holodeckScenes}
                onSceneChanged={() => void refreshAllTelemetry()}
              />
            )}

            {tab === 'skill_forge' && (
              <TitanSkillForgePanel
                initialSkills={forgedSkills}
                onSkillChanged={() => void refreshAllTelemetry()}
              />
            )}

            {tab === 'council' && (
              <TitanTruthAndSwarmPanel
                swarmRoles={swarmRoles}
                tools={tools}
                initialAudits={truthAudits}
                auditLog={auditLog}
                onRefreshAudit={() => void refreshAllTelemetry()}
                onRequireAuth={onRequireAuth}
              />
            )}

            {tab === 'memory_palace' && (
              <TitanMemoryPalacePanel
                initialData={memoryPalace}
                onChanged={() => void refreshAllTelemetry()}
                onExportJson={handleExportMemory}
              />
            )}

            {tab === 'multimodal' && (
              <div className="space-y-6">
                <NexusVoiceDock
                  mode={(personalization?.mode as NexusModeId) || 'tutor'}
                  voiceName={personalization?.voiceName || 'Zephyr'}
                  speakingRate={personalization?.speakingRate || 1.0}
                  voiceAllowed={permissionMap.get('voice_live') ?? true}
                  aiConfigured={aiConfigured}
                  onAudioLevelChange={setAudioLevel}
                  onVisualStateHint={setVisualHint}
                  onUpdateVoicePrefs={(patch) =>
                    void handleSavePersonalization(patch as Partial<PersonalizationProfile>)
                  }
                />
                <NexusVisionPanel
                  visionAllowed={permissionMap.get('vision_analyze') ?? true}
                  onDraftQuizCreated={() => onQuizCatalogChanged?.()}
                />
              </div>
            )}

            {tab === 'mesh_guardian' && (
              <TitanMeshGuardianPanel
                initialConnectors={connectors}
                initialGuardian={guardian}
                desktopCompanionSpec={desktopSpec}
                onEmergencyStopped={() => void refreshAllTelemetry()}
              />
            )}

            {tab === 'governance' && (
              <div className="space-y-6">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                      Least-Privilege Permission Controls
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Revoking any scope immediately enforces server-side rejection across tools, vision, voice, and memory writes.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {permissions.map((perm) => (
                      <div
                        key={perm.scope}
                        className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{perm.label}</p>
                          <p className="text-[11px] text-slate-500">{perm.description}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={perm.granted}
                          data-testid={`perm-toggle-${perm.scope}`}
                          onClick={() => void handleTogglePermission(perm.scope, !perm.granted)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0 transition-colors ${
                            perm.granted
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {perm.granted ? 'Granted' : 'Revoked'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>

                {memory && (
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                          4-Layer Separated Memory Governance
                        </h3>
                        <p className="text-xs text-slate-500">
                          Manage explicit persistent memory additions or open the 3D Memory Palace to edit/delete saved nodes.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleExportMemory}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Memory JSON
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <input
                        type="text"
                        value={memTopic}
                        onChange={(e) => setMemTopic(e.target.value)}
                        placeholder="Topic (e.g. Calculus Chain Rule)"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                      />
                      <input
                        type="text"
                        value={memContent}
                        onChange={(e) => setMemContent(e.target.value)}
                        placeholder="Approved study note..."
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveMemoryExplicit(memTopic, memContent)}
                        className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve &amp; Save
                      </button>
                    </div>
                  </section>
                )}
              </div>
            )}

            {tab === 'personalization' && personalization && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    TITAN Deck, Avatar &amp; Learning Preferences
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Customize deck density, 3D TITAN Avatar finish, communication tone, motion fidelity, voice speed, and memory retention.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold">Deck Layout</span>
                    <select
                      value={personalization.deckLayout}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          deckLayout: e.target.value as PersonalizationProfile['deckLayout'],
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="cinematic">Cinematic Command Deck</option>
                      <option value="compact">Compact Focus Deck</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold">TITAN Avatar Finish</span>
                    <select
                      value={personalization.avatarFinish}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          avatarFinish: e.target.value as TitanAvatarFinish,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="obsidian">Obsidian Dark Steel</option>
                      <option value="sapphire">Sapphire Cobalt</option>
                      <option value="amber">Solar Brass</option>
                      <option value="emerald">Emerald Carbon</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold">Visual Core Motion</span>
                    <select
                      value={personalization.motionLevel}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          motionLevel: e.target.value as PersonalizationProfile['motionLevel'],
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="full">Full 3D WebGL</option>
                      <option value="reduced">Reduced Motion</option>
                      <option value="2d">2D Canvas Lightweight</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold">Tone Style</span>
                    <select
                      value={personalization.toneStyle}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          toneStyle: e.target.value as PersonalizationProfile['toneStyle'],
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="concise">Concise</option>
                      <option value="balanced">Balanced</option>
                      <option value="socratic">Socratic</option>
                      <option value="encouraging">Encouraging</option>
                      <option value="rigorous">Rigorous</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold">Detail Level</span>
                    <select
                      value={personalization.detailLevel}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          detailLevel: e.target.value as PersonalizationProfile['detailLevel'],
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="brief">Brief</option>
                      <option value="balanced">Balanced</option>
                      <option value="deep">Deep Technical</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold">Proactivity Controls</span>
                    <select
                      value={personalization.proactivityLevel}
                      onChange={(e) =>
                        void handleSavePersonalization({
                          proactivityLevel: e.target.value as PersonalizationProfile['proactivityLevel'],
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                    >
                      <option value="off">Off (Silent)</option>
                      <option value="opt_in">Opt-In Suggestions</option>
                      <option value="active">Active Study Coaching</option>
                    </select>
                  </label>
                </div>
              </section>
            )}
          </div>

          {/* Right Intelligence Rail */}
          <aside className={`${isCompactDeck ? 'lg:col-span-3' : 'lg:col-span-4'} space-y-5 lg:sticky lg:top-20`}>
            <NexusVisualCore
              visualState={visualState}
              audioLevel={audioLevel}
              motionMode={personalization?.motionLevel || 'full'}
              avatarFinish={personalization?.avatarFinish || 'obsidian'}
              visible={personalization?.showAvatar ?? true}
              expanded={avatarExpanded}
              onChangeMotionMode={(m) => void handleSavePersonalization({ motionLevel: m })}
              onChangeAvatarFinish={(f) => void handleSavePersonalization({ avatarFinish: f })}
              onToggleVisibility={() =>
                void handleSavePersonalization({ showAvatar: !(personalization?.showAvatar ?? true) })
              }
              onToggleExpanded={() => setAvatarExpanded((v) => !v)}
            />

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 text-blue-600" />
                  Proactive Study Intelligence
                </h3>
                <span className="font-mono-tabular text-[10px] text-slate-400">
                  {personalization?.proactivityLevel || 'opt_in'}
                </span>
              </div>

              {proactiveRecs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Proactive recommendations are paused under your governance or proactivity preferences.
                </p>
              ) : (
                <div className="space-y-2">
                  {proactiveRecs.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase text-blue-600 dark:text-sky-400">
                          {rec.category}
                        </span>
                        <span className="font-mono-tabular text-[10px] text-slate-400 uppercase">
                          {rec.priority}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{rec.title}</p>
                      <p className="text-[11px] text-slate-500">{rec.rationale}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setTab('assistant');
                          void handleSendMessage(rec.suggestedGoal, true);
                        }}
                        className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                      >
                        Launch Recommended Action →
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
