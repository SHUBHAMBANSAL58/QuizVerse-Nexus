import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from './db';
import {
  clearSessionCookie,
  createSession,
  hashPassword,
  isAdminClaimed,
  logAudit,
  optionalAuth,
  rateLimit,
  requireAuth,
  requireRole,
  setSessionCookie,
  verifyCookieCsrf,
  verifyPassword,
  type AuthedRequest,
} from './auth';
import {
  chatWithNexusStudyBot,
  evaluateTeachBackExplanation,
  generateAiDraftQuestions,
  generateNexusMindExplanation,
  transcribeStudyAudio,
  verifyQuestionDraftWithAi,
} from './aiService';
import { adminAuth } from '../src/lib/firebase-admin';
import { requireFirebaseAuth, type FirebaseAuthRequest } from '../src/middleware/auth';
import { isCloudSqlConfigured } from '../src/db/index';
import { getCloudUserOverview, getOrCreateCloudUser, recordCloudAttempt } from '../src/db/users';
import { createArenaRoom, getArenaRoomSnapshot, listPublicArenaRooms } from './arenaWs';
import { emitDomainEvent } from './observability';
import { createObservabilityRouter } from './routes/observability';
import { createMemoryRouter, recordAttemptMisconceptions } from './routes/memory';
import { createMultimodalRouter } from './routes/multimodal';
import { createAiCouncilRouter } from './routes/aiCouncil';
import { createStudioComposerRouter } from './routes/studioComposer';
import { createResearchRouter } from './routes/research';
import { createPrivacyRouter } from './routes/privacy';
import { createDeveloperRouter } from './routes/developer';
import { createClassroomsRouter } from './routes/classrooms';
import { createQuizVersionSnapshot, createVersionsAndStudioRouter } from './routes/versionsAndStudio';
import { createTournamentsRouter } from './routes/tournaments';
import { createNexusPrimeRouter } from './routes/nexusPrime';
import { createOmniverseRouter } from './routes/omniverse';
import { createPeerStudyRouter } from './routes/peerStudy';
import { createFlashcardsRouter } from './routes/flashcards';
import {
  calculateLevelAndXp,
  computeLearningIntelligence,
  evaluateQuestionResponse,
  scoreAttempt,
} from '../src/lib/assessmentEngine';
import {
  computeBaselineAdaptiveState,
  selectAdaptiveNextQuestion,
  type SessionEvaluationSignal,
} from '../src/lib/adaptiveDifficulty';
import { vetQuestionForBiasAndClarity } from '../src/lib/biasVetting';
import {
  computeClassicalTestTheory,
  selectNextAdaptiveQuestion,
  updateBayesianKnowledgeMastery,
} from '../src/lib/psychometrics';
import {
  computeEffectiveTimerSeconds,
  computeExpertMultiplier,
} from '../src/lib/quizSettings';
import { evaluateWeeklyChallengeProgress } from '../src/lib/missionsAndChallenges';
import {
  DAILY_CHALLENGE_PER_QUIZ_XP,
  DAILY_CHALLENGE_TRIO_BONUS_XP,
  evaluateDailyChallengeStatus,
  selectDailyChallengeQuizzes,
} from '../src/lib/dailyChallenges';
import { anonymizeLearnerAlias } from '../src/lib/communityActivity';
import {
  buildQuestionGenome,
  normalizeBloomLevel,
  summarizeAssessmentGenomeReport,
} from '../src/lib/questionGenome';
import {
  buildSimulationQuizQuestions,
  evaluateCalculusLab,
  simulateAlgorithmTrace,
  simulateChemistryReaction,
  simulatePendulumMotion,
  simulateProjectileMotion,
  type AlgorithmId,
  type CalculusPresetId,
  type ChemistryReactionId,
} from '../src/lib/scienceSimulations';
import type {
  ArenaRoomMode,
  AttemptSummary,
  ConfidenceLevel,
  ConfidenceMap,
  DifficultyLevel,
  ExplanationStyle,
  QuestionRecord,
  QuestionType,
  QuizRecord,
  QuizVisibility,
  ResultVisibility,
  SubmittedResponseMap,
  UserRole,
} from '../src/types/quiz';

function sanitizeConfidenceMap(raw: unknown): ConfidenceMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: ConfidenceMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === 'low' || v === 'medium' || v === 'high') {
      result[k] = v as ConfidenceLevel;
    }
  }
  return result;
}

function timingSafeEqualsText(a: string, b: string): boolean {
  const hA = crypto.createHash('sha256').update(a).digest();
  const hB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hA, hB);
}

function canUserAccessQuiz(
  quiz: { id: string; creatorId: string; isPublished: boolean; visibility: QuizVisibility },
  user?: { id: string; email: string; role: string } | null,
): { allowed: boolean; reason?: string } {
  const isOwnerOrAdmin = Boolean(user && (user.id === quiz.creatorId || user.role === 'admin'));
  if (isOwnerOrAdmin) return { allowed: true };
  if (!quiz.isPublished) return { allowed: false, reason: 'This quiz is not published yet.' };
  if (quiz.visibility === 'public') return { allowed: true };
  if (quiz.visibility === 'private') {
    return { allowed: false, reason: 'This quiz is private.' };
  }
  // classroom visibility: allow enrolled classroom members or directly assigned learner
  if (!user) {
    return { allowed: false, reason: 'Sign in with an enrolled classroom account to access this assessment.' };
  }
  const directAssign = db
    .prepare('SELECT id FROM assignments WHERE quiz_id = ? AND LOWER(student_email) = ? LIMIT 1')
    .get(quiz.id, user.email.toLowerCase());
  if (directAssign) return { allowed: true };

  const cohortAssign = db
    .prepare(`
      SELECT 1 as ok
      FROM assignments a
      JOIN classroom_members cm ON cm.classroom_id = a.classroom_id
      WHERE a.quiz_id = ? AND cm.user_id = ?
      LIMIT 1
    `)
    .get(quiz.id, user.id);
  if (cohortAssign) return { allowed: true };

  return { allowed: false, reason: 'This classroom quiz is restricted to enrolled cohort members.' };
}

const ALLOWED_QUESTION_TYPES: QuestionType[] = [
  'multiple_choice',
  'multiple_select',
  'true_false',
  'fill_blank',
  'short_answer',
  'long_answer',
  'numeric',
  'matching',
  'ordering',
  'image_based',
  'audio_based',
  'video_based',
  'formula',
  'code_output',
  'scenario',
];

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

function parseOptionalIsoDate(raw: unknown): { valid: boolean; value: string | null } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { valid: true, value: null };
  }
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) {
    return { valid: false, value: null };
  }
  return { valid: true, value: d.toISOString() };
}

function safeUrl(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function mapQuizRow(r: Record<string, unknown>): QuizRecord {
  return {
    id: String(r.id),
    creatorId: String(r.creator_id),
    creatorName: r.creator_name ? String(r.creator_name) : undefined,
    orgId: r.org_id ? String(r.org_id) : null,
    title: String(r.title),
    description: String(r.description || ''),
    category: String(r.category || 'General'),
    difficulty: String(r.difficulty) as DifficultyLevel,
    instructions: String(r.instructions || ''),
    durationMinutes: Number(r.duration_minutes) || 15,
    passingScore: Number(r.passing_score) || 60,
    maxAttempts: Number(r.max_attempts) || 0,
    isPublished: Boolean(r.is_published),
    visibility: String(r.visibility) as QuizVisibility,
    randomizeQuestions: Boolean(r.randomize_questions),
    randomizeOptions: Boolean(r.randomize_options),
    extendedTime: Boolean(r.extended_time),
    negativeMarking: Boolean(r.negative_marking),
    partialCredit: Boolean(r.partial_credit),
    resultVisibility: String(r.result_visibility) as ResultVisibility,
    availableFrom: r.available_from ? String(r.available_from) : null,
    availableUntil: r.available_until ? String(r.available_until) : null,
    tags: safeJsonParse(r.tags_json, []),
    resources: safeJsonParse(r.resources_json, []),
    moderationStatus: String(r.moderation_status || 'approved') as QuizRecord['moderationStatus'],
    questionCount: r.question_count !== undefined ? Number(r.question_count) : undefined,
    attemptCount: r.attempt_count !== undefined ? Number(r.attempt_count) : undefined,
    avgScore: r.avg_score !== null && r.avg_score !== undefined ? Math.round(Number(r.avg_score) * 10) / 10 : null,
    avgRating: r.avg_rating !== null && r.avg_rating !== undefined ? Math.round(Number(r.avg_rating) * 10) / 10 : null,
    ratingCount: r.rating_count !== undefined ? Number(r.rating_count) : undefined,
    avgPerceivedDifficulty:
      r.avg_perceived_difficulty !== null && r.avg_perceived_difficulty !== undefined
        ? Math.round(Number(r.avg_perceived_difficulty) * 10) / 10
        : null,
    perceivedDifficultyCount:
      r.perceived_difficulty_count !== undefined ? Number(r.perceived_difficulty_count) : undefined,
    isFavorited: r.is_favorited !== undefined ? Boolean(r.is_favorited) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapQuestionRow(r: Record<string, unknown>, includeAnswerKey: boolean): QuestionRecord {
  const difficulty = String(r.difficulty) as DifficultyLevel;
  const topic = String(r.topic || 'General');
  const tags = safeJsonParse<string[]>(r.tags_json, []);
  const genomeTags = safeJsonParse<string[]>(r.genome_tags_json, []);
  const learningObjective = String(r.learning_objective || '');
  const isAiDraft = Boolean(r.is_ai_draft);
  const cognitiveLevel = normalizeBloomLevel(r.cognitive_level ? String(r.cognitive_level) : 'apply');
  const sourceOrigin = String(r.source_origin || (isAiDraft ? 'ai_draft' : 'manual'));

  const base: QuestionRecord = {
    id: String(r.id),
    quizId: r.quiz_id ? String(r.quiz_id) : null,
    creatorId: String(r.creator_id),
    type: String(r.type) as QuestionType,
    title: String(r.title),
    description: String(r.description || ''),
    options: safeJsonParse(r.options_json, []),
    matchingPairs: safeJsonParse(r.matching_pairs_json, []),
    difficulty,
    topic,
    subtopic: String(r.subtopic || ''),
    marks: Number(r.marks) || 1,
    negativeMarks: Number(r.negative_marks) || 0,
    partialCredit: Boolean(r.partial_credit),
    timeLimitSec: r.time_limit_sec ? Number(r.time_limit_sec) : null,
    mediaUrl: String(r.media_url || ''),
    mediaType: (String(r.media_type || '') as QuestionRecord['mediaType']) || '',
    tags,
    learningObjective,
    cognitiveLevel,
    sourceOrigin,
    questionGenome: buildQuestionGenome({
      difficulty,
      cognitiveLevel,
      learningObjective,
      sourceOrigin,
      topic,
      tags: genomeTags.length > 0 ? genomeTags : tags,
      isAiDraft,
    }),
    inQuestionBank: Boolean(r.in_question_bank),
    isAiDraft,
    aiSourceRef: String(r.ai_source_ref || ''),
    version: Number(r.version) || 1,
    position: Number(r.position) || 0,
  };
  if (includeAnswerKey) {
    base.correctAnswer = safeJsonParse(r.correct_answer_json, '');
    base.explanation = String(r.explanation || '');
  }
  return base;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function awardAchievementIfNew(userId: string, badgeKey: string, title: string, description: string) {
  const info = db.prepare(`
    INSERT OR IGNORE INTO achievements (id, user_id, badge_key, title, description, awarded_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), userId, badgeKey, title, description, new Date().toISOString());
  if (info.changes > 0) {
    emitDomainEvent({
      eventType: 'AchievementUnlocked',
      actorId: userId,
      entityType: 'achievement',
      entityId: badgeKey,
      payload: { title },
    });
  }
}

function createNotification(userId: string, title: string, body: string, type = 'info') {
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, body, type, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(crypto.randomUUID(), userId, title, body, type, new Date().toISOString());
}

export function createApiRouter(): Router {
  const router = Router();
  router.use(optionalAuth);
  router.use(verifyCookieCsrf);

  router.use(createObservabilityRouter());
  router.use(createMemoryRouter());
  router.use(createMultimodalRouter());
  router.use(createAiCouncilRouter());
  router.use(createStudioComposerRouter());
  router.use(createResearchRouter());
  router.use(createPrivacyRouter());
  router.use(createDeveloperRouter());
  router.use(createClassroomsRouter());
  router.use(createVersionsAndStudioRouter());
  router.use(createTournamentsRouter());
  router.use(createNexusPrimeRouter());
  router.use(createOmniverseRouter());
  router.use(createPeerStudyRouter());
  router.use(createFlashcardsRouter());

  // --- Health, Readiness & Overview ---
  router.get('/health', (_req, res) => {
    try {
      db.prepare('SELECT 1 as ok').get();
      res.json({
        status: 'ok',
        database: 'connected',
        aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable', timestamp: new Date().toISOString() });
    }
  });

  router.get('/ready', (_req, res) => {
    try {
      db.prepare('SELECT 1 as ok').get();
      res.json({ ready: true });
    } catch {
      res.status(503).json({ ready: false });
    }
  });

  router.get('/overview', (_req, res) => {
    const publishedQuizzes = (
      db.prepare("SELECT COUNT(*) as c FROM quizzes WHERE is_published = 1 AND moderation_status = 'approved'").get() as { c: number }
    ).c;
    const totalAttempts = (
      db.prepare("SELECT COUNT(*) as c FROM attempts WHERE status IN ('submitted', 'expired')").get() as { c: number }
    ).c;
    const totalQuestions = (
      db.prepare('SELECT COUNT(*) as c FROM questions').get() as { c: number }
    ).c;
    const avgRow = db
      .prepare("SELECT AVG(percentage) as avgPct FROM attempts WHERE status IN ('submitted', 'expired')")
      .get() as { avgPct: number | null };

    res.json({
      publishedQuizzes,
      totalAttempts,
      totalQuestions,
      avgMasteryPct: avgRow.avgPct !== null ? Math.round(avgRow.avgPct * 10) / 10 : 0,
      adminClaimed: isAdminClaimed(),
    });
  });

  // --- Authentication & Profile ---
  router.post('/auth/register', rateLimit('auth', 20, 60_000), (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const requestedRole = String(req.body?.role || 'student') as UserRole;
    const allowedSelfRoles: UserRole[] = ['student', 'creator', 'instructor', 'organization'];
    const role: UserRole = allowedSelfRoles.includes(requestedRole) ? requestedRole : 'student';

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const locale = String(req.body?.locale || 'en-US').slice(0, 16);
    const timezone = String(req.body?.timezone || 'UTC').slice(0, 64);

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, xp, streak_days, locale, timezone, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
    `).run(userId, name, email, passwordHash, role, locale, timezone, now);

    const session = createSession(userId);
    setSessionCookie(req, res, session.token);
    logAudit(userId, 'user.register', 'user', userId, { role });
    createNotification(
      userId,
      'Welcome to QuizVerse Nexus',
      'Explore published assessments, launch live multiplayer rooms, or build quizzes in Studio.',
      'welcome',
    );

    const user = {
      id: userId,
      name,
      email,
      role,
      xp: 0,
      streakDays: 0,
      locale,
      timezone,
      preferredExplanationStyle: 'detailed' as ExplanationStyle,
      createdAt: now,
    };
    res.status(201).json({ user, token: session.token });
  });

  router.post('/auth/login', rateLimit('auth', 25, 60_000), (req: AuthedRequest, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const userId = String(row.id);
    const session = createSession(userId);
    setSessionCookie(req, res, session.token);
    logAudit(userId, 'user.login', 'user', userId);

    res.json({
      token: session.token,
      user: {
        id: userId,
        name: String(row.name),
        email: String(row.email),
        role: String(row.role) as UserRole,
        xp: Number(row.xp) || 0,
        streakDays: Number(row.streak_days) || 0,
        locale: String(row.locale || 'en-US'),
        timezone: String(row.timezone || 'UTC'),
        preferredExplanationStyle: (String(row.preferred_explanation_style || 'detailed') as ExplanationStyle),
        createdAt: String(row.created_at),
      },
    });
  });

  router.post('/auth/logout', (req: AuthedRequest, res: Response) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', (req: AuthedRequest, res: Response) => {
    if (!req.user) {
      return res.json({ user: null, adminClaimed: isAdminClaimed() });
    }
    res.json({ user: req.user, adminClaimed: isAdminClaimed() });
  });

  router.patch('/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || req.user!.name).trim();
    const locale = String(req.body?.locale || req.user!.locale).slice(0, 16);
    const timezone = String(req.body?.timezone || req.user!.timezone).slice(0, 64);
    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    db.prepare('UPDATE users SET name = ?, locale = ?, timezone = ? WHERE id = ?').run(
      name,
      locale,
      timezone,
      req.user!.id,
    );
    res.json({ user: { ...req.user!, name, locale, timezone } });
  });

  router.post('/auth/firebase', rateLimit('auth', 25, 60_000), async (req: AuthedRequest, res: Response) => {
    const bodyToken = String(req.body?.idToken || '').trim();
    const headerToken = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '';
    const idToken = bodyToken || headerToken;
    if (!idToken) {
      return res.status(400).json({ error: 'Firebase ID token is required.' });
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
    }

    const email = String(decoded.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: 'Firebase account must include an email address.' });
    }

    const fallbackName = email.split('@')[0] || 'Nexus Learner';
    const displayName = String(decoded.name || req.body?.name || fallbackName).trim().slice(0, 80) || fallbackName;
    const locale = String(req.body?.locale || 'en-US').slice(0, 16);
    const timezone = String(req.body?.timezone || 'UTC').slice(0, 64);

    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined;
    let userId: string;
    let role: UserRole = 'student';
    let xp = 0;
    let streakDays = 0;
    let createdAt = new Date().toISOString();

    if (!row) {
      userId = `usr-${crypto.randomUUID()}`;
      const randomSecret = hashPassword(crypto.randomBytes(24).toString('hex'));
      db.prepare(`
        INSERT INTO users (id, name, email, password_hash, role, xp, streak_days, locale, timezone, created_at)
        VALUES (?, ?, ?, ?, 'student', 0, 0, ?, ?, ?)
      `).run(userId, displayName, email, randomSecret, locale, timezone, createdAt);
      createNotification(
        userId,
        'Welcome to QuizVerse Nexus',
        'Google account linked cleanly. Explore quizzes, launch live rooms, or sync Cloud Study Notes.',
        'welcome',
      );
      logAudit(userId, 'user.firebase_register', 'user', userId, { firebaseUid: decoded.uid });
    } else {
      userId = String(row.id);
      role = String(row.role) as UserRole;
      xp = Number(row.xp) || 0;
      streakDays = Number(row.streak_days) || 0;
      createdAt = String(row.created_at);
      logAudit(userId, 'user.firebase_login', 'user', userId, { firebaseUid: decoded.uid });
    }

    if (isCloudSqlConfigured()) {
      try {
        await getOrCreateCloudUser(decoded.uid, email, displayName, role);
      } catch (err) {
        console.warn('Cloud SQL user sync skipped:', err instanceof Error ? err.message : 'Unknown error');
      }
    }

    const session = createSession(userId);
    setSessionCookie(req, res, session.token);

    res.json({
      token: session.token,
      firebaseUid: decoded.uid,
      user: {
        id: userId,
        name: row ? String(row.name) : displayName,
        email,
        role,
        xp,
        streakDays,
        locale: row ? String(row.locale || locale) : locale,
        timezone: row ? String(row.timezone || timezone) : timezone,
        preferredExplanationStyle: (row
          ? String(row.preferred_explanation_style || 'detailed')
          : 'detailed') as ExplanationStyle,
        createdAt,
      },
    });
  });

  // --- Cloud SQL (PostgreSQL + Drizzle) Learner Overview & Attempt Sync ---
  router.get('/cloudsql/me', requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
    if (!isCloudSqlConfigured()) {
      return res.json({ configured: false, profile: null, attempts: [] });
    }
    try {
      const fb = req.firebaseUser!;
      const email = String(fb.email || `${fb.uid}@firebase.local`);
      const name = String(fb.name || email.split('@')[0] || 'Learner');
      await getOrCreateCloudUser(fb.uid, email, name);
      const overview = await getCloudUserOverview(fb.uid);
      res.json({ configured: true, ...overview });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Cloud SQL query error.' });
    }
  });

  router.post('/cloudsql/sync-attempt', requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
    if (!isCloudSqlConfigured()) {
      return res.json({ configured: false, synced: false });
    }
    const attemptId = String(req.body?.attemptId || '').trim();
    const quizId = String(req.body?.quizId || '').trim();
    const quizTitle = String(req.body?.quizTitle || '').trim();
    if (!attemptId || !quizId || !quizTitle) {
      return res.status(400).json({ error: 'attemptId, quizId, and quizTitle are required.' });
    }
    try {
      const fb = req.firebaseUser!;
      const email = String(fb.email || `${fb.uid}@firebase.local`);
      const name = String(fb.name || email.split('@')[0] || 'Learner');
      await getOrCreateCloudUser(fb.uid, email, name);
      const synced = await recordCloudAttempt({
        externalAttemptId: attemptId,
        userUid: fb.uid,
        quizId,
        quizTitle,
        percentage: Number(req.body?.percentage) || 0,
        passed: Boolean(req.body?.passed),
        earnedMarks: Number(req.body?.earnedMarks) || 0,
        totalMarks: Number(req.body?.totalMarks) || 0,
        xpBonus: Math.max(0, Math.round(Number(req.body?.xpBonus) || 0)),
      });
      res.json({ configured: true, synced: true, attempt: synced });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Cloud SQL sync failed.' });
    }
  });

  // --- Quizzes Discovery & CRUD ---
  router.get('/quizzes', (req: AuthedRequest, res: Response) => {
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const difficulty = String(req.query.difficulty || '').trim();
    const maxDuration = Number(req.query.maxDuration || 0);
    const mine = req.query.mine === '1';
    const favoritesOnly = req.query.favorites === '1';

    let sql = `
      SELECT q.*, u.name as creator_name,
        (SELECT COUNT(*) FROM questions qn WHERE qn.quiz_id = q.id) as question_count,
        (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.status IN ('submitted', 'expired')) as attempt_count,
        (SELECT AVG(a.percentage) FROM attempts a WHERE a.quiz_id = q.id AND a.status IN ('submitted', 'expired')) as avg_score,
        (SELECT AVG(r.rating) FROM reviews r WHERE r.quiz_id = q.id) as avg_rating,
        (SELECT COUNT(*) FROM reviews r WHERE r.quiz_id = q.id) as rating_count,
        (SELECT AVG(dr.perceived_difficulty) FROM difficulty_ratings dr WHERE dr.quiz_id = q.id) as avg_perceived_difficulty,
        (SELECT COUNT(*) FROM difficulty_ratings dr WHERE dr.quiz_id = q.id) as perceived_difficulty_count
        ${req.user ? ', EXISTS(SELECT 1 FROM favorites f WHERE f.quiz_id = q.id AND f.user_id = ?) as is_favorited' : ', 0 as is_favorited'}
      FROM quizzes q
      JOIN users u ON u.id = q.creator_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (req.user) params.push(req.user.id);

    if (mine && req.user) {
      sql += ' AND q.creator_id = ?';
      params.push(req.user.id);
    } else if (req.user) {
      sql += ` AND q.is_published = 1 AND q.moderation_status = 'approved' AND (
        q.visibility = 'public'
        OR q.creator_id = ?
        OR (
          q.visibility = 'classroom' AND (
            EXISTS(SELECT 1 FROM assignments a WHERE a.quiz_id = q.id AND LOWER(a.student_email) = ?)
            OR EXISTS(
              SELECT 1 FROM assignments a
              JOIN classroom_members cm ON cm.classroom_id = a.classroom_id
              WHERE a.quiz_id = q.id AND cm.user_id = ?
            )
          )
        )
      )`;
      params.push(req.user.id, req.user.email.toLowerCase(), req.user.id);
    } else {
      sql += " AND q.is_published = 1 AND q.visibility = 'public' AND q.moderation_status = 'approved'";
    }

    if (category && category !== 'All') {
      sql += ' AND q.category = ?';
      params.push(category);
    }
    if (difficulty && difficulty !== 'all') {
      sql += ' AND q.difficulty = ?';
      params.push(difficulty);
    }
    if (maxDuration > 0) {
      sql += ' AND q.duration_minutes <= ?';
      params.push(maxDuration);
    }
    if (search) {
      sql += ' AND (LOWER(q.title) LIKE ? OR LOWER(q.description) LIKE ? OR LOWER(q.category) LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (favoritesOnly && req.user) {
      sql += ' AND EXISTS(SELECT 1 FROM favorites f WHERE f.quiz_id = q.id AND f.user_id = ?)';
      params.push(req.user.id);
    }

    sql += ' ORDER BY q.updated_at DESC LIMIT 100';

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({ quizzes: rows.map(mapQuizRow) });
  });

  router.get('/quizzes/:id', (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare(`
        SELECT q.*, u.name as creator_name,
          (SELECT COUNT(*) FROM questions qn WHERE qn.quiz_id = q.id) as question_count,
          (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.status IN ('submitted', 'expired')) as attempt_count,
          (SELECT AVG(a.percentage) FROM attempts a WHERE a.quiz_id = q.id AND a.status IN ('submitted', 'expired')) as avg_score,
          (SELECT AVG(r.rating) FROM reviews r WHERE r.quiz_id = q.id) as avg_rating,
          (SELECT COUNT(*) FROM reviews r WHERE r.quiz_id = q.id) as rating_count,
          (SELECT AVG(dr.perceived_difficulty) FROM difficulty_ratings dr WHERE dr.quiz_id = q.id) as avg_perceived_difficulty,
          (SELECT COUNT(*) FROM difficulty_ratings dr WHERE dr.quiz_id = q.id) as perceived_difficulty_count
        FROM quizzes q
        JOIN users u ON u.id = q.creator_id
        WHERE q.id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) return res.status(404).json({ error: 'Quiz not found.' });

    const quiz = mapQuizRow(row);
    const isOwnerOrAdmin = req.user && (req.user.id === quiz.creatorId || req.user.role === 'admin');
    const access = canUserAccessQuiz(quiz, req.user);
    if (!access.allowed) {
      return res.status(403).json({ error: access.reason || 'Access denied.' });
    }

    const qRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(quiz.id) as Array<Record<string, unknown>>;

    // NEVER leak answer key unless caller is owner/admin
    const questions = qRows.map((qr) => mapQuestionRow(qr, Boolean(isOwnerOrAdmin)));

    const reviews = db
      .prepare(`
        SELECT r.id, r.rating, r.comment, r.created_at as createdAt, u.name as userName
        FROM reviews r JOIN users u ON u.id = r.user_id
        WHERE r.quiz_id = ? ORDER BY r.created_at DESC LIMIT 20
      `)
      .all(quiz.id);

    const peerReviews = db
      .prepare(`
        SELECT id, quiz_id as quizId, reviewer_id as reviewerId, reviewer_name as reviewerName,
               rating, clarity_score as clarityScore, accuracy_score as accuracyScore,
               feedback, created_at as createdAt
        FROM peer_reviews WHERE quiz_id = ? ORDER BY created_at DESC LIMIT 25
      `)
      .all(quiz.id);

    res.json({ quiz, questions, reviews, peerReviews });
  });

  router.post('/quizzes', requireAuth, (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim();
    if (title.length < 3) {
      return res.status(400).json({ error: 'Quiz title must be at least 3 characters.' });
    }

    const parsedFrom = parseOptionalIsoDate(req.body?.availableFrom);
    const parsedUntil = parseOptionalIsoDate(req.body?.availableUntil);
    if (!parsedFrom.valid || !parsedUntil.valid) {
      return res.status(400).json({ error: 'Invalid schedule timestamp.' });
    }
    if (parsedFrom.value && parsedUntil.value && new Date(parsedUntil.value) <= new Date(parsedFrom.value)) {
      return res.status(400).json({ error: 'Closing time must be after opening time.' });
    }

    const id = `quiz-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const resources = Array.isArray(req.body?.resources)
      ? req.body.resources.map((r: Record<string, unknown>) => ({
          title: String(r.title || 'Resource').slice(0, 120),
          type: String(r.type || 'study_guide'),
          url: safeUrl(r.url),
          notes: String(r.notes || '').slice(0, 2000),
        }))
      : [];

    db.prepare(`
      INSERT INTO quizzes (
        id, creator_id, title, description, category, difficulty, instructions,
        duration_minutes, passing_score, max_attempts, is_published, visibility,
        randomize_questions, randomize_options, extended_time, negative_marking, partial_credit,
        result_visibility, available_from, available_until, tags_json, resources_json,
        moderation_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?)
    `).run(
      id,
      req.user!.id,
      title,
      String(req.body?.description || '').trim(),
      String(req.body?.category || 'General').trim(),
      ['beginner', 'intermediate', 'advanced'].includes(String(req.body?.difficulty))
        ? String(req.body.difficulty)
        : 'intermediate',
      String(req.body?.instructions || '').trim(),
      Math.max(1, Math.min(240, Number(req.body?.durationMinutes) || 15)),
      Math.max(1, Math.min(100, Number(req.body?.passingScore) || 60)),
      Math.max(0, Math.min(50, Number(req.body?.maxAttempts) || 0)),
      req.body?.isPublished ? 1 : 0,
      ['public', 'private', 'classroom'].includes(String(req.body?.visibility))
        ? String(req.body.visibility)
        : 'public',
      req.body?.randomizeQuestions ? 1 : 0,
      req.body?.randomizeOptions ? 1 : 0,
      req.body?.extendedTime ? 1 : 0,
      req.body?.negativeMarking ? 1 : 0,
      req.body?.partialCredit ? 1 : 0,
      ['immediate_with_answers', 'score_only', 'after_review'].includes(String(req.body?.resultVisibility))
        ? String(req.body.resultVisibility)
        : 'immediate_with_answers',
      parsedFrom.value,
      parsedUntil.value,
      JSON.stringify(Array.isArray(req.body?.tags) ? req.body.tags.map(String).slice(0, 12) : []),
      JSON.stringify(resources),
      now,
      now,
    );

    awardAchievementIfNew(req.user!.id, 'quiz_creator', 'Quiz Architect', 'Created your first assessment in Studio.');
    logAudit(req.user!.id, 'quiz.create', 'quiz', id, { title });

    const created = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ quiz: mapQuizRow(created) });
  });

  router.put('/quizzes/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Quiz not found.' });
    if (String(existing.creator_id) !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'You do not have permission to edit this quiz.' });
    }

    const title = String(req.body?.title ?? existing.title).trim();
    if (title.length < 3) {
      return res.status(400).json({ error: 'Quiz title must be at least 3 characters.' });
    }

    // If publishing, require at least 1 question
    const wantPublish = req.body?.isPublished !== undefined ? Boolean(req.body.isPublished) : Boolean(existing.is_published);
    if (wantPublish) {
      const qCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE quiz_id = ?').get(req.params.id) as { c: number }).c;
      if (qCount === 0) {
        return res.status(400).json({ error: 'Add at least one question before publishing this quiz.' });
      }
    }

    const parsedFrom =
      req.body?.availableFrom !== undefined
        ? parseOptionalIsoDate(req.body.availableFrom)
        : { valid: true, value: existing.available_from ? String(existing.available_from) : null };
    const parsedUntil =
      req.body?.availableUntil !== undefined
        ? parseOptionalIsoDate(req.body.availableUntil)
        : { valid: true, value: existing.available_until ? String(existing.available_until) : null };
    if (!parsedFrom.valid || !parsedUntil.valid) {
      return res.status(400).json({ error: 'Invalid schedule timestamp.' });
    }
    if (parsedFrom.value && parsedUntil.value && new Date(parsedUntil.value) <= new Date(parsedFrom.value)) {
      return res.status(400).json({ error: 'Closing time must be after opening time.' });
    }

    const resources = Array.isArray(req.body?.resources)
      ? req.body.resources.map((r: Record<string, unknown>) => ({
          title: String(r.title || 'Resource').slice(0, 120),
          type: String(r.type || 'study_guide'),
          url: safeUrl(r.url),
          notes: String(r.notes || '').slice(0, 2000),
        }))
      : safeJsonParse(existing.resources_json, []);

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE quizzes SET
        title = ?, description = ?, category = ?, difficulty = ?, instructions = ?,
        duration_minutes = ?, passing_score = ?, max_attempts = ?, is_published = ?,
        visibility = ?, randomize_questions = ?, randomize_options = ?, extended_time = ?,
        negative_marking = ?, partial_credit = ?, result_visibility = ?,
        available_from = ?, available_until = ?, tags_json = ?, resources_json = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      title,
      String(req.body?.description ?? existing.description).trim(),
      String(req.body?.category ?? existing.category).trim(),
      ['beginner', 'intermediate', 'advanced'].includes(String(req.body?.difficulty))
        ? String(req.body.difficulty)
        : String(existing.difficulty),
      String(req.body?.instructions ?? existing.instructions).trim(),
      Math.max(1, Math.min(240, Number(req.body?.durationMinutes ?? existing.duration_minutes) || 15)),
      Math.max(1, Math.min(100, Number(req.body?.passingScore ?? existing.passing_score) || 60)),
      Math.max(0, Math.min(50, Number(req.body?.maxAttempts ?? existing.max_attempts) || 0)),
      wantPublish ? 1 : 0,
      ['public', 'private', 'classroom'].includes(String(req.body?.visibility))
        ? String(req.body.visibility)
        : String(existing.visibility),
      req.body?.randomizeQuestions !== undefined ? (req.body.randomizeQuestions ? 1 : 0) : Number(existing.randomize_questions),
      req.body?.randomizeOptions !== undefined ? (req.body.randomizeOptions ? 1 : 0) : Number(existing.randomize_options),
      req.body?.extendedTime !== undefined ? (req.body.extendedTime ? 1 : 0) : Number(existing.extended_time || 0),
      req.body?.negativeMarking !== undefined ? (req.body.negativeMarking ? 1 : 0) : Number(existing.negative_marking),
      req.body?.partialCredit !== undefined ? (req.body.partialCredit ? 1 : 0) : Number(existing.partial_credit),
      ['immediate_with_answers', 'score_only', 'after_review'].includes(String(req.body?.resultVisibility))
        ? String(req.body.resultVisibility)
        : String(existing.result_visibility),
      parsedFrom.value,
      parsedUntil.value,
      JSON.stringify(Array.isArray(req.body?.tags) ? req.body.tags.map(String).slice(0, 12) : safeJsonParse(existing.tags_json, [])),
      JSON.stringify(resources),
      now,
      req.params.id,
    );

    const updated = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    if (!Boolean(existing.is_published) && wantPublish) {
      createQuizVersionSnapshot(String(req.params.id), req.user!.id, 'Published snapshot');
      emitDomainEvent({
        eventType: 'QuizPublished',
        actorId: req.user!.id,
        entityType: 'quiz',
        entityId: String(req.params.id),
        payload: { title },
      });
    }
    res.json({ quiz: mapQuizRow(updated) });
  });

  router.delete('/quizzes/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.id) as { creator_id: string } | undefined;
    if (!existing) return res.status(404).json({ error: 'Quiz not found.' });
    if (existing.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(req.params.id);
    logAudit(req.user!.id, 'quiz.delete', 'quiz', req.params.id);
    res.json({ ok: true });
  });

  // --- Questions & Question Bank ---
  router.post('/quizzes/:quizId/questions', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.quizId) as { creator_id: string } | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }

    const title = String(req.body?.title || '').trim();
    if (title.length < 3) {
      return res.status(400).json({ error: 'Question prompt must be at least 3 characters.' });
    }

    const rawType = String(req.body?.type || 'multiple_choice') as QuestionType;
    if (!ALLOWED_QUESTION_TYPES.includes(rawType)) {
      return res.status(400).json({ error: 'Unsupported question type.' });
    }

    const biasAudit = vetQuestionForBiasAndClarity({
      title,
      description: String(req.body?.description || '').trim(),
      options: Array.isArray(req.body?.options)
        ? (req.body.options as Array<{ id?: string; text?: string }>).map((o) => ({
            id: o.id ? String(o.id) : undefined,
            text: String(o.text || ''),
          }))
        : [],
      explanation: String(req.body?.explanation || '').trim(),
      learningObjective: String(req.body?.learningObjective || '').trim(),
    });
    if (!biasAudit.passed) {
      logAudit(req.user!.id, 'question.bias_blocked', 'quiz', req.params.quizId, { flags: biasAudit.flags });
      return res.status(422).json({
        error: `Question blocked by automated bias vetting before entering catalog: ${biasAudit.flags.join(' ')}`,
        biasAudit,
      });
    }

    const maxPosRow = db
      .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM questions WHERE quiz_id = ?')
      .get(req.params.quizId) as { maxPos: number };

    const id = `q-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const isAiDraftFlag = Boolean(req.body?.isAiDraft);
    const cognitiveLevel = normalizeBloomLevel(req.body?.cognitiveLevel ? String(req.body.cognitiveLevel) : 'apply');
    const sourceOrigin =
      String(req.body?.sourceOrigin || '').trim().slice(0, 64) || (isAiDraftFlag ? 'ai_draft' : 'manual');
    const genomeTags = Array.isArray(req.body?.genomeTags)
      ? req.body.genomeTags.map(String)
      : Array.isArray(req.body?.tags)
        ? req.body.tags.map(String)
        : [];

    db.prepare(`
      INSERT INTO questions (
        id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
        correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
        partial_credit, time_limit_sec, media_url, media_type, tags_json, learning_objective,
        cognitive_level, source_origin, genome_tags_json,
        in_question_bank, is_ai_draft, ai_source_ref, version, position, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      req.params.quizId,
      req.user!.id,
      rawType,
      title,
      String(req.body?.description || '').trim(),
      JSON.stringify(Array.isArray(req.body?.options) ? req.body.options : []),
      JSON.stringify(Array.isArray(req.body?.matchingPairs) ? req.body.matchingPairs : []),
      JSON.stringify(req.body?.correctAnswer ?? ''),
      String(req.body?.explanation || '').trim(),
      ['beginner', 'intermediate', 'advanced'].includes(String(req.body?.difficulty))
        ? String(req.body.difficulty)
        : 'intermediate',
      String(req.body?.topic || 'General').trim(),
      String(req.body?.subtopic || '').trim(),
      Math.max(0.5, Math.min(100, Number(req.body?.marks) || 1)),
      Math.max(0, Math.min(50, Number(req.body?.negativeMarks) || 0)),
      req.body?.partialCredit ? 1 : 0,
      req.body?.timeLimitSec ? Math.max(5, Number(req.body.timeLimitSec)) : null,
      safeUrl(req.body?.mediaUrl),
      ['image', 'audio', 'video', ''].includes(String(req.body?.mediaType || ''))
        ? String(req.body?.mediaType || '')
        : '',
      JSON.stringify(Array.isArray(req.body?.tags) ? req.body.tags.map(String) : []),
      String(req.body?.learningObjective || '').trim(),
      cognitiveLevel,
      sourceOrigin,
      JSON.stringify(genomeTags),
      req.body?.inQuestionBank ? 1 : 0,
      isAiDraftFlag ? 1 : 0,
      String(req.body?.aiSourceRef || '').trim(),
      maxPosRow.maxPos + 1,
      now,
    );

    db.prepare('UPDATE quizzes SET updated_at = ? WHERE id = ?').run(now, req.params.quizId);
    const created = db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ question: mapQuestionRow(created, true), biasAudit });
  });

  router.put('/questions/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM questions WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Question not found.' });
    if (String(existing.creator_id) !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }

    const nextType = String(req.body?.type ?? existing.type) as QuestionType;
    if (!ALLOWED_QUESTION_TYPES.includes(nextType)) {
      return res.status(400).json({ error: 'Unsupported question type.' });
    }
    const nextTitle = String(req.body?.title ?? existing.title).trim();
    if (nextTitle.length < 3) {
      return res.status(400).json({ error: 'Question prompt must be at least 3 characters.' });
    }

    const nextDescription = String(req.body?.description ?? existing.description).trim();
    const nextOptions =
      req.body?.options !== undefined
        ? req.body.options
        : JSON.parse(String(existing.options_json || '[]'));
    const nextExplanation = String(req.body?.explanation ?? existing.explanation).trim();
    const nextLearningObjective = String(req.body?.learningObjective ?? existing.learning_objective).trim();

    const biasAudit = vetQuestionForBiasAndClarity({
      title: nextTitle,
      description: nextDescription,
      options: Array.isArray(nextOptions)
        ? (nextOptions as Array<{ id?: string; text?: string }>).map((o) => ({
            id: o.id ? String(o.id) : undefined,
            text: String(o.text || ''),
          }))
        : [],
      explanation: nextExplanation,
      learningObjective: nextLearningObjective,
    });
    if (!biasAudit.passed) {
      logAudit(req.user!.id, 'question.bias_blocked', 'question', req.params.id, { flags: biasAudit.flags });
      return res.status(422).json({
        error: `Question update blocked by automated bias vetting: ${biasAudit.flags.join(' ')}`,
        biasAudit,
      });
    }

    const nextCognitiveLevel =
      req.body?.cognitiveLevel !== undefined
        ? normalizeBloomLevel(String(req.body.cognitiveLevel))
        : normalizeBloomLevel(String(existing.cognitive_level || 'apply'));
    const nextSourceOrigin =
      req.body?.sourceOrigin !== undefined
        ? String(req.body.sourceOrigin || 'manual').trim().slice(0, 64) || 'manual'
        : String(existing.source_origin || 'manual');
    const nextGenomeTagsJson =
      req.body?.genomeTags !== undefined
        ? JSON.stringify(Array.isArray(req.body.genomeTags) ? req.body.genomeTags.map(String) : [])
        : String(existing.genome_tags_json || '[]');

    db.prepare(`
      UPDATE questions SET
        type = ?, title = ?, description = ?, options_json = ?, matching_pairs_json = ?,
        correct_answer_json = ?, explanation = ?, difficulty = ?, topic = ?, subtopic = ?,
        marks = ?, negative_marks = ?, partial_credit = ?, time_limit_sec = ?,
        media_url = ?, media_type = ?, tags_json = ?, learning_objective = ?,
        cognitive_level = ?, source_origin = ?, genome_tags_json = ?,
        in_question_bank = ?, is_ai_draft = ?, version = version + 1,
        position = ?
      WHERE id = ?
    `).run(
      nextType,
      nextTitle,
      nextDescription,
      req.body?.options !== undefined ? JSON.stringify(req.body.options) : String(existing.options_json),
      req.body?.matchingPairs !== undefined ? JSON.stringify(req.body.matchingPairs) : String(existing.matching_pairs_json),
      req.body?.correctAnswer !== undefined ? JSON.stringify(req.body.correctAnswer) : String(existing.correct_answer_json),
      nextExplanation,
      ['beginner', 'intermediate', 'advanced'].includes(String(req.body?.difficulty ?? existing.difficulty))
        ? String(req.body?.difficulty ?? existing.difficulty)
        : String(existing.difficulty),
      String(req.body?.topic ?? existing.topic).trim(),
      String(req.body?.subtopic ?? existing.subtopic).trim(),
      Math.max(0.5, Math.min(100, Number(req.body?.marks ?? existing.marks) || 1)),
      Math.max(0, Math.min(50, Number(req.body?.negativeMarks ?? existing.negative_marks) || 0)),
      req.body?.partialCredit !== undefined ? (req.body.partialCredit ? 1 : 0) : Number(existing.partial_credit),
      req.body?.timeLimitSec !== undefined ? (req.body.timeLimitSec ? Number(req.body.timeLimitSec) : null) : existing.time_limit_sec,
      req.body?.mediaUrl !== undefined ? safeUrl(req.body.mediaUrl) : String(existing.media_url),
      req.body?.mediaType !== undefined ? String(req.body.mediaType || '') : String(existing.media_type),
      req.body?.tags !== undefined ? JSON.stringify(req.body.tags) : String(existing.tags_json),
      nextLearningObjective,
      nextCognitiveLevel,
      nextSourceOrigin,
      nextGenomeTagsJson,
      req.body?.inQuestionBank !== undefined ? (req.body.inQuestionBank ? 1 : 0) : Number(existing.in_question_bank),
      req.body?.isAiDraft !== undefined ? (req.body.isAiDraft ? 1 : 0) : Number(existing.is_ai_draft),
      req.body?.position !== undefined ? Number(req.body.position) : Number(existing.position),
      req.params.id,
    );

    const updated = db.prepare('SELECT * FROM questions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ question: mapQuestionRow(updated, true), biasAudit });
  });

  router.delete('/questions/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT creator_id FROM questions WHERE id = ?').get(req.params.id) as { creator_id: string } | undefined;
    if (!existing) return res.status(404).json({ error: 'Question not found.' });
    if (existing.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    db.prepare('DELETE FROM questions WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.post('/quizzes/:quizId/reorder', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT creator_id FROM quizzes WHERE id = ?').get(req.params.quizId) as { creator_id: string } | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    const order = Array.isArray(req.body?.questionIds) ? (req.body.questionIds as string[]) : [];
    const stmt = db.prepare('UPDATE questions SET position = ? WHERE id = ? AND quiz_id = ?');
    const tx = db.transaction(() => {
      order.forEach((qid, idx) => stmt.run(idx, qid, req.params.quizId));
    });
    tx();
    res.json({ ok: true });
  });

  router.get('/bank/questions', requireAuth, (req: AuthedRequest, res: Response) => {
    const topic = String(req.query.topic || '').trim();
    const difficulty = String(req.query.difficulty || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    let sql = `
      SELECT qn.* FROM questions qn
      LEFT JOIN quizzes qz ON qz.id = qn.quiz_id
      WHERE qn.in_question_bank = 1
        AND (qn.creator_id = ? OR (qz.is_published = 1 AND qz.visibility = 'public'))
    `;
    const params: unknown[] = [req.user!.id];
    if (topic) {
      sql += ' AND LOWER(qn.topic) LIKE ?';
      params.push(`%${topic.toLowerCase()}%`);
    }
    if (difficulty && difficulty !== 'all') {
      sql += ' AND qn.difficulty = ?';
      params.push(difficulty);
    }
    if (search) {
      sql += ' AND (LOWER(qn.title) LIKE ? OR LOWER(qn.topic) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY qn.created_at DESC LIMIT 80';

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({ questions: rows.map((r) => mapQuestionRow(r, true)) });
  });

  // --- Quiz Attempts, Saving, Server-Side Scoring & Recovery ---
  router.post('/attempts/start', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizId = String(req.body?.quizId || '');
    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as Record<string, unknown> | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });

    const quiz = mapQuizRow(quizRow);
    const isOwner = quiz.creatorId === req.user!.id || req.user!.role === 'admin';
    const access = canUserAccessQuiz(quiz, req.user!);
    if (!access.allowed) {
      return res.status(403).json({ error: access.reason || 'You do not have access to this assessment.' });
    }

    const nowMs = Date.now();
    if (quiz.availableFrom && new Date(quiz.availableFrom).getTime() > nowMs && !isOwner) {
      return res.status(403).json({ error: 'This assessment is not open yet.' });
    }
    if (quiz.availableUntil && new Date(quiz.availableUntil).getTime() < nowMs && !isOwner) {
      return res.status(403).json({ error: 'The availability window for this assessment has closed.' });
    }

    // Recover interrupted in-progress attempt if not expired
    const existingInProgress = db
      .prepare("SELECT * FROM attempts WHERE quiz_id = ? AND user_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1")
      .get(quizId, req.user!.id) as Record<string, unknown> | undefined;

    const qRows = db
      .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
      .all(quizId) as Array<Record<string, unknown>>;

    if (qRows.length === 0) {
      return res.status(400).json({ error: 'This quiz has no questions.' });
    }

    const requestShuffle = Boolean(req.body?.shuffleQuestions);
    const requestExpertMode = Boolean(req.body?.expertMode);

    if (
      existingInProgress &&
      new Date(String(existingInProgress.expires_at)).getTime() > nowMs &&
      Boolean(existingInProgress.expert_mode) === requestExpertMode
    ) {
      const orderIds: string[] = JSON.parse(String(existingInProgress.question_order_json || '[]'));
      const qMap = new Map(qRows.map((r) => [String(r.id), mapQuestionRow(r, false)]));
      const orderedQuestions = orderIds.map((id) => qMap.get(id)).filter(Boolean) as QuestionRecord[];
      return res.json({
        attempt: {
          id: String(existingInProgress.id),
          quizId,
          startedAt: String(existingInProgress.started_at),
          expiresAt: String(existingInProgress.expires_at),
          answers: JSON.parse(String(existingInProgress.answers_json || '{}')),
          confidenceMap: safeJsonParse(existingInProgress.confidence_json, {}),
          expertMode: Boolean(existingInProgress.expert_mode),
          xpMultiplier: Number(existingInProgress.xp_multiplier || 1),
          recovered: true,
        },
        quiz,
        questions: orderedQuestions.length > 0 ? orderedQuestions : qRows.map((r) => mapQuestionRow(r, false)),
      });
    }

    if (quiz.maxAttempts > 0) {
      const doneCount = (
        db.prepare("SELECT COUNT(*) as c FROM attempts WHERE quiz_id = ? AND user_id = ? AND status != 'in_progress'").get(quizId, req.user!.id) as { c: number }
      ).c;
      if (doneCount >= quiz.maxAttempts) {
        return res.status(403).json({ error: `Attempt limit (${quiz.maxAttempts}) reached for this assessment.` });
      }
    }

    let ordered = qRows.map((r) => mapQuestionRow(r, false));
    if (quiz.randomizeQuestions || requestShuffle) {
      ordered = shuffleArray(ordered);
    }
    if (quiz.randomizeOptions) {
      ordered = ordered.map((q) => ({
        ...q,
        options: q.options.length > 1 ? shuffleArray(q.options) : q.options,
      }));
    }

    const effectiveDurationSec = computeEffectiveTimerSeconds(
      quiz.durationMinutes,
      Boolean(quiz.extendedTime),
      requestExpertMode,
    );
    const xpMultiplier = computeExpertMultiplier(requestExpertMode);
    const attemptId = `att-${crypto.randomUUID()}`;
    const startedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + effectiveDurationSec * 1000).toISOString();

    db.prepare(`
      INSERT INTO attempts (
        id, quiz_id, user_id, status, started_at, expires_at,
        question_order_json, answers_json, integrity_events_json, expert_mode, xp_multiplier
      ) VALUES (?, ?, ?, 'in_progress', ?, ?, ?, '{}', '[]', ?, ?)
    `).run(
      attemptId,
      quizId,
      req.user!.id,
      startedAt,
      expiresAt,
      JSON.stringify(ordered.map((q) => q.id)),
      requestExpertMode ? 1 : 0,
      xpMultiplier,
    );

    res.status(201).json({
      attempt: {
        id: attemptId,
        quizId,
        startedAt,
        expiresAt,
        answers: {},
        expertMode: requestExpertMode,
        xpMultiplier,
        recovered: false,
      },
      quiz,
      questions: ordered,
    });
  });

  router.put('/attempts/:id/save', requireAuth, (req: AuthedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (String(attempt.user_id) !== req.user!.id) return res.status(403).json({ error: 'Permission denied.' });
    if (String(attempt.status) !== 'in_progress') {
      return res.status(409).json({ error: 'This attempt has already been submitted.' });
    }

    const answers = typeof req.body?.answers === 'object' && req.body.answers !== null ? req.body.answers : {};
    if (req.body?.confidenceMap !== undefined) {
      const confidenceMap = sanitizeConfidenceMap(req.body.confidenceMap);
      db.prepare('UPDATE attempts SET answers_json = ?, confidence_json = ? WHERE id = ?').run(
        JSON.stringify(answers),
        JSON.stringify(confidenceMap),
        req.params.id,
      );
    } else {
      db.prepare('UPDATE attempts SET answers_json = ? WHERE id = ?').run(JSON.stringify(answers), req.params.id);
    }
    res.json({ ok: true });
  });

  router.post('/attempts/:id/adaptive-next', requireAuth, (req: AuthedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (String(attempt.user_id) !== req.user!.id) return res.status(403).json({ error: 'Permission denied.' });
    if (String(attempt.status) !== 'in_progress') {
      return res.status(409).json({ error: 'This attempt has already been submitted.' });
    }

    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(String(attempt.quiz_id)) as Record<string, unknown> | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const quiz = mapQuizRow(quizRow);

    const submittedAnswers: SubmittedResponseMap =
      req.body?.answers && typeof req.body.answers === 'object'
        ? req.body.answers
        : safeJsonParse<SubmittedResponseMap>(attempt.answers_json, {});

    if (req.body?.answers && typeof req.body.answers === 'object') {
      db.prepare('UPDATE attempts SET answers_json = ? WHERE id = ?').run(JSON.stringify(submittedAnswers), req.params.id);
    }

    const currentQuestionId = req.body?.currentQuestionId ? String(req.body.currentQuestionId) : null;

    // Load historical IntelligenceHub performance for the learner
    const historyRows = db
      .prepare(`
        SELECT a.*, q.title as quiz_title, q.category
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
        ORDER BY a.submitted_at DESC LIMIT 50
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const historyAttempts: AttemptSummary[] = historyRows.map((r) => ({
      id: String(r.id),
      quizId: String(r.quiz_id),
      quizTitle: String(r.quiz_title),
      category: String(r.category),
      status: String(r.status) as AttemptSummary['status'],
      startedAt: String(r.started_at),
      expiresAt: String(r.expires_at),
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      timeTakenSec: Number(r.time_taken_sec),
      totalMarks: Number(r.total_marks),
      earnedMarks: Number(r.earned_marks),
      percentage: Number(r.percentage),
      passed: Boolean(r.passed),
      correctCount: Number(r.correct_count),
      incorrectCount: Number(r.incorrect_count),
      unansweredCount: Number(r.unanswered_count),
      analysis: safeJsonParse(r.analysis_json, null),
      certificateCode: null,
    }));

    const intelligence = computeLearningIntelligence(historyAttempts);
    const baseline = computeBaselineAdaptiveState(intelligence);

    // Evaluate answered items privately on server (never expose per-question correctness to client)
    const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(quiz.id) as Array<Record<string, unknown>>;
    const fullMap = new Map(qRows.map((r) => [String(r.id), mapQuestionRow(r, true)]));
    const orderIds = safeJsonParse<string[]>(attempt.question_order_json, []);
    const orderedFullQuestions =
      orderIds.length > 0
        ? (orderIds.map((id) => fullMap.get(id)).filter(Boolean) as QuestionRecord[])
        : Array.from(fullMap.values());

    const answeredIds = new Set<string>();
    const sessionSignals: SessionEvaluationSignal[] = [];

    for (const q of orderedFullQuestions) {
      const ev = evaluateQuestionResponse(q, submittedAnswers[q.id], quiz.negativeMarking, quiz.partialCredit);
      if (ev.isAnswered) {
        answeredIds.add(q.id);
        sessionSignals.push({
          topic: q.topic || 'General',
          difficulty: q.difficulty || 'intermediate',
          isCorrect: ev.isCorrect,
        });
      }
    }

    const selection = selectAdaptiveNextQuestion(
      orderedFullQuestions,
      answeredIds,
      baseline,
      sessionSignals,
      currentQuestionId,
      quiz.resultVisibility !== 'immediate_with_answers',
    );

    res.json({
      nextQuestionId: selection.nextQuestionId,
      adaptiveState: {
        baselineAccuracy: baseline.baselineAccuracy,
        completedAttempts: baseline.completedAttempts,
        baselineTheta: baseline.baselineTheta,
        estimatedTheta: selection.estimatedTheta,
        targetDifficulty: selection.targetDifficulty,
        rationale:
          sessionSignals.length === 0 && !currentQuestionId
            ? baseline.baselineRationale
            : selection.rationale,
        answeredCount: selection.answeredCount,
        remainingCount: selection.remainingCount,
        weakTopics: baseline.weakTopics,
        strongTopics: baseline.strongTopics,
        topicThetaMap: baseline.topicThetaMap,
      },
    });
  });

  router.post('/attempts/:id/submit', requireAuth, rateLimit('submit', 30, 60_000), (req: AuthedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (String(attempt.user_id) !== req.user!.id) return res.status(403).json({ error: 'Permission denied.' });

    // Idempotent return if already submitted (prevents duplicate submission scoring)
    if (String(attempt.status) !== 'in_progress') {
      return res.json({ attemptId: req.params.id, alreadySubmitted: true });
    }

    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(String(attempt.quiz_id)) as Record<string, unknown>;
    const quiz = mapQuizRow(quizRow);
    const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(quiz.id) as Array<Record<string, unknown>>;
    const fullQuestions = qRows.map((r) => mapQuestionRow(r, true));

    const answers: SubmittedResponseMap =
      req.body?.answers && typeof req.body.answers === 'object'
        ? req.body.answers
        : JSON.parse(String(attempt.answers_json || '{}'));
    const confidenceMap: ConfidenceMap =
      req.body?.confidenceMap !== undefined
        ? sanitizeConfidenceMap(req.body.confidenceMap)
        : sanitizeConfidenceMap(safeJsonParse(attempt.confidence_json, {}));

    const now = new Date();
    const startedMs = new Date(String(attempt.started_at)).getTime();
    const expiresMs = new Date(String(attempt.expires_at)).getTime();
    const expired = now.getTime() > expiresMs + 15_000; // 15s network grace buffer
    const timeTakenSec = Math.max(1, Math.min(quiz.durationMinutes * 60, Math.round((now.getTime() - startedMs) / 1000)));

    const analysis = scoreAttempt(fullQuestions, answers, {
      passingScore: quiz.passingScore,
      negativeMarking: quiz.negativeMarking,
      partialCredit: quiz.partialCredit,
      confidenceMap,
    });

    const finalStatus = expired ? 'expired' : 'submitted';
    let certCode: string | null = null;
    let dailyChallengeBonusXp = 0;

    const finalizeTx = db.transaction(() => {
      db.prepare(`
        UPDATE attempts SET
          status = ?, submitted_at = ?, time_taken_sec = ?,
          total_marks = ?, earned_marks = ?, percentage = ?, passed = ?,
          correct_count = ?, incorrect_count = ?, unanswered_count = ?,
          answers_json = ?, confidence_json = ?, analysis_json = ?
        WHERE id = ?
      `).run(
        finalStatus,
        now.toISOString(),
        timeTakenSec,
        analysis.totalMarks,
        analysis.earnedMarks,
        analysis.percentage,
        analysis.passed ? 1 : 0,
        analysis.correctCount,
        analysis.incorrectCount,
        analysis.unansweredCount,
        JSON.stringify(answers),
        JSON.stringify(confidenceMap),
        JSON.stringify(analysis),
        req.params.id,
      );

      // Fair XP calculation: prevent farming by capping repeat XP for the same quiz after first pass
      const priorPasses = (
        db.prepare("SELECT COUNT(*) as c FROM attempts WHERE quiz_id = ? AND user_id = ? AND passed = 1 AND id != ?").get(quiz.id, req.user!.id, req.params.id) as { c: number }
      ).c;
      const baseXpGain = priorPasses > 0 ? 15 : Math.round(25 + analysis.percentage * 0.75 + (analysis.passed ? 30 : 0));
      const multiplier = Math.max(1, Number(attempt.xp_multiplier || 1));
      const xpGain = Math.round(baseXpGain * multiplier);

      const today = now.toISOString().slice(0, 10);
      const publishedCandidates = db
        .prepare(`
          SELECT q.id, q.title, q.category, q.difficulty, q.duration_minutes as durationMinutes,
            (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id) as questionCount
          FROM quizzes q
          WHERE q.is_published = 1 AND q.visibility = 'public' AND q.moderation_status = 'approved'
        `)
        .all() as Array<{
          id: string;
          title: string;
          category: string;
          difficulty: string;
          durationMinutes: number;
          questionCount: number;
        }>;
      const dailyQuizzes = selectDailyChallengeQuizzes(publishedCandidates, today);
      const dailyQuizIds = dailyQuizzes.map((dq) => dq.id);
      if (dailyQuizIds.includes(quiz.id)) {
        const existingQuizClaim = db
          .prepare("SELECT id FROM daily_challenge_claims WHERE user_id = ? AND date_iso = ? AND claim_type = 'quiz_bonus' AND quiz_id = ?")
          .get(req.user!.id, today, quiz.id);
        if (!existingQuizClaim) {
          db.prepare(`
            INSERT INTO daily_challenge_claims (id, user_id, date_iso, quiz_id, claim_type, xp_awarded, created_at)
            VALUES (?, ?, ?, ?, 'quiz_bonus', ?, ?)
          `).run(crypto.randomUUID(), req.user!.id, today, quiz.id, DAILY_CHALLENGE_PER_QUIZ_XP, now.toISOString());
          dailyChallengeBonusXp += DAILY_CHALLENGE_PER_QUIZ_XP;
        }

        if (dailyQuizIds.length >= 3) {
          const completedTodayRows = db
            .prepare(`
              SELECT DISTINCT quiz_id as quizId
              FROM attempts
              WHERE user_id = ? AND status IN ('submitted', 'expired') AND substr(submitted_at, 1, 10) = ?
            `)
            .all(req.user!.id, today) as Array<{ quizId: string }>;
          const completedTodaySet = new Set(completedTodayRows.map((r) => r.quizId));
          const allThreeDone = dailyQuizIds.every((id) => completedTodaySet.has(id));
          if (allThreeDone) {
            const existingTrioClaim = db
              .prepare("SELECT id FROM daily_challenge_claims WHERE user_id = ? AND date_iso = ? AND claim_type = 'daily_trio_bonus' AND quiz_id = 'ALL_3'")
              .get(req.user!.id, today);
            if (!existingTrioClaim) {
              db.prepare(`
                INSERT INTO daily_challenge_claims (id, user_id, date_iso, quiz_id, claim_type, xp_awarded, created_at)
                VALUES (?, ?, ?, 'ALL_3', 'daily_trio_bonus', ?, ?)
              `).run(crypto.randomUUID(), req.user!.id, today, DAILY_CHALLENGE_TRIO_BONUS_XP, now.toISOString());
              dailyChallengeBonusXp += DAILY_CHALLENGE_TRIO_BONUS_XP;
            }
          }
        }
      }

      const userRow = db.prepare('SELECT last_active_date, streak_days FROM users WHERE id = ?').get(req.user!.id) as { last_active_date: string | null; streak_days: number };
      let newStreak = userRow.streak_days || 0;
      if (userRow.last_active_date !== today) {
        const yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
        newStreak = userRow.last_active_date === yesterday ? newStreak + 1 : 1;
      }

      db.prepare('UPDATE users SET xp = xp + ?, streak_days = ?, last_active_date = ? WHERE id = ?').run(
        xpGain + dailyChallengeBonusXp,
        newStreak,
        today,
        req.user!.id,
      );

      const totalSubmittedCount = (
        db
          .prepare("SELECT COUNT(*) as c FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired')")
          .get(req.user!.id) as { c: number }
      ).c;
      const avgAccuracyRow = db
        .prepare("SELECT AVG(percentage) as avgPct FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired')")
        .get(req.user!.id) as { avgPct: number | null };
      const overallAccuracy = Number(avgAccuracyRow.avgPct || 0);

      awardAchievementIfNew(req.user!.id, 'first_quiz', 'First Assessment Complete', 'Submitted your first verified assessment.');
      if (analysis.percentage === 100) {
        awardAchievementIfNew(req.user!.id, 'perfect_score', 'Perfect Score', 'Achieved 100% accuracy on a verified assessment.');
      }
      if (newStreak >= 3 || totalSubmittedCount >= 3) {
        awardAchievementIfNew(req.user!.id, 'consistent_learner', 'Consistent Learner', 'Maintained a 3-day learning streak or completed at least 3 verified assessments.');
      }
      if (totalSubmittedCount >= 1 && overallAccuracy >= 80) {
        awardAchievementIfNew(req.user!.id, 'high_mastery', 'Mastery Scholar', 'Sustained an overall accuracy of 80% or higher across completed assessments.');
      }
      if (newStreak >= 7) {
        awardAchievementIfNew(req.user!.id, 'seven_day_streak', 'Seven-Day Streak', 'Completed assessments across 7 consecutive days.');
      }
      if (analysis.passed && timeTakenSec <= Math.max(30, fullQuestions.length * 12)) {
        awardAchievementIfNew(req.user!.id, 'speed_master', 'Speed Master', 'Passed an assessment with rapid average response pace.');
      }

      if (analysis.passed) {
        certCode = `QVN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        db.prepare(`
          INSERT INTO certificates (id, cert_code, attempt_id, user_id, quiz_id, recipient_name, quiz_title, score_pct, issued_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          certCode,
          req.params.id,
          req.user!.id,
          quiz.id,
          req.user!.name,
          quiz.title,
          analysis.percentage,
          now.toISOString(),
        );
      }
    });

    finalizeTx();
    recordAttemptMisconceptions({
      userId: req.user!.id,
      quizTitle: quiz.title,
      evaluations: analysis.evaluations,
      attemptId: String(req.params.id),
      quizId: quiz.id,
      category: quiz.category,
      percentage: analysis.percentage,
      earnedMarks: analysis.earnedMarks,
      totalMarks: analysis.totalMarks,
    });
    emitDomainEvent({
      eventType: 'AttemptSubmitted',
      actorId: req.user!.id,
      entityType: 'attempt',
      entityId: String(req.params.id),
      payload: { quizId: quiz.id, percentage: analysis.percentage, passed: analysis.passed },
    });
    if (certCode) {
      emitDomainEvent({
        eventType: 'CertificateIssued',
        actorId: req.user!.id,
        entityType: 'certificate',
        entityId: certCode,
        payload: { quizId: quiz.id, scorePct: analysis.percentage },
      });
    }
    logAudit(req.user!.id, 'attempt.submit', 'attempt', req.params.id, {
      quizId: quiz.id,
      percentage: analysis.percentage,
      passed: analysis.passed,
      dailyChallengeBonusXp,
    });

    res.json({ attemptId: req.params.id, expired, certificateCode: certCode, dailyChallengeBonusXp });
  });

  router.get('/attempts/:id/result', requireAuth, (req: AuthedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(String(attempt.quiz_id)) as Record<string, unknown>;
    const quiz = mapQuizRow(quizRow);

    const isOwner = String(attempt.user_id) === req.user!.id;
    const isPrivileged = quiz.creatorId === req.user!.id || req.user!.role === 'admin';
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    if (String(attempt.status) === 'in_progress') {
      return res.status(400).json({ error: 'Attempt has not been submitted yet.' });
    }

    const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(quiz.id) as Array<Record<string, unknown>>;
    const showAnswers = quiz.resultVisibility === 'immediate_with_answers' || isPrivileged;
    const questions = qRows.map((r) => mapQuestionRow(r, showAnswers));
    const cert = db.prepare('SELECT * FROM certificates WHERE attempt_id = ?').get(req.params.id) as Record<string, unknown> | undefined;

    res.json({
      attempt: {
        id: String(attempt.id),
        quizId: quiz.id,
        quizTitle: quiz.title,
        category: quiz.category,
        status: String(attempt.status),
        startedAt: String(attempt.started_at),
        expiresAt: String(attempt.expires_at),
        submittedAt: attempt.submitted_at ? String(attempt.submitted_at) : null,
        timeTakenSec: Number(attempt.time_taken_sec),
        totalMarks: Number(attempt.total_marks),
        earnedMarks: Number(attempt.earned_marks),
        percentage: Number(attempt.percentage),
        passed: Boolean(attempt.passed),
        correctCount: Number(attempt.correct_count),
        incorrectCount: Number(attempt.incorrect_count),
        unansweredCount: Number(attempt.unanswered_count),
        expertMode: Boolean(attempt.expert_mode),
        confidenceMap: safeJsonParse(attempt.confidence_json, {}),
        answers: JSON.parse(String(attempt.answers_json || '{}')),
        analysis: JSON.parse(String(attempt.analysis_json || '{}')),
        certificateCode: cert ? String(cert.cert_code) : null,
      },
      quiz,
      questions,
      showAnswers,
    });
  });

  router.post('/attempts/:id/share', requireAuth, (req: AuthedRequest, res: Response) => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

    const quizRow = db.prepare('SELECT id, creator_id, title, category FROM quizzes WHERE id = ?').get(String(attempt.quiz_id)) as
      | { id: string; creator_id: string; title: string; category: string }
      | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });

    const isOwner = String(attempt.user_id) === req.user!.id;
    const isPrivileged = quizRow.creator_id === req.user!.id || req.user!.role === 'admin';
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    if (String(attempt.status) === 'in_progress') {
      return res.status(400).json({ error: 'Submit your attempt before sharing results.' });
    }

    const existing = db
      .prepare('SELECT share_token FROM shared_results WHERE attempt_id = ?')
      .get(req.params.id) as { share_token: string } | undefined;

    if (existing) {
      return res.json({
        shareToken: existing.share_token,
        sharePath: `/?share=${existing.share_token}`,
      });
    }

    const participant = db
      .prepare('SELECT name FROM users WHERE id = ?')
      .get(String(attempt.user_id)) as { name: string } | undefined;
    const cert = db
      .prepare('SELECT cert_code FROM certificates WHERE attempt_id = ?')
      .get(req.params.id) as { cert_code: string } | undefined;
    const analysis = safeJsonParse<{ gradeLabel?: string; topicBreakdown?: unknown[] }>(attempt.analysis_json, {});

    const shareToken = `shr-${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO shared_results (
        id, share_token, attempt_id, user_id, recipient_name, quiz_id, quiz_title, category,
        percentage, earned_marks, total_marks, grade_label, passed,
        correct_count, incorrect_count, unanswered_count, time_taken_sec,
        topic_breakdown_json, certificate_code, submitted_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      shareToken,
      String(attempt.id),
      String(attempt.user_id),
      participant?.name || req.user!.name,
      quizRow.id,
      quizRow.title,
      quizRow.category,
      Number(attempt.percentage),
      Number(attempt.earned_marks),
      Number(attempt.total_marks),
      String(analysis.gradeLabel || (attempt.passed ? 'Mastery' : 'Completed')),
      attempt.passed ? 1 : 0,
      Number(attempt.correct_count),
      Number(attempt.incorrect_count),
      Number(attempt.unanswered_count),
      Number(attempt.time_taken_sec),
      JSON.stringify(Array.isArray(analysis.topicBreakdown) ? analysis.topicBreakdown : []),
      cert ? String(cert.cert_code) : null,
      attempt.submitted_at ? String(attempt.submitted_at) : null,
      now,
    );

    logAudit(req.user!.id, 'attempt.share', 'attempt', String(attempt.id), { shareToken });

    res.status(201).json({
      shareToken,
      sharePath: `/?share=${shareToken}`,
    });
  });

  router.get('/shared/:token', (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!/^shr-[a-f0-9]{8,24}$/i.test(token)) {
      return res.status(404).json({ error: 'Shared result not found.' });
    }
    const row = db
      .prepare('SELECT * FROM shared_results WHERE share_token = ?')
      .get(token) as Record<string, unknown> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Shared result not found or expired.' });
    }

    res.json({
      sharedResult: {
        shareToken: String(row.share_token),
        recipientName: String(row.recipient_name),
        quizId: String(row.quiz_id),
        quizTitle: String(row.quiz_title),
        category: String(row.category),
        percentage: Number(row.percentage),
        earnedMarks: Number(row.earned_marks),
        totalMarks: Number(row.total_marks),
        gradeLabel: String(row.grade_label),
        passed: Boolean(row.passed),
        correctCount: Number(row.correct_count),
        incorrectCount: Number(row.incorrect_count),
        unansweredCount: Number(row.unanswered_count),
        timeTakenSec: Number(row.time_taken_sec),
        topicBreakdown: safeJsonParse(row.topic_breakdown_json, []),
        certificateCode: row.certificate_code ? String(row.certificate_code) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
      },
    });
  });

  router.get('/attempts/history/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT a.*, q.title as quiz_title, q.category, c.cert_code
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        LEFT JOIN certificates c ON c.attempt_id = a.id
        WHERE a.user_id = ? AND a.status != 'in_progress'
        ORDER BY a.submitted_at DESC LIMIT 50
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const attempts: AttemptSummary[] = rows.map((r) => ({
      id: String(r.id),
      quizId: String(r.quiz_id),
      quizTitle: String(r.quiz_title),
      category: String(r.category),
      status: String(r.status) as AttemptSummary['status'],
      startedAt: String(r.started_at),
      expiresAt: String(r.expires_at),
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      timeTakenSec: Number(r.time_taken_sec),
      totalMarks: Number(r.total_marks),
      earnedMarks: Number(r.earned_marks),
      percentage: Number(r.percentage),
      passed: Boolean(r.passed),
      correctCount: Number(r.correct_count),
      incorrectCount: Number(r.incorrect_count),
      unansweredCount: Number(r.unanswered_count),
      expertMode: Boolean(r.expert_mode),
      analysis: JSON.parse(String(r.analysis_json || '{}')),
      certificateCode: r.cert_code ? String(r.cert_code) : null,
    }));

    res.json({ attempts });
  });

  // --- Favorites, Reviews, Reports ---
  router.post('/quizzes/:id/favorite', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizExists = db.prepare('SELECT id FROM quizzes WHERE id = ?').get(req.params.id);
    if (!quizExists) return res.status(404).json({ error: 'Quiz not found.' });

    const existing = db
      .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND quiz_id = ?')
      .get(req.user!.id, req.params.id);
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND quiz_id = ?').run(req.user!.id, req.params.id);
      return res.json({ favorited: false });
    }
    db.prepare('INSERT INTO favorites (user_id, quiz_id) VALUES (?, ?)').run(req.user!.id, req.params.id);
    res.json({ favorited: true });
  });

  router.post('/quizzes/:id/reviews', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizExists = db.prepare('SELECT id FROM quizzes WHERE id = ?').get(req.params.id);
    if (!quizExists) return res.status(404).json({ error: 'Quiz not found.' });

    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating) || 5)));
    const comment = String(req.body?.comment || '').trim().slice(0, 600);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO reviews (id, quiz_id, user_id, rating, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(quiz_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, created_at = excluded.created_at
    `).run(crypto.randomUUID(), req.params.id, req.user!.id, rating, comment, now);
    res.json({ ok: true });
  });

  router.post('/quizzes/:id/difficulty-rating', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizRow = db
      .prepare('SELECT id, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
      .get(req.params.id) as { id: string; creator_id: string; is_published: number; visibility: string } | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const access = canUserAccessQuiz(
      {
        id: quizRow.id,
        creatorId: quizRow.creator_id,
        isPublished: Boolean(quizRow.is_published),
        visibility: quizRow.visibility as QuizVisibility,
      },
      req.user,
    );
    if (!access.allowed) return res.status(403).json({ error: access.reason || 'Access denied.' });

    const perceivedDifficulty = Math.max(1, Math.min(5, Math.round(Number(req.body?.perceivedDifficulty) || 3)));
    const comment = String(req.body?.comment || '').trim().slice(0, 300);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO difficulty_ratings (id, quiz_id, user_id, perceived_difficulty, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(quiz_id, user_id) DO UPDATE SET perceived_difficulty = excluded.perceived_difficulty, comment = excluded.comment, created_at = excluded.created_at
    `).run(crypto.randomUUID(), req.params.id, req.user!.id, perceivedDifficulty, comment, now);

    const stats = db
      .prepare('SELECT AVG(perceived_difficulty) as avgDiff, COUNT(*) as count FROM difficulty_ratings WHERE quiz_id = ?')
      .get(req.params.id) as { avgDiff: number | null; count: number };

    res.json({
      ok: true,
      avgPerceivedDifficulty: stats.avgDiff !== null ? Math.round(Number(stats.avgDiff) * 10) / 10 : perceivedDifficulty,
      perceivedDifficultyCount: Number(stats.count || 1),
    });
  });

  router.get('/quizzes/:id/peer-reviews', (req: AuthedRequest, res: Response) => {
    const quizRow = db
      .prepare('SELECT id, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
      .get(req.params.id) as { id: string; creator_id: string; is_published: number; visibility: string } | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const access = canUserAccessQuiz(
      {
        id: quizRow.id,
        creatorId: quizRow.creator_id,
        isPublished: Boolean(quizRow.is_published),
        visibility: quizRow.visibility as QuizVisibility,
      },
      req.user,
    );
    if (!access.allowed) return res.status(403).json({ error: access.reason || 'Access denied.' });

    const peerReviews = db
      .prepare(`
        SELECT id, quiz_id as quizId, reviewer_id as reviewerId, reviewer_name as reviewerName,
               rating, clarity_score as clarityScore, accuracy_score as accuracyScore,
               feedback, created_at as createdAt
        FROM peer_reviews WHERE quiz_id = ? ORDER BY created_at DESC LIMIT 30
      `)
      .all(req.params.id);
    res.json({ peerReviews });
  });

  router.post('/quizzes/:id/peer-reviews', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizRow = db
      .prepare('SELECT id, title, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
      .get(req.params.id) as
      | { id: string; title: string; creator_id: string; is_published: number; visibility: string }
      | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const access = canUserAccessQuiz(
      {
        id: quizRow.id,
        creatorId: quizRow.creator_id,
        isPublished: Boolean(quizRow.is_published),
        visibility: quizRow.visibility as QuizVisibility,
      },
      req.user,
    );
    if (!access.allowed) return res.status(403).json({ error: access.reason || 'Access denied.' });

    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating) || 5)));
    const clarityScore = Math.max(1, Math.min(5, Math.round(Number(req.body?.clarityScore) || 5)));
    const accuracyScore = Math.max(1, Math.min(5, Math.round(Number(req.body?.accuracyScore) || 5)));
    const feedback = String(req.body?.feedback || '').trim().slice(0, 1200);
    if (feedback.length < 10) {
      return res.status(400).json({ error: 'Please include at least 10 characters of constructive peer review feedback.' });
    }

    const now = new Date().toISOString();
    const id = `pr-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO peer_reviews (id, quiz_id, reviewer_id, reviewer_name, rating, clarity_score, accuracy_score, feedback, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(quiz_id, reviewer_id) DO UPDATE SET
        reviewer_name = excluded.reviewer_name,
        rating = excluded.rating,
        clarity_score = excluded.clarity_score,
        accuracy_score = excluded.accuracy_score,
        feedback = excluded.feedback,
        created_at = excluded.created_at
    `).run(id, req.params.id, req.user!.id, req.user!.name, rating, clarityScore, accuracyScore, feedback, now);

    const peerReviews = db
      .prepare(`
        SELECT id, quiz_id as quizId, reviewer_id as reviewerId, reviewer_name as reviewerName,
               rating, clarity_score as clarityScore, accuracy_score as accuracyScore,
               feedback, created_at as createdAt
        FROM peer_reviews WHERE quiz_id = ? ORDER BY created_at DESC LIMIT 30
      `)
      .all(req.params.id);

    res.status(201).json({ ok: true, peerReviews });
  });

  router.post('/quizzes/:id/report', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizExists = db.prepare('SELECT id FROM quizzes WHERE id = ?').get(req.params.id);
    if (!quizExists) return res.status(404).json({ error: 'Quiz not found.' });

    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (reason.length < 5) {
      return res.status(400).json({ error: 'Please specify a brief reason for the report.' });
    }
    db.prepare(`
      INSERT INTO reports (id, quiz_id, reporter_id, reason, status, created_at)
      VALUES (?, ?, ?, ?, 'open', ?)
    `).run(crypto.randomUUID(), req.params.id, req.user!.id, reason, new Date().toISOString());
    res.status(201).json({ ok: true });
  });

  // --- Analytics, Nexus Learning Intelligence, Smart Revision & Adaptive Practice ---
  router.get('/analytics/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT a.*, q.title as quiz_title, q.category, c.cert_code
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        LEFT JOIN certificates c ON c.attempt_id = a.id
        WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
        ORDER BY a.submitted_at DESC LIMIT 50
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const attempts: AttemptSummary[] = rows.map((r) => ({
      id: String(r.id),
      quizId: String(r.quiz_id),
      quizTitle: String(r.quiz_title),
      category: String(r.category),
      status: String(r.status) as AttemptSummary['status'],
      startedAt: String(r.started_at),
      expiresAt: String(r.expires_at),
      submittedAt: String(r.submitted_at),
      timeTakenSec: Number(r.time_taken_sec),
      totalMarks: Number(r.total_marks),
      earnedMarks: Number(r.earned_marks),
      percentage: Number(r.percentage),
      passed: Boolean(r.passed),
      correctCount: Number(r.correct_count),
      incorrectCount: Number(r.incorrect_count),
      unansweredCount: Number(r.unanswered_count),
      analysis: safeJsonParse(r.analysis_json, null),
      certificateCode: r.cert_code ? String(r.cert_code) : null,
    }));

    const intelligence = computeLearningIntelligence(attempts);
    const levelInfo = calculateLevelAndXp(req.user!.xp);

    if (intelligence.completedCount >= 1) {
      awardAchievementIfNew(req.user!.id, 'first_quiz', 'First Assessment Complete', 'Submitted your first verified assessment.');
    }
    if (attempts.some((a) => a.percentage === 100)) {
      awardAchievementIfNew(req.user!.id, 'perfect_score', 'Perfect Score', 'Achieved 100% accuracy on a verified assessment.');
    }
    if (req.user!.streakDays >= 3 || intelligence.completedCount >= 3) {
      awardAchievementIfNew(req.user!.id, 'consistent_learner', 'Consistent Learner', 'Maintained a 3-day learning streak or completed at least 3 verified assessments.');
    }
    if (intelligence.completedCount >= 1 && intelligence.overallAccuracy >= 80) {
      awardAchievementIfNew(req.user!.id, 'high_mastery', 'Mastery Scholar', 'Sustained an overall accuracy of 80% or higher across completed assessments.');
    }
    if (req.user!.streakDays >= 7) {
      awardAchievementIfNew(req.user!.id, 'seven_day_streak', 'Seven-Day Streak', 'Completed assessments across 7 consecutive days.');
    }

    const achievements = db
      .prepare('SELECT id, badge_key as badgeKey, title, description, awarded_at as awardedAt FROM achievements WHERE user_id = ? ORDER BY awarded_at DESC')
      .all(req.user!.id);

    const creatorStats = db
      .prepare(`
        SELECT q.id, q.title,
          COUNT(a.id) as attempts,
          COUNT(DISTINCT a.user_id) as uniqueParticipants,
          AVG(a.percentage) as avgScore,
          SUM(CASE WHEN a.passed = 1 THEN 1 ELSE 0 END) as passCount
        FROM quizzes q
        LEFT JOIN attempts a ON a.quiz_id = q.id AND a.status IN ('submitted', 'expired')
        WHERE q.creator_id = ?
        GROUP BY q.id
        ORDER BY attempts DESC
      `)
      .all(req.user!.id);

    const userMeta = db
      .prepare('SELECT last_active_date as lastActiveDate, streak_days as streakDays FROM users WHERE id = ?')
      .get(req.user!.id) as { lastActiveDate: string | null; streakDays: number } | undefined;

    const activityDateRows = db
      .prepare(`
        SELECT DISTINCT substr(COALESCE(submitted_at, started_at), 1, 10) as activeDate
        FROM attempts
        WHERE user_id = ? AND status IN ('submitted', 'expired')
        ORDER BY activeDate DESC
        LIMIT 31
      `)
      .all(req.user!.id) as Array<{ activeDate: string | null }>;

    const activeDateSet = new Set<string>();
    for (const r of activityDateRows) {
      if (r.activeDate && /^\d{4}-\d{2}-\d{2}$/.test(r.activeDate)) {
        activeDateSet.add(r.activeDate);
      }
    }
    if (userMeta?.lastActiveDate && /^\d{4}-\d{2}-\d{2}$/.test(userMeta.lastActiveDate)) {
      activeDateSet.add(userMeta.lastActiveDate);
    }
    const activeDates = Array.from(activeDateSet).sort().slice(-31);
    const streakDays = userMeta?.streakDays ?? req.user!.streakDays ?? 0;

    res.json({
      intelligence,
      levelInfo,
      streakDays,
      bestStreakDays: Math.max(streakDays, activeDates.length > 0 ? 1 : 0),
      lastActiveDate: userMeta?.lastActiveDate || '',
      activeDates,
      achievements,
      creatorStats,
    });
  });

  router.post('/intelligence/revision-quiz', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare("SELECT analysis_json FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired') ORDER BY submitted_at DESC LIMIT 20")
      .all(req.user!.id) as Array<{ analysis_json: string }>;

    const missedIds = new Set<string>();
    for (const r of rows) {
      const a = safeJsonParse<{ evaluations?: Array<{ questionId: string; isCorrect: boolean }> }>(r.analysis_json, {});
      for (const ev of a.evaluations || []) {
        if (!ev.isCorrect) missedIds.add(ev.questionId);
      }
    }

    if (missedIds.size === 0) {
      return res.status(400).json({ error: 'No missed questions found yet. Complete a quiz first to build a targeted revision set.' });
    }

    const placeholders = Array.from(missedIds).slice(0, 12).map(() => '?').join(',');
    const sourceQs = db
      .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
      .all(...Array.from(missedIds).slice(0, 12)) as Array<Record<string, unknown>>;

    if (sourceQs.length === 0) {
      return res.status(400).json({ error: 'Source questions are no longer available.' });
    }

    const quizId = `quiz-rev-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO quizzes (
          id, creator_id, title, description, category, difficulty, instructions,
          duration_minutes, passing_score, is_published, visibility,
          result_visibility, moderation_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'Revision', 'intermediate', ?, ?, 70, 1, 'private', 'immediate_with_answers', 'approved', ?, ?)
      `).run(
        quizId,
        req.user!.id,
        `Smart Revision Sprint (${new Date().toLocaleDateString('en-US')})`,
        'Automatically assembled from your previously missed questions for targeted mastery.',
        'Review each previously missed concept carefully.',
        Math.max(5, sourceQs.length * 2),
        now,
        now,
      );

      sourceQs.forEach((sq, idx) => {
        db.prepare(`
          INSERT INTO questions (
            id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
            correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
            partial_credit, tags_json, learning_objective, in_question_bank, version, position, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, 1, ?, ?)
        `).run(
          `q-${crypto.randomUUID()}`,
          quizId,
          req.user!.id,
          sq.type,
          sq.title,
          sq.description,
          sq.options_json,
          sq.matching_pairs_json,
          sq.correct_answer_json,
          sq.explanation,
          sq.difficulty,
          sq.topic,
          sq.subtopic,
          sq.marks,
          sq.partial_credit,
          sq.tags_json,
          sq.learning_objective,
          idx,
          now,
        );
      });
    });
    tx();

    res.status(201).json({ quizId, questionCount: sourceQs.length });
  });

  router.post('/intelligence/adaptive-practice', requireAuth, (req: AuthedRequest, res: Response) => {
    const rawTopicDisplay = String(req.body?.topic || '').trim();
    const requestedTopic = rawTopicDisplay.toLowerCase();

    const recentRows = db
      .prepare("SELECT percentage, analysis_json FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired') ORDER BY submitted_at DESC LIMIT 25")
      .all(req.user!.id) as Array<{ percentage: number; analysis_json: string }>;

    // Estimate learner theta in [-2, +2] from historical accuracy
    let theta = 0;
    const masteredIds = new Set<string>();
    if (recentRows.length > 0) {
      const avgPct = recentRows.reduce((s, r) => s + Number(r.percentage || 0), 0) / recentRows.length;
      theta = Math.round(((avgPct - 55) / 25) * 100) / 100;
      theta = Math.max(-2, Math.min(2, theta));
      for (const r of recentRows) {
        const analysis = safeJsonParse<{ evaluations?: Array<{ questionId: string; isCorrect: boolean }> }>(r.analysis_json, {});
        for (const ev of analysis.evaluations || []) {
          if (ev.isCorrect) masteredIds.add(ev.questionId);
        }
      }
    }

    const candidateRows = db
      .prepare(`
        SELECT qn.*, qz.category AS quiz_category, qz.tags_json AS quiz_tags_json
        FROM questions qn
        JOIN quizzes qz ON qz.id = qn.quiz_id
        WHERE qz.is_published = 1 AND qz.moderation_status = 'approved'
          AND (qz.visibility = 'public' OR qz.creator_id = ?)
        ORDER BY qn.created_at DESC
        LIMIT 120
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const rawPool: QuestionRecord[] = [];
    const quizMetaByQId = new Map<string, { category: string; tags: string[] }>();
    for (const row of candidateRows) {
      const mapped = mapQuestionRow(row, true);
      rawPool.push(mapped);
      quizMetaByQId.set(mapped.id, {
        category: String(row.quiz_category || ''),
        tags: safeJsonParse<string[]>(String(row.quiz_tags_json || '[]'), []),
      });
    }

    const topicFiltered = requestedTopic
      ? rawPool.filter((q) => {
          const meta = quizMetaByQId.get(q.id);
          const hay = [
            meta?.category || '',
            ...(meta?.tags || []),
            q.topic,
            q.subtopic,
            ...(q.tags || []),
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(requestedTopic);
        })
      : rawPool;
    const pool = topicFiltered.length >= 1 ? topicFiltered : rawPool;

    if (pool.length === 0) {
      return res.status(400).json({ error: 'No published assessment questions are available yet for adaptive selection.' });
    }

    // Use selectNextAdaptiveQuestion with exposure control (avoiding already-mastered items first, then widening if needed)
    const picked: QuestionRecord[] = [];
    const excluded = new Set<string>(masteredIds);
    const targetCount = Math.min(6, pool.length);

    for (let i = 0; i < targetCount; i++) {
      // Slightly step theta across the calibration block so items span around estimated proficiency
      const probeTheta = theta + (i % 3 === 0 ? 0 : i % 3 === 1 ? 0.35 : -0.35);
      let nextQ = selectNextAdaptiveQuestion(pool, excluded, probeTheta);
      if (!nextQ) {
        // Fallback if all questions were previously mastered: exclude only items already picked for this adaptive set
        const sessionIds = new Set(picked.map((p) => p.id));
        nextQ = selectNextAdaptiveQuestion(pool, sessionIds, probeTheta);
      }
      if (!nextQ) break;
      picked.push(nextQ);
      excluded.add(nextQ.id);
    }

    if (picked.length === 0) {
      return res.status(400).json({ error: 'Unable to assemble adaptive item set.' });
    }

    const targetDifficulty: DifficultyLevel =
      theta < -0.5 ? 'beginner' : theta > 0.75 ? 'advanced' : 'intermediate';
    const quizId = `quiz-adp-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const capDiff = targetDifficulty.charAt(0).toUpperCase() + targetDifficulty.slice(1);
    const practiceTitle = rawTopicDisplay
      ? `${rawTopicDisplay} Practice (${capDiff} Tier · θ=${theta})`
      : `Adaptive Practice (${capDiff} Tier · θ=${theta})`;
    const practiceCategory = rawTopicDisplay || 'Adaptive Calibration';

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO quizzes (
          id, creator_id, title, description, category, difficulty, instructions,
          duration_minutes, passing_score, is_published, visibility,
          result_visibility, moderation_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 65, 1, 'private', 'immediate_with_answers', 'approved', ?, ?)
      `).run(
        quizId,
        req.user!.id,
        practiceTitle,
        rawTopicDisplay
          ? `Focused ${rawTopicDisplay} curriculum practice set calibrated around your mastery profile.`
          : 'Dynamically calibrated item sequence selected around your current mastery profile with exposure control.',
        practiceCategory,
        targetDifficulty,
        `Items calibrated around estimated proficiency θ=${theta} (${targetDifficulty}).`,
        Math.max(5, picked.length * 2),
        now,
        now,
      );

      picked.forEach((sq, idx) => {
        db.prepare(`
          INSERT INTO questions (
            id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
            correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
            partial_credit, tags_json, learning_objective, in_question_bank, version, position, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, 1, ?, ?)
        `).run(
          `q-${crypto.randomUUID()}`,
          quizId,
          req.user!.id,
          sq.type,
          sq.title,
          sq.description,
          JSON.stringify(sq.options),
          JSON.stringify(sq.matchingPairs ?? []),
          JSON.stringify(sq.correctAnswer ?? ''),
          sq.explanation ?? '',
          sq.difficulty,
          sq.topic,
          sq.subtopic,
          sq.marks,
          sq.partialCredit ? 1 : 0,
          JSON.stringify(sq.tags),
          sq.learningObjective,
          idx,
          now,
        );
      });
    });
    tx();

    res.status(201).json({
      quizId,
      questionCount: picked.length,
      estimatedTheta: theta,
      targetDifficulty,
    });
  });

  // --- Gamification Leaderboard & Certificates ---
  router.get('/leaderboard', (_req, res) => {
    const leaders = db
      .prepare(`
        SELECT id, name, role, xp, streak_days as streakDays,
          (SELECT COUNT(*) FROM attempts a WHERE a.user_id = users.id AND a.status IN ('submitted', 'expired') AND a.passed = 1) as passedQuizzes
        FROM users
        WHERE email != 'curator@quizversenexus.internal'
        ORDER BY xp DESC
        LIMIT 25
      `)
      .all();
    res.json({ leaders });
  });

  router.get('/certificates/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const certs = db
      .prepare(`
        SELECT c.id, c.cert_code as certCode, c.attempt_id as attemptId, c.user_id as userId,
               c.quiz_id as quizId, c.recipient_name as recipientName, c.quiz_title as quizTitle,
               q.category, c.score_pct as scorePct, c.issued_at as issuedAt
        FROM certificates c
        JOIN quizzes q ON q.id = c.quiz_id
        WHERE c.user_id = ?
        ORDER BY c.issued_at DESC
      `)
      .all(req.user!.id);
    res.json({ certificates: certs });
  });

  router.get('/certificates/verify/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const cert = db
      .prepare(`
        SELECT c.id, c.cert_code as certCode, c.recipient_name as recipientName,
               c.quiz_title as quizTitle, q.category, c.score_pct as scorePct, c.issued_at as issuedAt
        FROM certificates c
        JOIN quizzes q ON q.id = c.quiz_id
        WHERE c.cert_code = ?
      `)
      .get(code);

    if (!cert) return res.status(404).json({ valid: false, error: 'Certificate identifier not found.' });
    res.json({ valid: true, certificate: cert });
  });

  // --- Notifications ---
  router.get('/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
    const items = db
      .prepare('SELECT id, title, body, type, is_read as isRead, created_at as createdAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(req.user!.id);
    res.json({ notifications: items });
  });

  router.post('/notifications/read', requireAuth, (req: AuthedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  // --- Nexus AI Question Generator & Nexus Mind (Server-Side Gemini) ---
  router.post('/ai/generate-questions', requireAuth, rateLimit('ai', 12, 60_000), async (req: AuthedRequest, res: Response) => {
    const topic = String(req.body?.topic || '').trim();
    const sourceText = String(req.body?.sourceText || '').trim();
    const difficulty = (['beginner', 'intermediate', 'advanced'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'intermediate') as DifficultyLevel;
    const count = Number(req.body?.count) || 4;
    const questionTypes: QuestionType[] = Array.isArray(req.body?.questionTypes)
      ? (req.body.questionTypes as QuestionType[])
      : ['multiple_choice', 'multiple_select', 'true_false'];

    if (!topic && !sourceText) {
      return res.status(400).json({ error: 'Provide a topic or study material to generate questions.' });
    }

    try {
      const existingRows = db.prepare('SELECT title FROM questions ORDER BY created_at DESC LIMIT 200').all() as Array<{ title: string }>;
      const existingTitles = existingRows.map((r) => r.title);
      const result = await generateAiDraftQuestions({
        topic: topic || 'Provided Study Material',
        sourceText,
        difficulty,
        count,
        questionTypes,
        existingTitles,
        userId: req.user!.id,
      });

      db.prepare(`
        INSERT INTO ai_generations (id, user_id, source_type, topic, model, question_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        req.user!.id,
        sourceText ? 'study_material' : 'topic',
        topic || 'Study Material',
        result.model,
        result.drafts.length,
        new Date().toISOString(),
      );

      res.json({ drafts: result.drafts, model: result.model });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI generation failed.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to enable AI generation.',
        });
      }
      res.status(502).json({ error: `AI service error: ${msg}` });
    }
  });

  router.post('/ai/explain', requireAuth, rateLimit('ai', 20, 60_000), async (req: AuthedRequest, res: Response) => {
    const questionId = String(req.body?.questionId || '');
    const userPrompt = String(req.body?.prompt || 'Explain why this answer is correct and summarize the underlying concept.').trim();

    const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId) as Record<string, unknown> | undefined;
    if (!q) return res.status(404).json({ error: 'Question not found.' });

    // Exam Integrity Guard: refuse to explain a question while user has an active in-progress attempt on its quiz
    if (q.quiz_id) {
      const active = db
        .prepare("SELECT id FROM attempts WHERE quiz_id = ? AND user_id = ? AND status = 'in_progress'")
        .get(String(q.quiz_id), req.user!.id);
      if (active) {
        return res.status(403).json({
          error: 'Nexus Mind assistance is locked while you have an active in-progress attempt on this assessment.',
        });
      }
    }

    const allowedStyles = ['beginner', 'simple', 'detailed', 'exam_prep', 'technical', 'example_based'];
    const rawStyle = String(req.body?.style || 'detailed');
    const style = allowedStyles.includes(rawStyle) ? rawStyle : 'detailed';

    try {
      const result = await generateNexusMindExplanation({
        questionTitle: String(q.title),
        explanation: String(q.explanation || ''),
        userPrompt,
        studentAnswer: req.body?.studentAnswer ? String(req.body.studentAnswer) : undefined,
        correctAnswer: String(q.correct_answer_json || ''),
        style,
        userId: req.user!.id,
      });
      res.json({
        reply: result.reply,
        model: result.model,
        style: result.style,
        aiGenerated: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI assistant error.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to use Nexus Mind.',
        });
      }
      res.status(502).json({ error: `AI assistant error: ${msg}` });
    }
  });

  router.post('/ai/chat', requireAuth, rateLimit('ai', 25, 60_000), async (req: AuthedRequest, res: Response) => {
    const rawMessages: unknown[] = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const messages = rawMessages
      .filter((m: unknown): m is { role?: unknown; text?: unknown } => Boolean(m && typeof m === 'object'))
      .map((m: { role?: unknown; text?: unknown }) => ({
        role: (m.role === 'model' ? 'model' : 'user') as 'user' | 'model',
        text: String(m.text || '').trim(),
      }))
      .filter((m: { role: 'user' | 'model'; text: string }) => m.text.length > 0);

    if (messages.length === 0) {
      return res.status(400).json({ error: 'Provide at least one study chat message.' });
    }

    try {
      const result = await chatWithNexusStudyBot({
        messages,
        useWebSearch: Boolean(req.body?.useWebSearch),
        personality: typeof req.body?.personality === 'string' ? req.body.personality : 'professor',
        userId: req.user!.id,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Study chatbot error.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets.',
        });
      }
      res.status(502).json({ error: `AI study chat error: ${msg}` });
    }
  });

  router.post('/ai/teach-back', requireAuth, rateLimit('ai', 25, 60_000), async (req: AuthedRequest, res: Response) => {
    const topic = String(req.body?.topic || '').trim();
    const explanation = String(req.body?.explanation || '').trim();
    const expectedConcepts = Array.isArray(req.body?.expectedConcepts)
      ? req.body.expectedConcepts.map(String).filter(Boolean).slice(0, 10)
      : [];
    const saveToMemory = Boolean(req.body?.saveToMemory);

    if (topic.length < 2) {
      return res.status(400).json({ error: 'Provide a topic (at least 2 characters).' });
    }
    if (explanation.length < 15) {
      return res.status(400).json({ error: 'Provide at least 15 characters explaining the concept in your own words.' });
    }

    try {
      const evaluation = await evaluateTeachBackExplanation({
        topic,
        explanation,
        expectedConcepts,
        userId: req.user!.id,
      });

      let savedMemoryId: string | null = null;
      if (saveToMemory) {
        const prefRow = db
          .prepare('SELECT store_teach_back_memories FROM privacy_preferences WHERE user_id = ?')
          .get(req.user!.id) as { store_teach_back_memories?: number } | undefined;
        const allowedToStore = prefRow ? Boolean(prefRow.store_teach_back_memories) : true;
        if (allowedToStore) {
          savedMemoryId = crypto.randomUUID();
          const now = new Date().toISOString();
          const summaryNote =
            evaluation.detectedMisconceptions[0] ||
            evaluation.missingLinks[0] ||
            `Teach-Back (${evaluation.conceptualAccuracyScore}%): ${evaluation.coachingFeedback}`;
          db.prepare(`
            INSERT INTO learning_memories (
              id, user_id, memory_type, topic, content, source, private_only, occurrence_count, last_reviewed_at, updated_at, created_at
            ) VALUES (?, ?, ?, ?, ?, 'teach_back_mode', 1, 1, NULL, ?, ?)
          `).run(
            savedMemoryId,
            req.user!.id,
            evaluation.detectedMisconceptions.length > 0 ? 'misconception' : 'topic_note',
            topic.slice(0, 80),
            summaryNote.slice(0, 1000),
            now,
            now,
          );
        }
      }

      res.json({ evaluation, savedMemoryId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Teach-Back evaluation failed.';
      res.status(502).json({ error: `Teach-Back error: ${msg}` });
    }
  });

  router.post('/ai/transcribe', requireAuth, rateLimit('ai', 10, 60_000), async (req: AuthedRequest, res: Response) => {
    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'audio/webm').trim();
    if (!audioBase64 || audioBase64.length > 14_000_000) {
      return res.status(400).json({ error: 'Provide a valid base64 audio recording under 10 MB.' });
    }
    if (!mimeType.startsWith('audio/')) {
      return res.status(400).json({ error: 'Unsupported audio MIME type.' });
    }

    try {
      const result = await transcribeStudyAudio({ audioBase64, mimeType, userId: req.user!.id });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio transcription failed.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets.',
        });
      }
      res.status(502).json({ error: `Audio transcription error: ${msg}` });
    }
  });

  // --- Live Multiplayer Arena REST helpers ---
  router.get('/arena/rooms', (_req, res) => {
    res.json({ rooms: listPublicArenaRooms() });
  });

  router.post('/arena/rooms', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizId = String(req.body?.quizId || '');
    const isPublic = req.body?.isPublic !== false;
    const rawMode = String(req.body?.mode || 'arena');
    const mode: ArenaRoomMode =
      rawMode === 'study_room' || rawMode === 'duel' ? rawMode : 'arena';
    const room = createArenaRoom(quizId, req.user!.id, req.user!.name, req.user!.role === 'admin', isPublic, mode, null);
    if (!room) {
      return res.status(400).json({ error: 'Cannot create room. Ensure the quiz is published, accessible, and has questions.' });
    }
    const invitedUserId = String(req.body?.invitedUserId || '').trim();
    if (invitedUserId && invitedUserId !== req.user!.id) {
      const peer = db.prepare('SELECT id, name FROM users WHERE id = ?').get(invitedUserId) as
        | { id: string; name: string }
        | undefined;
      if (peer) {
        createNotification(
          peer.id,
          `Study Room Invite from ${req.user!.name}`,
          `Join collaborative room ${room.code} for "${room.quizTitle}".`,
          'study_room_invite',
        );
      }
    }
    res.status(201).json({ room });
  });

  router.get('/arena/rooms/:code', (req, res) => {
    const room = getArenaRoomSnapshot(String(req.params.code || ''));
    if (!room) return res.status(404).json({ error: 'Arena room not found.' });
    res.json({ room });
  });

  // --- Community Pulse Polls, Daily Check-ins, Weekly Challenges & Activity ---
  router.get('/community/dashboard', requireAuth, (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const weekStartIso = new Date(now.getTime() - 7 * 86400000).toISOString();
    const deadlineIso = new Date(now.getTime() + 48 * 3600000).toISOString();

    const completedWeek = (
      db
        .prepare("SELECT COUNT(*) as c FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired') AND submitted_at >= ?")
        .get(userId, weekStartIso) as { c: number }
    ).c;

    const highScoresWeek = (
      db
        .prepare("SELECT COUNT(*) as c FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired') AND percentage >= 80 AND submitted_at >= ?")
        .get(userId, weekStartIso) as { c: number }
    ).c;

    const duelsWeek = (
      db
        .prepare("SELECT COUNT(*) as c FROM quiz_duels WHERE (challenger_id = ? OR opponent_id = ?) AND status IN ('active', 'completed') AND created_at >= ?")
        .get(userId, userId, weekStartIso) as { c: number }
    ).c;

    const weeklyChallenges = evaluateWeeklyChallengeProgress({
      completedAssessments: completedWeek,
      highScoreAssessments: highScoresWeek,
      duelsAndArenaCount: duelsWeek,
      deadlineIso,
    });

    const dailyCheckIns = db
      .prepare('SELECT id, date_iso as dateIso, reflection, created_at as createdAt FROM daily_checkins WHERE user_id = ? ORDER BY date_iso DESC LIMIT 14')
      .all(userId);

    const todayCheckIn = db
      .prepare('SELECT id, date_iso as dateIso, reflection, created_at as createdAt FROM daily_checkins WHERE user_id = ? AND date_iso = ?')
      .get(userId, todayIso) || null;

    const pollRows = db
      .prepare('SELECT * FROM community_polls ORDER BY created_at DESC LIMIT 6')
      .all() as Array<Record<string, unknown>>;

    const polls = pollRows.map((p) => {
      const options = safeJsonParse<Array<{ id: string; label: string }>>(p.options_json, []);
      const countsRows = db
        .prepare('SELECT option_id as optionId, COUNT(*) as votes FROM poll_votes WHERE poll_id = ? GROUP BY option_id')
        .all(String(p.id)) as Array<{ optionId: string; votes: number }>;
      const countMap = new Map(countsRows.map((c) => [c.optionId, Number(c.votes)]));
      const userVote = db
        .prepare('SELECT option_id as optionId FROM poll_votes WHERE poll_id = ? AND user_id = ?')
        .get(String(p.id), userId) as { optionId: string } | undefined;

      const enrichedOptions = options.map((o) => ({
        id: o.id,
        label: o.label,
        votes: countMap.get(o.id) ?? 0,
      }));
      const totalVotes = enrichedOptions.reduce((sum, o) => sum + o.votes, 0);

      return {
        id: String(p.id),
        question: String(p.question),
        category: String(p.category || 'Platform'),
        options: enrichedOptions,
        totalVotes,
        userVoteOptionId: userVote?.optionId ?? null,
        closesAt: String(p.closes_at),
      };
    });

    const recentAttemptActivities = db
      .prepare(`
        SELECT a.id, q.title as title, q.category, a.percentage, a.passed, a.submitted_at as timestamp
        FROM attempts a JOIN quizzes q ON q.id = a.quiz_id
        WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
        ORDER BY a.submitted_at DESC LIMIT 6
      `)
      .all(userId) as Array<{ id: string; title: string; category: string; percentage: number; passed: number; timestamp: string }>;

    const recentAchievements = db
      .prepare('SELECT id, title, description, awarded_at as timestamp FROM achievements WHERE user_id = ? ORDER BY awarded_at DESC LIMIT 4')
      .all(userId) as Array<{ id: string; title: string; description: string; timestamp: string }>;

    const recentActivity = [
      ...recentAttemptActivities.map((a) => ({
        id: `att-${a.id}`,
        kind: 'quiz' as const,
        title: a.title,
        subtitle: `${a.category} · ${Math.round(a.percentage)}% ${a.passed ? '(Passed)' : '(Completed)'}`,
        scorePct: Math.round(a.percentage),
        timestamp: a.timestamp,
      })),
      ...recentAchievements.map((ach) => ({
        id: `ach-${ach.id}`,
        kind: 'achievement' as const,
        title: `Earned Badge: ${ach.title}`,
        subtitle: ach.description,
        timestamp: ach.timestamp,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 8);

    res.json({
      weeklyChallenges,
      dailyCheckIns,
      todayCheckIn,
      polls,
      recentActivity,
    });
  });

  router.get('/community/daily-challenges', optionalAuth, (req: AuthedRequest, res: Response) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const publishedCandidates = db
      .prepare(`
        SELECT q.id, q.title, q.category, q.difficulty, q.duration_minutes as durationMinutes,
          (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id) as questionCount
        FROM quizzes q
        WHERE q.is_published = 1 AND q.visibility = 'public' AND q.moderation_status = 'approved'
      `)
      .all() as Array<{
        id: string;
        title: string;
        category: string;
        difficulty: string;
        durationMinutes: number;
        questionCount: number;
      }>;

    const dailyQuizzes = selectDailyChallengeQuizzes(publishedCandidates, todayIso);
    let completedQuizIdsToday: string[] = [];
    let bonusAwardedXp = 0;

    if (req.user) {
      const completedRows = db
        .prepare(`
          SELECT DISTINCT quiz_id as quizId
          FROM attempts
          WHERE user_id = ? AND status IN ('submitted', 'expired') AND substr(submitted_at, 1, 10) = ?
        `)
        .all(req.user.id, todayIso) as Array<{ quizId: string }>;
      completedQuizIdsToday = completedRows.map((r) => r.quizId);

      const claimedRow = db
        .prepare('SELECT COALESCE(SUM(xp_awarded), 0) as totalXp FROM daily_challenge_claims WHERE user_id = ? AND date_iso = ?')
        .get(req.user.id, todayIso) as { totalXp: number };
      bonusAwardedXp = Number(claimedRow?.totalXp || 0);
    }

    res.json({
      dailyChallenges: evaluateDailyChallengeStatus({
        dailyQuizzes,
        completedQuizIdsToday,
        dateIso: todayIso,
        bonusAwardedXp,
      }),
    });
  });

  router.get('/community/public-pulse', (_req, res) => {
    const recentRows = db
      .prepare(`
        SELECT a.id, a.user_id as userId, q.category, q.title as quizTitle, a.percentage, a.passed, a.submitted_at as timestamp
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        WHERE a.status IN ('submitted', 'expired')
          AND q.is_published = 1
          AND q.visibility = 'public'
          AND q.moderation_status = 'approved'
        ORDER BY a.submitted_at DESC
        LIMIT 12
      `)
      .all() as Array<{
        id: string;
        userId: string;
        category: string;
        quizTitle: string;
        percentage: number;
        passed: number;
        timestamp: string;
      }>;

    const publicActivity = recentRows.map((row) => ({
      id: `pub-${row.id}`,
      actorAlias: anonymizeLearnerAlias(row.userId),
      category: row.category,
      quizTitle: row.quizTitle,
      scorePct: Math.round(Number(row.percentage || 0)),
      passed: Boolean(row.passed),
      timestamp: row.timestamp,
      source: 'community' as const,
    }));

    const categoryRows = db
      .prepare(`
        SELECT q.category, COUNT(a.id) as completions, COUNT(DISTINCT a.user_id) as activeLearners
        FROM quizzes q
        LEFT JOIN attempts a ON a.quiz_id = q.id AND a.status IN ('submitted', 'expired')
        WHERE q.is_published = 1 AND q.visibility = 'public' AND q.moderation_status = 'approved'
        GROUP BY q.category
        ORDER BY activeLearners DESC, completions DESC, q.category ASC
      `)
      .all() as Array<{ category: string; completions: number; activeLearners: number }>;

    res.json({
      publicActivity,
      categoryPulse: categoryRows,
    });
  });

  router.post('/community/checkin', requireAuth, (req: AuthedRequest, res: Response) => {
    const reflection = String(req.body?.reflection || '').trim().slice(0, 280);
    if (reflection.length < 5) {
      return res.status(400).json({ error: 'Write at least one short sentence (5+ characters) for your Daily Check-in.' });
    }
    const now = new Date();
    const dateIso = now.toISOString().slice(0, 10);
    const id = `chk-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO daily_checkins (id, user_id, date_iso, reflection, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, date_iso) DO UPDATE SET reflection = excluded.reflection, created_at = excluded.created_at
    `).run(id, req.user!.id, dateIso, reflection, now.toISOString());

    const checkIn = db
      .prepare('SELECT id, date_iso as dateIso, reflection, created_at as createdAt FROM daily_checkins WHERE user_id = ? AND date_iso = ?')
      .get(req.user!.id, dateIso);

    res.status(201).json({ checkIn });
  });

  router.post('/community/polls/:id/vote', requireAuth, (req: AuthedRequest, res: Response) => {
    const poll = db.prepare('SELECT * FROM community_polls WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });

    const optionId = String(req.body?.optionId || '').trim();
    const options = safeJsonParse<Array<{ id: string; label: string }>>(poll.options_json, []);
    if (!options.some((o) => o.id === optionId)) {
      return res.status(400).json({ error: 'Invalid poll option.' });
    }

    db.prepare(`
      INSERT INTO poll_votes (poll_id, user_id, option_id, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(poll_id, user_id) DO UPDATE SET option_id = excluded.option_id, created_at = excluded.created_at
    `).run(req.params.id, req.user!.id, optionId, new Date().toISOString());

    const countsRows = db
      .prepare('SELECT option_id as optionId, COUNT(*) as votes FROM poll_votes WHERE poll_id = ? GROUP BY option_id')
      .all(req.params.id) as Array<{ optionId: string; votes: number }>;
    const countMap = new Map(countsRows.map((c) => [c.optionId, Number(c.votes)]));
    const enrichedOptions = options.map((o) => ({
      id: o.id,
      label: o.label,
      votes: countMap.get(o.id) ?? 0,
    }));

    res.json({
      poll: {
        id: String(poll.id),
        question: String(poll.question),
        category: String(poll.category || 'Platform'),
        options: enrichedOptions,
        totalVotes: enrichedOptions.reduce((sum, o) => sum + o.votes, 0),
        userVoteOptionId: optionId,
        closesAt: String(poll.closes_at),
      },
    });
  });

  // --- Peers & Quiz Duels ---
  router.get('/users/peers', requireAuth, (req: AuthedRequest, res: Response) => {
    const peers = db
      .prepare(`
        SELECT id, name, role, xp
        FROM users
        WHERE id != ? AND email != 'curator@quizversenexus.internal'
        ORDER BY xp DESC
        LIMIT 30
      `)
      .all(req.user!.id);
    res.json({ peers });
  });

  router.get('/duels/leaderboard', (_req, res) => {
    const entries = db
      .prepare(`
        SELECT user_id as userId, display_name as displayName, wins, losses, draws,
               duel_points as duelPoints, updated_at as updatedAt
        FROM duel_stats
        ORDER BY duel_points DESC, wins DESC
        LIMIT 25
      `)
      .all();
    res.json({ leaderboard: entries });
  });

  router.get('/duels/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const duels = db
      .prepare(`
        SELECT id, room_code as roomCode, quiz_id as quizId, quiz_title as quizTitle,
               challenger_id as challengerId, challenger_name as challengerName,
               opponent_id as opponentId, opponent_name as opponentName,
               status, challenger_score as challengerScore, opponent_score as opponentScore,
               winner_id as winnerId, created_at as createdAt, completed_at as completedAt
        FROM quiz_duels
        WHERE challenger_id = ? OR opponent_id = ?
        ORDER BY created_at DESC
        LIMIT 25
      `)
      .all(req.user!.id, req.user!.id);
    res.json({ duels });
  });

  router.get('/duels/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const duel = db
      .prepare(`
        SELECT id, room_code as roomCode, quiz_id as quizId, quiz_title as quizTitle,
               challenger_id as challengerId, challenger_name as challengerName,
               opponent_id as opponentId, opponent_name as opponentName,
               status, challenger_score as challengerScore, opponent_score as opponentScore,
               winner_id as winnerId, created_at as createdAt, completed_at as completedAt
        FROM quiz_duels WHERE id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!duel) return res.status(404).json({ error: 'Duel not found.' });
    if (String(duel.challengerId) !== req.user!.id && String(duel.opponentId) !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    res.json({ duel });
  });

  router.post('/duels/invite', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizId = String(req.body?.quizId || '').trim();
    const opponentId = String(req.body?.opponentId || '').trim();
    if (!quizId || !opponentId) {
      return res.status(400).json({ error: 'Select both a quiz and an opponent to start a Quiz Duel.' });
    }
    if (opponentId === req.user!.id) {
      return res.status(400).json({ error: 'You cannot challenge yourself to a duel.' });
    }
    const opponent = db.prepare('SELECT id, name FROM users WHERE id = ?').get(opponentId) as
      | { id: string; name: string }
      | undefined;
    if (!opponent) return res.status(404).json({ error: 'Opponent account not found.' });

    const duelId = `duel-${crypto.randomUUID().slice(0, 12)}`;
    const room = createArenaRoom(quizId, req.user!.id, req.user!.name, req.user!.role === 'admin', false, 'duel', duelId);
    if (!room) {
      return res.status(400).json({ error: 'Unable to create duel arena for this quiz.' });
    }

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO quiz_duels (
        id, room_code, quiz_id, quiz_title, challenger_id, challenger_name,
        opponent_id, opponent_name, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(duelId, room.code, room.quizId, room.quizTitle, req.user!.id, req.user!.name, opponent.id, opponent.name, now);

    createNotification(
      opponent.id,
      `Quiz Duel Challenge from ${req.user!.name}`,
      `${req.user!.name} challenged you to "${room.quizTitle}" (Room ${room.code}).`,
      'duel_invite',
    );

    const duel = db
      .prepare(`
        SELECT id, room_code as roomCode, quiz_id as quizId, quiz_title as quizTitle,
               challenger_id as challengerId, challenger_name as challengerName,
               opponent_id as opponentId, opponent_name as opponentName,
               status, challenger_score as challengerScore, opponent_score as opponentScore,
               winner_id as winnerId, created_at as createdAt, completed_at as completedAt
        FROM quiz_duels WHERE id = ?
      `)
      .get(duelId);

    res.status(201).json({ duel, room });
  });

  router.post('/duels/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    const duel = db.prepare('SELECT * FROM quiz_duels WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!duel) return res.status(404).json({ error: 'Duel invite not found.' });
    if (String(duel.opponent_id) !== req.user!.id && String(duel.challenger_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    db.prepare("UPDATE quiz_duels SET status = 'active' WHERE id = ? AND status = 'pending'").run(req.params.id);
    const updated = db
      .prepare(`
        SELECT id, room_code as roomCode, quiz_id as quizId, quiz_title as quizTitle,
               challenger_id as challengerId, challenger_name as challengerName,
               opponent_id as opponentId, opponent_name as opponentName,
               status, challenger_score as challengerScore, opponent_score as opponentScore,
               winner_id as winnerId, created_at as createdAt, completed_at as completedAt
        FROM quiz_duels WHERE id = ?
      `)
      .get(req.params.id);
    res.json({ duel: updated });
  });

  router.post('/duels/:id/decline', requireAuth, (req: AuthedRequest, res: Response) => {
    const duel = db.prepare('SELECT * FROM quiz_duels WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!duel) return res.status(404).json({ error: 'Duel invite not found.' });
    if (String(duel.opponent_id) !== req.user!.id && String(duel.challenger_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    db.prepare("UPDATE quiz_duels SET status = 'declined' WHERE id = ? AND status = 'pending'").run(req.params.id);
    res.json({ ok: true });
  });

  // --- Instructor & Organization Management ---
  router.post('/instructor/assign', requireRole('instructor', 'organization', 'admin'), (req: AuthedRequest, res: Response) => {
    const quizId = String(req.body?.quizId || '');
    const studentEmail = String(req.body?.studentEmail || '').trim().toLowerCase();
    const parsedDue = parseOptionalIsoDate(req.body?.dueAt);

    if (!quizId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail)) {
      return res.status(400).json({ error: 'Valid quiz and student email are required.' });
    }
    if (!parsedDue.valid) {
      return res.status(400).json({ error: 'Invalid due date format.' });
    }

    const quizExists = db
      .prepare('SELECT id, title, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
      .get(quizId) as
      | { id: string; title: string; creator_id: string; is_published: number; visibility: string }
      | undefined;
    if (!quizExists) {
      return res.status(404).json({ error: 'Selected quiz not found.' });
    }
    const canAssign =
      quizExists.creator_id === req.user!.id ||
      req.user!.role === 'admin' ||
      (Boolean(quizExists.is_published) && quizExists.visibility === 'public');
    if (!canAssign) {
      return res.status(403).json({ error: 'Cannot assign another creator’s private or unpublished quiz.' });
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO assignments (id, quiz_id, instructor_id, student_email, due_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, quizId, req.user!.id, studentEmail, parsedDue.value, new Date().toISOString());

    const student = db.prepare('SELECT id FROM users WHERE email = ?').get(studentEmail) as { id: string } | undefined;
    if (student) {
      createNotification(student.id, 'New Assessment Assigned', `Your instructor assigned "${quizExists.title}".`, 'assignment');
    }

    res.status(201).json({ id, quizId, studentEmail, dueAt: parsedDue.value });
  });

  router.get('/instructor/overview', requireRole('instructor', 'organization', 'admin'), (req: AuthedRequest, res: Response) => {
    const assignments = db
      .prepare(`
        SELECT asg.*, q.title as quizTitle
        FROM assignments asg
        JOIN quizzes q ON q.id = asg.quiz_id
        WHERE asg.instructor_id = ?
        ORDER BY asg.created_at DESC
      `)
      .all(req.user!.id);

    const submissions = db
      .prepare(`
        SELECT a.id, a.percentage, a.passed, a.submitted_at as submittedAt,
               u.name as studentName, u.email as studentEmail, q.title as quizTitle
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        JOIN users u ON u.id = a.user_id
        WHERE q.creator_id = ? AND a.status IN ('submitted', 'expired')
        ORDER BY a.submitted_at DESC LIMIT 50
      `)
      .all(req.user!.id);

    res.json({ assignments, submissions });
  });

  router.get('/instructor/quizzes/:id/gradebook.csv', requireAuth, (req: AuthedRequest, res: Response) => {
    const quiz = db.prepare('SELECT id, title, creator_id FROM quizzes WHERE id = ?').get(req.params.id) as
      | { id: string; title: string; creator_id: string }
      | undefined;
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.creator_id !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the assessment creator or an administrator can export this gradebook.' });
    }

    const rows = db
      .prepare(`
        SELECT a.id as attemptId, u.name as studentName, u.email as studentEmail,
               a.status, a.percentage, a.earned_marks as earnedMarks, a.total_marks as totalMarks,
               a.passed, a.time_taken_sec as timeTakenSec, a.submitted_at as submittedAt
        FROM attempts a
        JOIN users u ON u.id = a.user_id
        WHERE a.quiz_id = ? AND a.status IN ('submitted', 'expired')
        ORDER BY a.submitted_at DESC
      `)
      .all(quiz.id) as Array<Record<string, unknown>>;

    const escapeCsv = (raw: unknown): string => {
      let s = String(raw ?? '');
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const header = [
      'Attempt ID',
      'Quiz Title',
      'Student Name',
      'Student Email',
      'Status',
      'Percentage',
      'Earned Marks',
      'Total Marks',
      'Passed',
      'Time Taken (sec)',
      'Submitted At',
    ].join(',');

    const lines = rows.map((r) =>
      [
        escapeCsv(r.attemptId),
        escapeCsv(quiz.title),
        escapeCsv(r.studentName),
        escapeCsv(r.studentEmail),
        escapeCsv(r.status),
        escapeCsv(r.percentage),
        escapeCsv(r.earnedMarks),
        escapeCsv(r.totalMarks),
        escapeCsv(r.passed ? 'Passed' : 'Needs Review'),
        escapeCsv(r.timeTakenSec),
        escapeCsv(r.submittedAt),
      ].join(','),
    );

    const safeFileId = String(quiz.id).replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gradebook-${safeFileId}.csv"`);
    res.send([header, ...lines].join('\n'));
  });

  router.get('/student/assignments', requireAuth, (req: AuthedRequest, res: Response) => {
    const items = db
      .prepare(`
        SELECT asg.id, asg.quiz_id as quizId, asg.due_at as dueAt, q.title as quizTitle, q.category, u.name as instructorName
        FROM assignments asg
        JOIN quizzes q ON q.id = asg.quiz_id
        JOIN users u ON u.id = asg.instructor_id
        WHERE LOWER(asg.student_email) = ?
        ORDER BY asg.created_at DESC
      `)
      .all(req.user!.email.toLowerCase());
    res.json({ assignments: items });
  });

  router.post('/organizations', requireRole('organization', 'instructor', 'admin'), (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Organization name required.' });
    const id = `org-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('INSERT INTO organizations (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)').run(id, name, req.user!.id, now);
      db.prepare("INSERT INTO org_members (org_id, user_id, org_role) VALUES (?, ?, 'owner')").run(id, req.user!.id);
    });
    tx();
    res.status(201).json({ organization: { id, name, ownerId: req.user!.id, createdAt: now } });
  });

  router.get('/organizations/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgs = db
      .prepare(`
        SELECT o.id, o.name, o.owner_id as ownerId, o.created_at as createdAt, m.org_role as orgRole,
          (SELECT COUNT(*) FROM org_members om WHERE om.org_id = o.id) as memberCount
        FROM organizations o
        JOIN org_members m ON m.org_id = o.id
        WHERE m.user_id = ?
      `)
      .all(req.user!.id);
    res.json({ organizations: orgs });
  });

  // --- Admin Claim / Elevation & Governance Command Center ---
  router.post('/admin/claim', requireAuth, rateLimit('admin-claim', 8, 60_000), (req: AuthedRequest, res: Response) => {
    const passcode = String(req.body?.passcode || '');
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    if (envPasscode) {
      if (!timingSafeEqualsText(passcode, envPasscode)) {
        return res.status(403).json({ error: 'Invalid administrator passcode.' });
      }
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
      logAudit(req.user!.id, 'admin.elevate_env', 'user', req.user!.id);
      return res.json({ ok: true, role: 'admin' });
    }

    if (isAdminClaimed()) {
      const setting = db.prepare("SELECT value FROM system_settings WHERE key = 'admin_claimed_hash'").get() as { value: string } | undefined;
      if (setting && verifyPassword(passcode, setting.value)) {
        db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
        logAudit(req.user!.id, 'admin.elevate_claimed', 'user', req.user!.id);
        return res.json({ ok: true, role: 'admin' });
      }
      return res.status(403).json({ error: 'Admin access has already been claimed. Enter the claimed admin passcode.' });
    }

    if (passcode.length < 8) {
      return res.status(400).json({ error: 'Choose an admin claim passcode of at least 8 characters.' });
    }

    const hash = hashPassword(passcode);
    db.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('admin_claimed_hash', ?)").run(hash);
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
    logAudit(req.user!.id, 'admin.first_run_claim', 'user', req.user!.id);
    res.json({ ok: true, role: 'admin' });
  });

  router.get('/admin/dashboard', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const users = db
      .prepare('SELECT id, name, email, role, xp, created_at as createdAt FROM users ORDER BY created_at DESC LIMIT 100')
      .all();
    const quizzes = db
      .prepare(`
        SELECT q.id, q.title, q.category, q.is_published as isPublished, q.moderation_status as moderationStatus, u.name as creatorName
        FROM quizzes q JOIN users u ON u.id = q.creator_id
        ORDER BY q.updated_at DESC LIMIT 100
      `)
      .all();
    const reports = db
      .prepare(`
        SELECT r.id, r.quiz_id as quizId, r.reason, r.status, r.created_at as createdAt, q.title as quizTitle, u.email as reporterEmail
        FROM reports r
        JOIN quizzes q ON q.id = r.quiz_id
        JOIN users u ON u.id = r.reporter_id
        ORDER BY r.created_at DESC LIMIT 50
      `)
      .all();
    const auditLogs = db
      .prepare('SELECT id, actor_id as actorId, action, target_type as targetType, target_id as targetId, created_at as createdAt FROM audit_logs ORDER BY created_at DESC LIMIT 50')
      .all();

    res.json({ users, quizzes, reports, auditLogs });
  });

  router.patch('/admin/users/:id/role', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const role = String(req.body?.role || '');
    if (!['student', 'creator', 'instructor', 'organization', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; role: string }
      | undefined;
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.role === 'admin' && role !== 'admin') {
      const adminCount = (
        db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }
      ).c;
      if (adminCount <= 1) {
        return res.status(409).json({ error: 'Cannot demote the sole remaining administrator account.' });
      }
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
    logAudit(req.user!.id, 'admin.change_role', 'user', req.params.id, { role });
    res.json({ ok: true });
  });

  router.patch('/admin/quizzes/:id/moderate', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const status = String(req.body?.moderationStatus || '');
    if (!['approved', 'flagged', 'removed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid moderation status.' });
    }
    db.prepare('UPDATE quizzes SET moderation_status = ? WHERE id = ?').run(status, req.params.id);
    logAudit(req.user!.id, 'admin.moderate_quiz', 'quiz', req.params.id, { status });
    res.json({ ok: true });
  });

  // --- Expansion: Classical Test Theory Quality Report ---
  router.get('/quizzes/:id/quality', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const isPrivileged = String(quizRow.creator_id) === req.user!.id || req.user!.role === 'admin';
    if (!isPrivileged) {
      return res.status(403).json({ error: 'Only quiz owners or admins can view item calibration reports.' });
    }

    const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(req.params.id) as Array<Record<string, unknown>>;
    const questions = qRows.map((r) => mapQuestionRow(r, false));

    const attemptRows = db
      .prepare("SELECT percentage, answers_json, analysis_json FROM attempts WHERE quiz_id = ? AND status IN ('submitted', 'expired')")
      .all(req.params.id) as Array<{ percentage: number; answers_json: string; analysis_json: string }>;

    const parsedAttempts = attemptRows.map((a) => {
      const analysis = safeJsonParse<{ evaluations?: Array<{ questionId: string; isCorrect: boolean }> }>(a.analysis_json, {});
      return {
        percentage: Number(a.percentage) || 0,
        answers: safeJsonParse<Record<string, unknown>>(a.answers_json, {}),
        evaluations: analysis.evaluations || [],
      };
    });

    const report = computeClassicalTestTheory(req.params.id, questions, parsedAttempts);
    const genomeReport = summarizeAssessmentGenomeReport(questions);
    res.json({ report, genomeReport });
  });

  // --- Expansion: QTI-Compatible XML Export ---
  router.get('/quizzes/:id/export-qti', requireAuth, (req: AuthedRequest, res: Response) => {
    const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!quizRow) return res.status(404).json({ error: 'Quiz not found.' });
    const isPrivileged = String(quizRow.creator_id) === req.user!.id || req.user!.role === 'admin';
    if (!isPrivileged) {
      return res.status(403).json({ error: 'Only quiz owners or admins can export QTI packages.' });
    }

    const escapeXml = (val: unknown): string =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(req.params.id) as Array<Record<string, unknown>>;
    const questions = qRows.map((r) => mapQuestionRow(r, true));

    const itemsXml = questions
      .map((q) => {
        const optsXml = q.options
          .map(
            (o) =>
              `          <response_label ident="${escapeXml(o.id)}"><material><mattext texttype="text/plain">${escapeXml(o.text)}</mattext></material></response_label>`,
          )
          .join('\n');
        return `      <item ident="${escapeXml(q.id)}" title="${escapeXml(q.title)}">
        <itemmetadata><qtimetadata><qtimetadatafield><fieldlabel>qmd_itemtype</fieldlabel><fieldentry>${escapeXml(q.type)}</fieldentry></qtimetadatafield></qtimetadata></itemmetadata>
        <presentation>
          <material><mattext texttype="text/plain">${escapeXml(q.title)}</mattext></material>
          <response_lid ident="response1">
            <render_choice>
${optsXml}
            </render_choice>
          </response_lid>
        </presentation>
        <resprocessing>
          <outcomes><decvar maxvalue="${q.marks}" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>
          <respcondition><conditionvar><varequal respident="response1">${escapeXml(JSON.stringify(q.correctAnswer))}</varequal></conditionvar><setvar varname="SCORE">${q.marks}</setvar></respcondition>
        </resprocessing>
        <itemfeedback ident="explanation"><material><mattext texttype="text/plain">${escapeXml(q.explanation || '')}</mattext></material></itemfeedback>
      </item>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<questestinterop>
  <assessment ident="${escapeXml(quizRow.id)}" title="${escapeXml(quizRow.title)}">
    <qtimetadata>
      <qtimetadatafield><fieldlabel>category</fieldlabel><fieldentry>${escapeXml(quizRow.category)}</fieldentry></qtimetadatafield>
      <qtimetadatafield><fieldlabel>passing_score</fieldlabel><fieldentry>${Number(quizRow.passing_score)}</fieldentry></qtimetadatafield>
    </qtimetadata>
    <section ident="root_section">
${itemsXml}
    </section>
  </assessment>
</questestinterop>`;

    const safeFileId = String(req.params.id).replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="quiz-${safeFileId}-qti.xml"`);
    res.send(xml);
  });

  // --- Expansion: Knowledge Graph Explorer ---
  router.get('/intelligence/knowledge-graph', (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT qz.id as quizId, qz.category, q.topic
        FROM questions q
        JOIN quizzes qz ON qz.id = q.quiz_id
        WHERE qz.is_published = 1 AND qz.moderation_status = 'approved' AND qz.visibility = 'public'
      `)
      .all() as Array<{ quizId: string; category: string; topic: string }>;

    const topicMap = new Map<string, { label: string; category: string; questionCount: number; quizIds: Set<string> }>();
    for (const r of rows) {
      const topic = (r.topic || 'General').trim();
      const entry = topicMap.get(topic) || {
        label: topic,
        category: r.category || 'General',
        questionCount: 0,
        quizIds: new Set<string>(),
      };
      entry.questionCount += 1;
      entry.quizIds.add(r.quizId);
      topicMap.set(topic, entry);
    }

    const masteryByTopic = new Map<string, number>();
    if (req.user) {
      const attemptRows = db
        .prepare("SELECT analysis_json FROM attempts WHERE user_id = ? AND status IN ('submitted', 'expired') ORDER BY submitted_at ASC LIMIT 50")
        .all(req.user.id) as Array<{ analysis_json: string }>;

      const bktPrior = new Map<string, number>();
      for (const att of attemptRows) {
        const analysis = safeJsonParse<{ evaluations?: Array<{ topic: string; isCorrect: boolean }> }>(att.analysis_json, {});
        for (const ev of analysis.evaluations || []) {
          const prev = bktPrior.get(ev.topic) ?? 0.3;
          bktPrior.set(ev.topic, updateBayesianKnowledgeMastery(prev, ev.isCorrect));
        }
      }
      bktPrior.forEach((p, topic) => {
        masteryByTopic.set(topic, Math.round(p * 100));
      });
    }

    const nodes = Array.from(topicMap.values()).map((entry) => ({
      id: entry.label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      label: entry.label,
      category: entry.category,
      questionCount: entry.questionCount,
      masteryPct: req.user ? (masteryByTopic.get(entry.label) ?? null) : null,
      quizIds: Array.from(entry.quizIds),
    }));

    res.json({ nodes });
  });

  // --- Expansion: AI Draft Independent Verification ---
  router.post('/ai/verify-question', requireAuth, rateLimit('ai', 15, 60_000), async (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const options = Array.isArray(req.body?.options) ? req.body.options : [];
    const correctAnswer = req.body?.correctAnswer;
    const topic = String(req.body?.topic || 'General').trim();

    if (!title) {
      return res.status(400).json({ error: 'Question stem is required for verification.' });
    }

    try {
      const audit = await verifyQuestionDraftWithAi({ title, options, correctAnswer, topic, userId: req.user!.id });
      res.json({ audit });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to run AI verification.',
        });
      }
      res.status(502).json({ error: `Verification service error: ${msg}` });
    }
  });

  // --- Expansion: Privacy & GDPR Data Governance ---
  router.get('/privacy/export', requireAuth, (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const profile = db
      .prepare('SELECT id, name, email, role, xp, streak_days as streakDays, locale, timezone, created_at as createdAt FROM users WHERE id = ?')
      .get(userId);
    const quizzes = db.prepare('SELECT * FROM quizzes WHERE creator_id = ?').all(userId);
    const rawAttempts = db
      .prepare(`
        SELECT a.*, q.result_visibility as quizResultVisibility, q.creator_id as quizCreatorId
        FROM attempts a
        JOIN quizzes q ON q.id = a.quiz_id
        WHERE a.user_id = ?
      `)
      .all(userId) as Array<Record<string, unknown>>;

    const attempts = rawAttempts.map((row) => {
      const { quizResultVisibility, quizCreatorId, ...rest } = row;
      const canSeeBreakdown =
        String(row.status) !== 'in_progress' &&
        (String(quizResultVisibility) === 'immediate_with_answers' ||
          String(quizCreatorId) === userId ||
          req.user!.role === 'admin');
      return canSeeBreakdown
        ? rest
        : {
            ...rest,
            analysis_json: '{}',
          };
    });

    const certificates = db.prepare('SELECT * FROM certificates WHERE user_id = ?').all(userId);
    const achievements = db.prepare('SELECT * FROM achievements WHERE user_id = ?').all(userId);
    const learningMemories = db.prepare('SELECT * FROM learning_memories WHERE user_id = ?').all(userId);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizverse-nexus-data-export.json"');
    res.send(
      JSON.stringify(
        { exportedAt: new Date().toISOString(), profile, quizzes, attempts, certificates, achievements, learningMemories },
        null,
        2,
      ),
    );
  });

  router.delete('/privacy/account', requireAuth, (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    logAudit(userId, 'privacy.account_delete', 'user', userId);
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM achievements WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM reviews WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM org_members WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    });
    tx();
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- Expansion: Nexus Science Lab -> Live Telemetry Quiz Generator ---
  router.post('/simulations/generate-quiz', requireAuth, (req: AuthedRequest, res: Response) => {
    const rawSimType = String(req.body?.simType || 'projectile').toLowerCase();
    const simType: 'projectile' | 'pendulum' | 'calculus' | 'chemistry' | 'algorithm' =
      rawSimType === 'pendulum' ||
      rawSimType === 'calculus' ||
      rawSimType === 'chemistry' ||
      rawSimType === 'algorithm'
        ? rawSimType
        : 'projectile';

    const params = (req.body?.params || {}) as Record<string, unknown>;
    const projectileParamsInput = (req.body?.projectileParams || params) as Record<string, unknown>;
    const pendulumParamsInput = (req.body?.pendulumParams || params) as Record<string, unknown>;
    const calculusParamsInput = (req.body?.calculusParams || params) as Record<string, unknown>;
    const chemistryParamsInput = (req.body?.chemistryParams || params) as Record<string, unknown>;
    const algorithmParamsInput = (req.body?.algorithmParams || params) as Record<string, unknown>;
    const snapshot = (req.body?.snapshot || {}) as Record<string, unknown>;

    const projectileParams = {
      velocityMps: Number(projectileParamsInput.velocityMps) || 28,
      angleDeg: Number(projectileParamsInput.angleDeg) || 45,
      gravityMps2: Number(projectileParamsInput.gravityMps2) || 9.81,
      dragCoeff: Number(projectileParamsInput.dragCoeff) >= 0 ? Number(projectileParamsInput.dragCoeff) : 0.02,
    };
    const pendulumParams = {
      lengthM: Number(pendulumParamsInput.lengthM) || 1.5,
      gravityMps2: Number(pendulumParamsInput.gravityMps2) || 9.81,
      initialAngleDeg: Number(pendulumParamsInput.initialAngleDeg) || 30,
      damping: Number(pendulumParamsInput.damping) >= 0 ? Number(pendulumParamsInput.damping) : 0.08,
    };
    const calculusParams = {
      presetId: (String(calculusParamsInput.presetId || 'quadratic') as CalculusPresetId),
      xMax: Number(calculusParamsInput.xMax) || 4,
      steps: Number(calculusParamsInput.steps) || 12,
    };
    const chemistryParams = {
      reactionId: (String(chemistryParamsInput.reactionId || 'haber_ammonia') as ChemistryReactionId),
      massAGrams: Number(chemistryParamsInput.massAGrams) || 28,
      massBGrams: Number(chemistryParamsInput.massBGrams) || 9,
    };
    const algorithmParams = {
      algorithmId: (String(algorithmParamsInput.algorithmId || 'bubble_sort') as AlgorithmId),
      inputArray: Array.isArray(algorithmParamsInput.inputArray)
        ? algorithmParamsInput.inputArray.map(Number)
        : [38, 12, 47, 5, 29, 18],
    };

    const generated = buildSimulationQuizQuestions({
      simType,
      projectile:
        simType === 'projectile'
          ? (snapshot.points ? (snapshot as unknown as ReturnType<typeof simulateProjectileMotion>) : simulateProjectileMotion(projectileParams))
          : undefined,
      projectileParams,
      pendulum:
        simType === 'pendulum'
          ? (snapshot.points ? (snapshot as unknown as ReturnType<typeof simulatePendulumMotion>) : simulatePendulumMotion(pendulumParams))
          : undefined,
      pendulumParams,
      calculus:
        simType === 'calculus'
          ? (snapshot.samples
              ? (snapshot as unknown as ReturnType<typeof evaluateCalculusLab>)
              : evaluateCalculusLab({ presetId: calculusParams.presetId, xMin: 0, xMax: calculusParams.xMax, steps: calculusParams.steps }))
          : undefined,
      calculusParams,
      chemistry:
        simType === 'chemistry' ? simulateChemistryReaction(chemistryParams) : undefined,
      chemistryParams,
      algorithm:
        simType === 'algorithm' ? simulateAlgorithmTrace(algorithmParams) : undefined,
      algorithmParams,
    });

    const quizId = `sim-qz-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const titleMap: Record<'projectile' | 'pendulum' | 'calculus' | 'chemistry' | 'algorithm', string> = {
      projectile: `Science Lab Assessment: Projectile Drag (${projectileParams.velocityMps} m/s @ ${projectileParams.angleDeg}°)`,
      pendulum: `Science Lab Assessment: Pendulum Dynamics (L=${pendulumParams.lengthM}m, θ₀=${pendulumParams.initialAngleDeg}°)`,
      calculus: `Science Lab Assessment: Calculus & Riemann (${calculusParams.presetId}, n=${calculusParams.steps})`,
      chemistry: `Chemistry Lab Assessment: Stoichiometry (${chemistryParams.reactionId})`,
      algorithm: `CS Algorithm Lab Assessment: ${algorithmParams.algorithmId.replace('_', ' ')}`,
    };
    const category =
      simType === 'calculus'
        ? 'Mathematics'
        : simType === 'chemistry'
          ? 'Chemistry'
          : simType === 'algorithm'
            ? 'Computer Science'
            : 'Physics';
    const title = titleMap[simType];

    const insertTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO quizzes (
          id, creator_id, title, description, category, difficulty, instructions,
          duration_minutes, passing_score, max_attempts, is_published, visibility,
          randomize_questions, randomize_options, negative_marking, partial_credit,
          result_visibility, tags_json, resources_json, moderation_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'intermediate', ?, 10, 60, 0, 0, 'private', 0, 1, 0, 0, 'immediate_with_answers', ?, '[]', 'approved', ?, ?)
      `).run(
        quizId,
        req.user!.id,
        title,
        'Live telemetry assessment generated directly from your Nexus Science Lab simulation parameters.',
        category,
        'Answer using telemetry observed from your simulation run.',
        JSON.stringify(['Nexus Science Lab', simType, category]),
        now,
        now,
      );

      const insertQ = db.prepare(`
        INSERT INTO questions (
          id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
          correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
          partial_credit, time_limit_sec, media_url, media_type, tags_json, learning_objective,
          cognitive_level, source_origin, genome_tags_json,
          in_question_bank, is_ai_draft, ai_source_ref, version, position, created_at
        ) VALUES (?, ?, ?, 'multiple_choice', ?, '', ?, '[]', ?, ?, ?, ?, 'Live Simulation Telemetry', ?, 0, 0, NULL, '', '', ?, ?, ?, 'simulation_lab', ?, 0, 1, 'Nexus Science Lab', 1, ?, ?)
      `);

      generated.forEach((q, idx) => {
        insertQ.run(
          `sim-q-${crypto.randomUUID().slice(0, 10)}`,
          quizId,
          req.user!.id,
          q.title,
          JSON.stringify(q.options),
          JSON.stringify(q.correctAnswer),
          q.explanation,
          q.difficulty,
          q.topic,
          q.marks,
          JSON.stringify([simType, 'simulation_lab']),
          q.learningObjective,
          q.cognitiveLevel,
          JSON.stringify([simType, q.cognitiveLevel]),
          idx,
          now,
        );
      });
    });

    insertTx();
    logAudit(req.user!.id, 'simulation.generate_quiz', 'quiz', quizId, { simType, questionCount: generated.length });
    emitDomainEvent({
      eventType: 'SimulationQuizGenerated',
      actorId: req.user!.id,
      entityType: 'quiz',
      entityId: quizId,
      payload: { simType, title, questionCount: generated.length },
    });

    res.status(201).json({
      quizId,
      title,
      category,
      questionCount: generated.length,
    });
  });

  return router;
}
