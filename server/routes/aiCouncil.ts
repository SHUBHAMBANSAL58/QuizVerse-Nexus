import { Router, type Response } from 'express';
import { db } from '../db';
import { rateLimit, requireAuth, type AuthedRequest } from '../auth';
import { COUNCIL_AGENT_SPECS, runNexusAiCouncil } from '../aiCouncil';
import { getAiRouterTelemetrySnapshot, isFeatureEnabled } from '../observability';
import {
  NEXUS_ORCHESTRATED_AGENTS,
  OrchestratorError,
  executeNexusAgent,
  type OrchestratorAgentId,
} from '../nexusOrchestrator';
import type { CostPreference, TaskComplexity } from '../aiRouter';
import type { DifficultyLevel } from '../../src/types/quiz';
import type { BloomCognitiveLevel } from '../../src/lib/biasVetting';

const ALLOWED_BLOOM_LEVELS: BloomCognitiveLevel[] = [
  'remember',
  'understand',
  'apply',
  'analyze',
  'evaluate',
  'create',
];

const ALLOWED_COST_PREFS = new Set<CostPreference>(['economy', 'balanced', 'quality']);

function parseArchitectInputs(body: Record<string, unknown> | undefined) {
  const topic = String(body?.topic || '').trim();
  const sourceText = String(body?.sourceText || '').trim();
  const difficulty = (['beginner', 'intermediate', 'advanced'].includes(String(body?.difficulty))
    ? String(body?.difficulty)
    : 'intermediate') as DifficultyLevel;
  const rawBloom = String(body?.cognitiveLevel || 'apply').toLowerCase() as BloomCognitiveLevel;
  const cognitiveLevel: BloomCognitiveLevel = ALLOWED_BLOOM_LEVELS.includes(rawBloom) ? rawBloom : 'apply';
  const rawCost = String(body?.costPreference || 'balanced').toLowerCase() as CostPreference;
  const costPreference: CostPreference = ALLOWED_COST_PREFS.has(rawCost) ? rawCost : 'balanced';
  const learningObjectives = Array.isArray(body?.learningObjectives)
    ? (body.learningObjectives as unknown[]).map((o) => String(o).trim()).filter(Boolean).slice(0, 6)
    : typeof body?.learningObjectives === 'string'
      ? body.learningObjectives
          .split(/[\n;]+/)
          .map((o) => o.trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];
  const count = Math.min(6, Math.max(1, Number(body?.count) || 3));
  return { topic, sourceText, difficulty, cognitiveLevel, costPreference, learningObjectives, count };
}

export function createAiCouncilRouter(): Router {
  const router = Router();

  router.get('/ai/council/agents', (_req, res: Response) => {
    res.json({ agents: COUNCIL_AGENT_SPECS });
  });

  router.get('/ai/orchestrator/agents', (_req, res: Response) => {
    res.json({ agents: NEXUS_ORCHESTRATED_AGENTS });
  });

  router.get('/ai/router/telemetry', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({ telemetry: getAiRouterTelemetrySnapshot() });
  });

  router.get('/ai/council/runs', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT id, topic, mode, status, latency_ms as latencyMs, created_at as createdAt, agent_trace_json as agentTraceJson
        FROM ai_council_runs
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 15
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const runs = rows.map((r) => {
      let agentTrace: unknown[] = [];
      try {
        agentTrace = JSON.parse(String(r.agentTraceJson || '[]')) as unknown[];
      } catch {
        agentTrace = [];
      }
      return {
        id: String(r.id),
        topic: String(r.topic),
        mode: String(r.mode),
        status: String(r.status),
        latencyMs: Number(r.latencyMs || 0),
        createdAt: String(r.createdAt),
        agentTrace,
      };
    });
    res.json({ runs });
  });

  router.post(
    '/ai/orchestrator/execute',
    requireAuth,
    rateLimit('ai', 10, 60_000),
    async (req: AuthedRequest, res: Response) => {
      const agentId = String(req.body?.agentId || '').trim() as OrchestratorAgentId;
      const validIds = new Set(NEXUS_ORCHESTRATED_AGENTS.map((a) => a.id));
      if (!validIds.has(agentId)) {
        return res.status(400).json({
          error: `Unsupported agentId "${agentId}". Valid agents: ${Array.from(validIds).join(', ')}.`,
        });
      }

      const rawCost = String(req.body?.costPreference || 'balanced').toLowerCase() as CostPreference;
      const costPreference: CostPreference = ALLOWED_COST_PREFS.has(rawCost) ? rawCost : 'balanced';
      const rawComplex = String(req.body?.complexityTier || '').toLowerCase();
      const complexityTier: TaskComplexity | undefined =
        rawComplex === 'low' || rawComplex === 'medium' || rawComplex === 'high'
          ? (rawComplex as TaskComplexity)
          : undefined;

      try {
        const execution = await executeNexusAgent({
          userId: req.user!.id,
          userRole: req.user!.role,
          agentId,
          input: (req.body?.input as Record<string, unknown> | undefined) ?? (req.body as Record<string, unknown>),
          costPreference,
          complexityTier,
        });
        res.json({ execution });
      } catch (err) {
        if (err instanceof OrchestratorError) {
          return res.status(err.statusCode).json({ error: err.message, details: err.details });
        }
        const msg = err instanceof Error ? err.message : 'Agent orchestration failed.';
        if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
          return res.status(503).json({
            error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to run orchestrated agents.',
          });
        }
        res.status(502).json({ error: `Nexus Orchestrator error: ${msg}` });
      }
    },
  );

  const handleCouncilExecution = async (
    req: AuthedRequest,
    res: Response,
    mode: 'quiz_pipeline' | 'question_architect',
  ) => {
    if (!isFeatureEnabled('ai_council_enabled')) {
      return res.status(403).json({ error: 'Nexus AI Council 2.0 is currently disabled by administrator.' });
    }

    const { topic, sourceText, difficulty, cognitiveLevel, costPreference, learningObjectives, count } =
      parseArchitectInputs(req.body as Record<string, unknown> | undefined);

    if (!topic && !sourceText && learningObjectives.length === 0) {
      return res
        .status(400)
        .json({ error: 'Provide a topic, learning objectives, or study notes to run the Question Architect.' });
    }

    try {
      const existingRows = db
        .prepare('SELECT title FROM questions ORDER BY created_at DESC LIMIT 150')
        .all() as Array<{ title: string }>;
      const existingTitles = existingRows.map((r) => r.title);

      const runResult = await runNexusAiCouncil({
        userId: req.user!.id,
        topic: topic || learningObjectives[0] || 'Provided Study Material',
        sourceText,
        difficulty,
        cognitiveLevel,
        learningObjectives,
        count,
        existingTitles,
        mode,
        costPreference,
      });

      res.json({ run: runResult });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Council orchestration failed.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to run AI Council 2.0.',
        });
      }
      res.status(502).json({ error: `AI Council error: ${msg}` });
    }
  };

  router.post('/ai/council/run', requireAuth, rateLimit('ai', 6, 60_000), (req: AuthedRequest, res: Response) =>
    void handleCouncilExecution(req, res, 'quiz_pipeline'),
  );

  router.post('/ai/council/architect', requireAuth, rateLimit('ai', 6, 60_000), (req: AuthedRequest, res: Response) =>
    void handleCouncilExecution(req, res, 'question_architect'),
  );

  return router;
}
