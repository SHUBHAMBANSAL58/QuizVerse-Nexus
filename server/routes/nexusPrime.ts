import { Router, type Response } from 'express';
import { rateLimit, requireAuth, type AuthedRequest } from '../auth';
import {
  NEXUS_COUNCIL_ROLES,
  NEXUS_MODE_PROFILES,
  NEXUS_TOOL_REGISTRY,
  type NexusModeId,
  type NexusPermissionScope,
} from '../../src/lib/nexusPrimeCore';
import {
  TITAN_DESKTOP_COMPANION_SPEC,
  TITAN_OPERATION_MODES,
  TITAN_SWARM_ROLES,
} from '../../src/lib/titanEngines';
import type { HolodeckPresetId } from '../../src/lib/titanHolodeck';
import type { SkillForgeKind } from '../../src/lib/titanSkillForge';
import {
  getPersonalizationProfile,
  getSeparatedMemoryOverview,
  listUserPermissions,
  setUserPermissionScope,
  updatePersonalizationProfile,
  type AnyNexusModeId,
} from '../nexusPrime/permissions';
import { executeTypedNexusTool } from '../nexusPrime/toolExecutor';
import {
  analyzeNexusPrimeVision,
  approveAndSaveMemory,
  approveTaskSteps,
  cancelTask,
  createAndPlanTask,
  createConversation,
  createDraftQuizFromVision,
  deleteConversation,
  getConversationDetail,
  getGuardianStatus,
  getProactiveRecommendations,
  getTaskDetail,
  isAiKeyConfigured,
  listConversations,
  listTasks,
  listToolAuditLog,
  pauseOrInterruptTask,
  reorderTaskStep,
  retryFailedStep,
  streamNexusPrimeChatTurn,
  summarizeConversation,
  synthesizeNexusPrimeSpeech,
  transcribeNexusPrimeAudio,
  triggerGuardianEmergencyStop,
  updateTaskStep,
} from '../nexusPrime/orchestrator';
import {
  approveAndPublishForgedSkill,
  checkConnectorHealth,
  createForgedSkill,
  createOrGenerateHolodeckScene,
  deleteApprovedMemory,
  getMemoryPalaceOverview,
  getSharedHolodeckScene,
  listCommandMeshConnectors,
  listForgedSkills,
  listHolodeckScenes,
  listTruthAudits,
  registerCommandMeshConnector,
  revokeCommandMeshConnector,
  runAndPersistTruthAudit,
  saveAndShareHolodeckScene,
  updateApprovedMemory,
} from '../nexusPrime/titanServices';

const ALLOWED_VISION_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_AUDIO_MIMES = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/mpeg']);

export function createNexusPrimeRouter(): Router {
  const router = Router();

  // Bootstrap full NEXUS PRIME — TITAN PROTOCOL ∞ workspace state for authenticated user
  router.get('/nexus-prime/bootstrap', requireAuth, (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const conversations = listConversations(userId);
    const activeConvId = typeof conversations[0] === 'object' && conversations[0]
      ? String((conversations[0] as { id: string }).id)
      : undefined;

    res.json({
      aiConfigured: isAiKeyConfigured(),
      modes: NEXUS_MODE_PROFILES,
      titanModes: TITAN_OPERATION_MODES,
      councilRoles: NEXUS_COUNCIL_ROLES,
      swarmRoles: TITAN_SWARM_ROLES,
      tools: NEXUS_TOOL_REGISTRY,
      permissions: listUserPermissions(userId),
      personalization: getPersonalizationProfile(userId),
      conversations,
      tasks: listTasks(userId),
      memory: getSeparatedMemoryOverview(userId, activeConvId),
      proactive: getProactiveRecommendations(userId),
      auditLog: listToolAuditLog(userId),
      guardian: getGuardianStatus(userId),
      holodeckScenes: listHolodeckScenes(userId),
      forgedSkills: listForgedSkills(userId),
      connectors: listCommandMeshConnectors(userId),
      truthAudits: listTruthAudits(userId),
      memoryPalace: getMemoryPalaceOverview(userId),
      desktopCompanionSpec: TITAN_DESKTOP_COMPANION_SPEC,
    });
  });

  // Conversations CRUD + summarization
  router.get('/nexus-prime/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ conversations: listConversations(req.user!.id) });
  });

  router.post('/nexus-prime/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
    const conv = createConversation(req.user!.id, {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      mode: typeof req.body?.mode === 'string' ? (req.body.mode as AnyNexusModeId) : undefined,
    });
    res.status(201).json({ conversation: conv });
  });

  router.get('/nexus-prime/conversations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const detail = getConversationDetail(req.user!.id, String(req.params.id));
    if (!detail) return res.status(404).json({ error: 'Conversation not found.' });
    res.json(detail);
  });

  router.delete('/nexus-prime/conversations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const ok = deleteConversation(req.user!.id, String(req.params.id));
    if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
    res.json({ ok: true });
  });

  router.post('/nexus-prime/conversations/:id/summarize', requireAuth, async (req: AuthedRequest, res: Response) => {
    const summary = await summarizeConversation(req.user!.id, String(req.params.id));
    if (!summary) return res.status(404).json({ error: 'Conversation not found.' });
    res.json(summary);
  });

  // Streaming SSE Chat & Goal Turn with AbortController cancellation
  router.post('/nexus-prime/chat/stream', requireAuth, rateLimit('nexus_chat', 40, 60_000), async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    let conversationId = String(req.body?.conversationId || '').trim();
    const message = String(req.body?.message || '').trim();

    if (!message) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    if (!conversationId) {
      const created = createConversation(userId, {
        title: message.slice(0, 56),
        mode: typeof req.body?.mode === 'string' ? (req.body.mode as AnyNexusModeId) : undefined,
      });
      conversationId = created.id;
    } else if (!getConversationDetail(userId, conversationId)) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const emit = (event: string, data: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify({ conversationId, ...data })}\n\n`);
    };

    try {
      await streamNexusPrimeChatTurn({
        userId,
        userRole: req.user!.role,
        conversationId,
        message,
        mode: typeof req.body?.mode === 'string' ? (req.body.mode as AnyNexusModeId) : undefined,
        untrustedDocument: typeof req.body?.untrustedDocument === 'string' ? req.body.untrustedDocument : undefined,
        runGoalAsTask: Boolean(req.body?.runGoalAsTask),
        signal: controller.signal,
        emit,
      });
    } catch (err) {
      emit('error', { error: err instanceof Error ? err.message : 'Streaming failed.', state: 'ERROR' });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Goal Decomposition Tasks, Approval Gates, Editing, Pause/Interrupt & Cancel
  router.get('/nexus-prime/tasks', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ tasks: listTasks(req.user!.id) });
  });

  router.post('/nexus-prime/tasks', requireAuth, async (req: AuthedRequest, res: Response) => {
    const goal = String(req.body?.goal || '').trim();
    if (goal.length < 3) {
      return res.status(400).json({ error: 'Goal description must be at least 3 characters.' });
    }
    try {
      const task = await createAndPlanTask({
        userId: req.user!.id,
        userRole: req.user!.role,
        conversationId: typeof req.body?.conversationId === 'string' ? req.body.conversationId : null,
        goal,
        mode: typeof req.body?.mode === 'string' ? (req.body.mode as AnyNexusModeId) : undefined,
        requestedQuizId: typeof req.body?.requestedQuizId === 'string' ? req.body.requestedQuizId : undefined,
        autoExecute: req.body?.autoExecute !== false,
      });
      res.status(201).json({ task });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to plan task.' });
    }
  });

  router.get('/nexus-prime/tasks/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const task = getTaskDetail(req.user!.id, String(req.params.id));
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    res.json({ task });
  });

  router.patch('/nexus-prime/tasks/:id/steps/:stepId', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const task = updateTaskStep({
        taskId: String(req.params.id),
        stepId: String(req.params.stepId),
        userId: req.user!.id,
        patch: {
          title: typeof req.body?.title === 'string' ? req.body.title : undefined,
          args: req.body?.args && typeof req.body.args === 'object' ? (req.body.args as Record<string, unknown>) : undefined,
          skip: typeof req.body?.skip === 'boolean' ? req.body.skip : undefined,
        },
      });
      res.json({ task });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update step.';
      res.status(msg.includes('not found') ? 404 : 400).json({ error: msg });
    }
  });

  router.post('/nexus-prime/tasks/:id/approve', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const task = await approveTaskSteps({
        taskId: String(req.params.id),
        userId: req.user!.id,
        userRole: req.user!.role,
        stepIds: Array.isArray(req.body?.stepIds) ? req.body.stepIds.map(String) : undefined,
      });
      res.json({ task });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to approve step.';
      res.status(msg.includes('not found') ? 404 : 400).json({ error: msg });
    }
  });

  router.post('/nexus-prime/tasks/:id/interrupt', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const task = pauseOrInterruptTask(req.user!.id, String(req.params.id));
      res.json({ task });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Task not found.' });
    }
  });

  router.post('/nexus-prime/tasks/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const task = cancelTask(req.user!.id, String(req.params.id));
      res.json({ task });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Task not found.' });
    }
  });

  router.post('/nexus-prime/tasks/:id/reorder', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const direction = req.body?.direction === 'up' ? 'up' : 'down';
      const stepId = String(req.body?.stepId || '').trim();
      if (!stepId) return res.status(400).json({ error: 'stepId is required.' });
      const task = reorderTaskStep({
        taskId: String(req.params.id),
        stepId,
        userId: req.user!.id,
        direction,
      });
      res.json({ task });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reorder step.';
      res.status(msg.includes('not found') ? 404 : 400).json({ error: msg });
    }
  });

  router.post('/nexus-prime/tasks/:id/retry', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const task = await retryFailedStep({
        taskId: String(req.params.id),
        userId: req.user!.id,
        userRole: req.user!.role,
      });
      res.json({ task });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Retry failed.' });
    }
  });

  // Direct Typed Tool Execution Endpoint (with allowlist + scope + approval + idempotency verification)
  router.post('/nexus-prime/tools/:toolName', requireAuth, async (req: AuthedRequest, res: Response) => {
    const toolName = String(req.params.toolName || '').trim();
    const args = req.body?.args && typeof req.body.args === 'object' ? (req.body.args as Record<string, unknown>) : {};
    const outcome = await executeTypedNexusTool(toolName, args, {
      userId: req.user!.id,
      userRole: req.user!.role,
      idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      explicitlyApproved: Boolean(req.body?.explicitlyApproved),
    });

    if (outcome.status === 'blocked_permission') {
      return res.status(403).json(outcome);
    }
    if (outcome.status === 'pending_approval') {
      return res.status(202).json(outcome);
    }
    if (!outcome.ok) {
      return res.status(400).json(outcome);
    }
    res.json(outcome);
  });

  // Multimodal Vision Analysis & Draft Creation
  router.post('/nexus-prime/vision/analyze', requireAuth, rateLimit('nexus_vision', 20, 60_000), async (req: AuthedRequest, res: Response) => {
    const imageBase64 = String(req.body?.imageBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'image/png').toLowerCase();
    if (!ALLOWED_VISION_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Only PNG, JPEG, and WebP images are supported.' });
    }
    if (!imageBase64 || imageBase64.length > 6_500_000) {
      return res.status(400).json({ error: 'Valid image payload under 6MB is required.' });
    }

    try {
      const analysis = await analyzeNexusPrimeVision({
        userId: req.user!.id,
        imageBase64,
        mimeType,
        topicHint: typeof req.body?.topicHint === 'string' ? req.body.topicHint : undefined,
        focusPrompt: typeof req.body?.focusPrompt === 'string' ? req.body.focusPrompt : undefined,
      });
      res.json(analysis);
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      const msg = err instanceof Error ? err.message : 'Vision analysis failed.';
      if (status === 403) return res.status(403).json({ error: msg });
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          code: 'KEY_NOT_CONFIGURED',
          error: 'GEMINI_API_KEY is not configured for multimodal Vision analysis.',
        });
      }
      res.status(502).json({ error: msg });
    }
  });

  router.post('/nexus-prime/vision/to-questions', requireAuth, async (req: AuthedRequest, res: Response) => {
    const components = Array.isArray(req.body?.components) ? req.body.components : [];
    if (components.length === 0) {
      return res.status(400).json({ error: 'Provide at least one extracted visual component to save.' });
    }
    try {
      const created = await createDraftQuizFromVision({
        userId: req.user!.id,
        userRole: req.user!.role,
        title: String(req.body?.title || 'Vision Practice Assessment'),
        topic: String(req.body?.topic || 'Visual STEM'),
        components,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save vision questions.' });
    }
  });

  // TTS & Audio Transcription
  router.post('/nexus-prime/tts', requireAuth, rateLimit('nexus_tts', 25, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const audio = await synthesizeNexusPrimeSpeech({
        userId: req.user!.id,
        text: String(req.body?.text || ''),
        voiceName: typeof req.body?.voiceName === 'string' ? req.body.voiceName : undefined,
      });
      res.json(audio);
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      const msg = err instanceof Error ? err.message : 'Speech synthesis failed.';
      if (status === 403) return res.status(403).json({ error: msg });
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          code: 'KEY_NOT_CONFIGURED',
          fallback: 'browser_speech',
          error: 'GEMINI_API_KEY is not configured for neural TTS.',
        });
      }
      res.status(502).json({ error: msg });
    }
  });

  router.post('/nexus-prime/transcribe', requireAuth, rateLimit('nexus_transcribe', 20, 60_000), async (req: AuthedRequest, res: Response) => {
    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Unsupported audio MIME format.' });
    }
    if (!audioBase64 || audioBase64.length > 12_000_000) {
      return res.status(400).json({ error: 'Valid audio payload under 10MB is required.' });
    }
    try {
      const out = await transcribeNexusPrimeAudio({
        userId: req.user!.id,
        audioBase64,
        mimeType,
      });
      res.json(out);
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      const msg = err instanceof Error ? err.message : 'Transcription failed.';
      if (status === 403) return res.status(403).json({ error: msg });
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          code: 'KEY_NOT_CONFIGURED',
          error: 'GEMINI_API_KEY is not configured for audio transcription.',
        });
      }
      res.status(502).json({ error: msg });
    }
  });

  // Permissions Governance
  router.get('/nexus-prime/permissions', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ permissions: listUserPermissions(req.user!.id) });
  });

  router.patch('/nexus-prime/permissions/:scope', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const permissions = setUserPermissionScope(
        req.user!.id,
        String(req.params.scope) as NexusPermissionScope,
        Boolean(req.body?.granted),
      );
      res.json({ permissions });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid permission scope.' });
    }
  });

  // Personalization
  router.get('/nexus-prime/personalization', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ personalization: getPersonalizationProfile(req.user!.id) });
  });

  router.put('/nexus-prime/personalization', requireAuth, (req: AuthedRequest, res: Response) => {
    const next = updatePersonalizationProfile(req.user!.id, req.body || {});
    res.json({ personalization: next });
  });

  // 4-Layer Separated Memory & Explicit Approval
  router.get('/nexus-prime/memory', requireAuth, (req: AuthedRequest, res: Response) => {
    const convId = typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
    res.json(getSeparatedMemoryOverview(req.user!.id, convId));
  });

  router.post('/nexus-prime/memory/approve', requireAuth, (req: AuthedRequest, res: Response) => {
    const topic = String(req.body?.topic || '').trim();
    const content = String(req.body?.content || '').trim();
    if (!topic || !content) {
      return res.status(400).json({ error: 'Topic and content are required.' });
    }
    try {
      const rawMemType = String(req.body?.memoryType || 'topic_note');
      const allowedMemType = (
        rawMemType === 'goal' ||
        rawMemType === 'misconception' ||
        rawMemType === 'preference' ||
        rawMemType === 'revision_plan'
          ? rawMemType
          : 'topic_note'
      ) as 'goal' | 'topic_note' | 'misconception' | 'preference' | 'revision_plan';
      const saved = approveAndSaveMemory({
        userId: req.user!.id,
        topic,
        content,
        memoryType: allowedMemType,
        explicitUserApproval: Boolean(req.body?.explicitUserApproval),
        retentionDays: typeof req.body?.retentionDays === 'number' ? req.body.retentionDays : undefined,
      });
      res.status(201).json({ memory: saved });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      res.status(status === 403 ? 403 : 400).json({
        error: err instanceof Error ? err.message : 'Unable to save memory.',
      });
    }
  });

  // Proactive Intelligence & Council Roles & Tool Audit
  router.get('/nexus-prime/proactive', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json(getProactiveRecommendations(req.user!.id));
  });

  router.get('/nexus-prime/council', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({
      roles: NEXUS_COUNCIL_ROLES,
      swarmRoles: TITAN_SWARM_ROLES,
      auditLog: listToolAuditLog(req.user!.id),
    });
  });

  // TITAN Guardian Health & Emergency Stop
  router.get('/nexus-prime/guardian/status', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ guardian: getGuardianStatus(req.user!.id) });
  });

  router.post('/nexus-prime/guardian/emergency-stop', requireAuth, (req: AuthedRequest, res: Response) => {
    const stopped = triggerGuardianEmergencyStop(req.user!.id);
    res.json({
      ...stopped,
      guardian: getGuardianStatus(req.user!.id),
      tasks: listTasks(req.user!.id),
    });
  });

  // TITAN Truth Engine Verification
  router.get('/nexus-prime/truth/audits', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ audits: listTruthAudits(req.user!.id) });
  });

  router.post('/nexus-prime/truth/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const subject = String(req.body?.subject || '').trim();
    if (!subject) return res.status(400).json({ error: 'Verification subject is required.' });
    const claims = Array.isArray(req.body?.claims)
      ? req.body.claims.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : typeof req.body?.claimsText === 'string'
        ? req.body.claimsText
            .split('\n')
            .map((line: string) => line.trim())
            .filter(Boolean)
        : [];
    try {
      const audit = runAndPersistTruthAudit(req.user!.id, {
        userRole: req.user!.role,
        subject,
        taskId: typeof req.body?.taskId === 'string' ? req.body.taskId : null,
        claims,
        sourceText: typeof req.body?.sourceText === 'string' ? req.body.sourceText : undefined,
        quizId: typeof req.body?.quizId === 'string' ? req.body.quizId : undefined,
      });
      res.status(201).json({ audit });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      res.status(status === 403 || status === 404 ? status : 400).json({
        error: err instanceof Error ? err.message : 'Unable to execute truth audit.',
      });
    }
  });

  // TITAN Holodeck 3D Scenes
  router.get('/nexus-prime/holodeck', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ scenes: listHolodeckScenes(req.user!.id) });
  });

  router.post('/nexus-prime/holodeck/generate', requireAuth, (req: AuthedRequest, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt && !req.body?.presetId) {
      return res.status(400).json({ error: 'Prompt or presetId is required.' });
    }
    const scene = createOrGenerateHolodeckScene(req.user!.id, {
      prompt: prompt || String(req.body?.presetId),
      presetId: typeof req.body?.presetId === 'string' ? (req.body.presetId as HolodeckPresetId) : undefined,
      paramValues: req.body?.paramValues && typeof req.body.paramValues === 'object' ? req.body.paramValues : undefined,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
    });
    res.status(201).json({ scene });
  });

  router.post('/nexus-prime/holodeck/:id/save', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const scene = saveAndShareHolodeckScene(req.user!.id, String(req.params.id), {
        share: typeof req.body?.share === 'boolean' ? req.body.share : undefined,
        paramValues: req.body?.paramValues && typeof req.body.paramValues === 'object' ? req.body.paramValues : undefined,
      });
      res.json({ scene });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Holodeck scene not found.' });
    }
  });

  router.get('/nexus-prime/holodeck/shared/:token', (req, res: Response) => {
    const scene = getSharedHolodeckScene(String(req.params.token));
    if (!scene) return res.status(404).json({ error: 'Shared Holodeck scene not found.' });
    res.json({ scene });
  });

  // TITAN Skill Forge
  router.get('/nexus-prime/skill-forge', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ skills: listForgedSkills(req.user!.id) });
  });

  router.post('/nexus-prime/skill-forge/create', requireAuth, (req: AuthedRequest, res: Response) => {
    const requestPrompt = String(req.body?.requestPrompt || '').trim();
    if (requestPrompt.length < 3) {
      return res.status(400).json({ error: 'Describe the widget or learning tool you want to forge.' });
    }
    const skill = createForgedSkill(req.user!.id, {
      requestPrompt,
      kind: typeof req.body?.kind === 'string' ? (req.body.kind as SkillForgeKind) : undefined,
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
    });
    res.status(201).json({ skill });
  });

  router.post('/nexus-prime/skill-forge/:id/publish', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const published = approveAndPublishForgedSkill(
        req.user!.id,
        String(req.params.id),
        Boolean(req.body?.explicitApproval),
      );
      res.json({ skill: published });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to publish skill.' });
    }
  });

  // TITAN Memory Palace 3D & Persistent Memory Editing/Deletion
  router.get('/nexus-prime/memory-palace', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json(getMemoryPalaceOverview(req.user!.id));
  });

  router.patch('/nexus-prime/memory/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const updated = updateApprovedMemory(req.user!.id, String(req.params.id), {
        topic: typeof req.body?.topic === 'string' ? req.body.topic : undefined,
        content: typeof req.body?.content === 'string' ? req.body.content : undefined,
      });
      res.json({ memory: updated });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Memory not found.' });
    }
  });

  router.delete('/nexus-prime/memory/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const deleted = deleteApprovedMemory(req.user!.id, String(req.params.id));
    if (!deleted) return res.status(404).json({ error: 'Memory not found.' });
    res.json({ ok: true });
  });

  // TITAN Command Mesh Connectors (Scoped + Revocable + SSRF Protected)
  router.get('/nexus-prime/connectors', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ connectors: listCommandMeshConnectors(req.user!.id) });
  });

  router.post('/nexus-prime/connectors', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const connector = registerCommandMeshConnector(req.user!.id, {
        provider: String(req.body?.provider || ''),
        label: String(req.body?.label || ''),
        scopes: Array.isArray(req.body?.scopes) ? req.body.scopes.map(String) : undefined,
        endpointUrl: typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl : undefined,
        credentialHint: typeof req.body?.credentialHint === 'string' ? req.body.credentialHint : undefined,
      });
      res.status(201).json({ connector });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to register connector.' });
    }
  });

  router.post('/nexus-prime/connectors/:id/health', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      res.json(checkConnectorHealth(req.user!.id, String(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Connector not found.' });
    }
  });

  router.post('/nexus-prime/connectors/:id/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      res.json(revokeCommandMeshConnector(req.user!.id, String(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Connector not found.' });
    }
  });

  return router;
}
