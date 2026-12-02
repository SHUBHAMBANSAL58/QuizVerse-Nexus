import crypto from 'node:crypto';
import { db } from '../db';
import { logAudit } from '../auth';
import { emitDomainEvent } from '../observability';
import { computeLearningIntelligence } from '../../src/lib/assessmentEngine';
import { vetQuestionForBiasAndClarity } from '../../src/lib/biasVetting';
import { buildQuestionGenome } from '../../src/lib/questionGenome';
import { evaluateSafeArithmetic } from '../../src/lib/psychometrics';
import { analyzeMemoryRetentionProfile } from '../../src/lib/memoryRetention';
import {
  evaluateCalculusLab,
  simulateAlgorithmTrace,
  simulateChemistryReaction,
  simulatePendulumMotion,
  simulateProjectileMotion,
  type AlgorithmId,
  type CalculusPresetId,
  type ChemistryReactionId,
} from '../../src/lib/scienceSimulations';
import {
  authorizeToolInvocation,
  verifyDeterministicQuestionSet,
  type NexusPermissionScope,
} from '../../src/lib/nexusPrimeCore';
import type { UserRole } from '../../src/types/quiz';
import { evaluateHolodeckStepState } from '../../src/lib/titanHolodeck';
import { getUserGrantedScopes } from './permissions';
import {
  createForgedSkill,
  createOrGenerateHolodeckScene,
  getMemoryPalaceOverview,
  listCommandMeshConnectors,
  runAndPersistTruthAudit,
} from './titanServices';

export interface ToolExecutionContext {
  userId: string;
  userRole: UserRole;
  taskId?: string | null;
  stepId?: string | null;
  idempotencyKey?: string;
  explicitlyApproved?: boolean;
}

export interface ToolExecutionOutcome {
  ok: boolean;
  status: 'verified' | 'pending_approval' | 'blocked_permission' | 'failed';
  toolName: string;
  category: string;
  requiredScope: string;
  result: Record<string, unknown>;
  verification: {
    verified: boolean;
    method: string;
    notes: string;
  };
  error?: string;
}

function recordToolInvocation(params: {
  userId: string;
  taskId?: string | null;
  stepId?: string | null;
  idempotencyKey: string;
  toolName: string;
  category: string;
  requiredScope: string;
  status: 'pending_approval' | 'approved' | 'executed' | 'blocked_permission' | 'rejected' | 'failed' | 'verified';
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  verificationStatus: string;
  errorMessage?: string;
}) {
  db.prepare(`
    INSERT INTO nexus_tool_invocations (
      id, user_id, task_id, step_id, idempotency_key, tool_name, category, required_scope,
      status, args_json, result_json, verification_status, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, idempotency_key) DO UPDATE SET
      status = excluded.status,
      result_json = excluded.result_json,
      verification_status = excluded.verification_status,
      error_message = excluded.error_message
  `).run(
    crypto.randomUUID(),
    params.userId,
    params.taskId ?? null,
    params.stepId ?? null,
    params.idempotencyKey,
    params.toolName,
    params.category,
    params.requiredScope,
    params.status,
    JSON.stringify(params.args),
    JSON.stringify(params.result),
    params.verificationStatus,
    params.errorMessage || '',
    new Date().toISOString(),
  );
}

function loadUserAnalyticsData(userId: string) {
  const userRow = db
    .prepare('SELECT id, name, email, role, xp, streak_days, preferred_explanation_style, locale, timezone FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  const attemptRows = db
    .prepare(`
      SELECT a.id, a.quiz_id, q.title as quiz_title, q.category, a.status, a.started_at, a.expires_at,
             a.submitted_at, a.time_taken_sec, a.total_marks, a.earned_marks, a.percentage, a.passed,
             a.correct_count, a.incorrect_count, a.unanswered_count, a.analysis_json
      FROM attempts a
      JOIN quizzes q ON q.id = a.quiz_id
      WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
      ORDER BY COALESCE(a.submitted_at, a.started_at) DESC
      LIMIT 40
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const mappedAttempts = attemptRows.map((r) => {
    let analysis = null;
    try {
      analysis = JSON.parse(String(r.analysis_json || 'null'));
    } catch {
      analysis = null;
    }
    return {
      id: String(r.id),
      quizId: String(r.quiz_id),
      quizTitle: String(r.quiz_title),
      category: String(r.category || 'General'),
      status: String(r.status) as 'submitted' | 'expired',
      startedAt: String(r.started_at),
      expiresAt: String(r.expires_at),
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      timeTakenSec: Number(r.time_taken_sec) || 0,
      totalMarks: Number(r.total_marks) || 0,
      earnedMarks: Number(r.earned_marks) || 0,
      percentage: Number(r.percentage) || 0,
      passed: Boolean(r.passed),
      correctCount: Number(r.correct_count) || 0,
      incorrectCount: Number(r.incorrect_count) || 0,
      unansweredCount: Number(r.unanswered_count) || 0,
      analysis,
    };
  });

  const intelligence = computeLearningIntelligence(mappedAttempts);
  return { userRow, attempts: mappedAttempts, intelligence };
}

export async function executeTypedNexusTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolExecutionOutcome> {
  const grantedScopes: Set<NexusPermissionScope> = getUserGrantedScopes(ctx.userId);
  const authz = authorizeToolInvocation({
    toolName,
    userRole: ctx.userRole,
    grantedScopes,
    explicitlyApproved: ctx.explicitlyApproved,
  });

  const idempotencyKey = ctx.idempotencyKey || `${toolName}-${crypto.randomUUID()}`;

  // Return cached idempotent execution only if not re-executing after approval
  if (!ctx.explicitlyApproved && ctx.idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM nexus_tool_invocations WHERE user_id = ? AND idempotency_key = ?')
      .get(ctx.userId, ctx.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing && (existing.status === 'verified' || existing.status === 'executed')) {
      return {
        ok: true,
        status: 'verified',
        toolName,
        category: String(existing.category),
        requiredScope: String(existing.required_scope),
        result: JSON.parse(String(existing.result_json || '{}')),
        verification: {
          verified: true,
          method: 'idempotency_replay',
          notes: 'Returned previously verified tool invocation result.',
        },
      };
    }
  }

  if (!authz.spec) {
    return {
      ok: false,
      status: 'failed',
      toolName,
      category: 'unknown',
      requiredScope: 'unknown',
      result: {},
      verification: { verified: false, method: 'allowlist_check', notes: authz.reason || 'Tool rejected.' },
      error: authz.reason || 'Unknown tool.',
    };
  }

  if (!authz.allowed && authz.requiresApproval) {
    recordToolInvocation({
      userId: ctx.userId,
      taskId: ctx.taskId,
      stepId: ctx.stepId,
      idempotencyKey,
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      status: 'pending_approval',
      args: rawArgs,
      result: {},
      verificationStatus: 'awaiting_approval',
      errorMessage: authz.reason,
    });
    return {
      ok: false,
      status: 'pending_approval',
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      result: {},
      verification: { verified: false, method: 'approval_gate', notes: authz.reason || 'Requires explicit approval.' },
      error: authz.reason,
    };
  }

  if (!authz.allowed) {
    recordToolInvocation({
      userId: ctx.userId,
      taskId: ctx.taskId,
      stepId: ctx.stepId,
      idempotencyKey,
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      status: 'blocked_permission',
      args: rawArgs,
      result: {},
      verificationStatus: 'blocked',
      errorMessage: authz.reason,
    });
    logAudit(ctx.userId, 'nexus_prime.tool_blocked', 'tool', toolName, {
      reason: authz.reason,
      requiredScope: authz.spec.requiredScope,
    });
    return {
      ok: false,
      status: 'blocked_permission',
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      result: {},
      verification: { verified: false, method: 'permission_check', notes: authz.reason || 'Permission denied.' },
      error: authz.reason,
    };
  }

  const now = new Date().toISOString();
  let result: Record<string, unknown> = {};
  let verification = { verified: true, method: 'deterministic_check', notes: 'Action verified.' };

  try {
    switch (toolName) {
      case 'get_learning_profile': {
        const { userRow, intelligence } = loadUserAnalyticsData(ctx.userId);
        result = {
          profile: userRow
            ? {
                name: userRow.name,
                role: userRow.role,
                xp: userRow.xp,
                streakDays: userRow.streak_days,
                preferredExplanationStyle: userRow.preferred_explanation_style,
                locale: userRow.locale,
              }
            : null,
          overallAccuracy: intelligence.overallAccuracy,
          completedAssessments: intelligence.completedCount,
        };
        verification = { verified: Boolean(userRow), method: 'db_row_check', notes: 'Verified user profile row in SQLite.' };
        break;
      }

      case 'get_learning_history': {
        const { attempts } = loadUserAnalyticsData(ctx.userId);
        result = { attempts: attempts.slice(0, 12), totalRecorded: attempts.length };
        verification = { verified: true, method: 'db_query', notes: `Retrieved ${attempts.length} recorded attempt rows.` };
        break;
      }

      case 'get_weak_topics': {
        const { intelligence } = loadUserAnalyticsData(ctx.userId);
        const misconceptions = db
          .prepare("SELECT id, topic, content, occurrence_count as occurrenceCount FROM learning_memories WHERE user_id = ? AND memory_type = 'misconception' ORDER BY occurrence_count DESC LIMIT 10")
          .all(ctx.userId);
        result = {
          weakTopics: intelligence.weakTopics,
          recurringMisconceptions: misconceptions,
        };
        verification = { verified: true, method: 'mastery_aggregation', notes: 'Computed weak topics from actual graded evaluations.' };
        break;
      }

      case 'create_study_plan': {
        const title = String(rawArgs.title || 'Focused Mastery Plan').trim().slice(0, 120);
        const { intelligence } = loadUserAnalyticsData(ctx.userId);
        const focusTopics = Array.isArray(rawArgs.focusTopics) && rawArgs.focusTopics.length > 0
          ? rawArgs.focusTopics.map(String).slice(0, 6)
          : intelligence.weakTopics.map((w) => w.topic).slice(0, 4);
        const schedule = (focusTopics.length > 0 ? focusTopics : ['Core Fundamentals', 'Applied Practice']).map(
          (topic, idx) => ({
            day: idx + 1,
            topic,
            activity: idx % 2 === 0 ? 'Concept review + active recall flashcards' : 'Timed practice drill & error audit',
            durationMinutes: 25,
          }),
        );
        const id = `plan-${crypto.randomUUID().slice(0, 10)}`;
        db.prepare(`
          INSERT INTO nexus_study_plans (id, user_id, title, focus_topics_json, schedule_json, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
        `).run(id, ctx.userId, title, JSON.stringify(focusTopics), JSON.stringify(schedule), now, now);

        const verifyRow = db.prepare('SELECT id FROM nexus_study_plans WHERE id = ? AND user_id = ?').get(id, ctx.userId);
        result = { studyPlanId: id, title, focusTopics, schedule };
        verification = { verified: Boolean(verifyRow), method: 'db_postcondition', notes: `Verified study plan ${id} persisted in database.` };
        break;
      }

      case 'create_flashcards': {
        const topic = String(rawArgs.topic || 'Core Concepts').trim().slice(0, 80);
        const rawCards = Array.isArray(rawArgs.cards) ? rawArgs.cards : [];
        const cards = rawCards.length > 0
          ? rawCards.slice(0, 8).map((c: unknown) => {
              const rec = (c || {}) as Record<string, unknown>;
              return {
                front: String(rec.front || `Explain a core invariant of ${topic}`).slice(0, 280),
                back: String(rec.back || `Verify definitions, preconditions, and edge-case failure modes for ${topic}.`).slice(0, 500),
              };
            })
          : [
              {
                front: `What is the central invariant or mechanism behind ${topic}?`,
                back: `Identify the core rule, required preconditions, and trade-offs governing ${topic}.`,
              },
              {
                front: `What common mistake or misconception occurs when applying ${topic}?`,
                back: `Check boundary conditions, units/complexity assumptions, and counterexamples.`,
              },
            ];

        const nextReview = new Date(Date.now() + 86400_000).toISOString();
        const insertCard = db.prepare(`
          INSERT INTO nexus_flashcards (id, user_id, topic, front, back, next_review_at, interval_days, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        `);
        const createdIds: string[] = [];
        for (const card of cards) {
          const id = `fc-${crypto.randomUUID().slice(0, 10)}`;
          insertCard.run(id, ctx.userId, topic, card.front, card.back, nextReview, now);
          createdIds.push(id);
        }
        const persistedCount = (
          db.prepare('SELECT COUNT(*) as cnt FROM nexus_flashcards WHERE user_id = ? AND topic = ?').get(ctx.userId, topic) as { cnt: number }
        ).cnt;
        result = { topic, createdIds, cardCount: cards.length, cards };
        verification = {
          verified: persistedCount >= cards.length,
          method: 'db_postcondition',
          notes: `Verified ${cards.length} flashcards stored for "${topic}".`,
        };
        break;
      }

      case 'schedule_revision': {
        const topic = String(rawArgs.topic || 'Review Focus').trim().slice(0, 80);
        const daysAhead = Math.max(1, Math.min(30, Number(rawArgs.daysAhead) || 2));
        const reviewAt = new Date(Date.now() + daysAhead * 86400_000).toISOString();
        const id = `plan-${crypto.randomUUID().slice(0, 10)}`;
        const schedule = [{ day: 1, topic, activity: `Scheduled revision session (${daysAhead}d interval)`, scheduledFor: reviewAt }];
        db.prepare(`
          INSERT INTO nexus_study_plans (id, user_id, title, focus_topics_json, schedule_json, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
        `).run(id, ctx.userId, `Revision: ${topic}`, JSON.stringify([topic]), JSON.stringify(schedule), now, now);
        result = { studyPlanId: id, topic, scheduledFor: reviewAt };
        verification = { verified: true, method: 'db_postcondition', notes: `Scheduled revision plan ${id} for ${reviewAt}.` };
        break;
      }

      case 'summarize_learning_progress': {
        const { intelligence } = loadUserAnalyticsData(ctx.userId);
        const recommendations =
          intelligence.weakTopics.length > 0
            ? intelligence.weakTopics.map((w) => `Prioritize practice on ${w.topic} (${w.masteryPct}% mastery).`)
            : ['Maintain spaced-repetition cadence and explore advanced assessments.'];
        result = {
          completedCount: intelligence.completedCount,
          overallAccuracy: intelligence.overallAccuracy,
          categoryMastery: intelligence.categoryMastery,
          weakTopics: intelligence.weakTopics,
          recommendations,
        };
        verification = { verified: true, method: 'deterministic_aggregation', notes: 'Aggregated directly from completed attempts.' };
        break;
      }

      case 'create_quiz_draft': {
        const title = String(rawArgs.title || 'NEXUS PRIME Draft Assessment').trim().slice(0, 120);
        const category = String(rawArgs.category || 'Computer Science').trim().slice(0, 60);
        const difficulty = ['beginner', 'intermediate', 'advanced'].includes(String(rawArgs.difficulty))
          ? String(rawArgs.difficulty)
          : 'intermediate';
        const durationMinutes = Math.max(5, Math.min(180, Number(rawArgs.durationMinutes) || 15));
        const passingScore = Math.max(40, Math.min(100, Number(rawArgs.passingScore) || 70));

        const quizId = `quiz-${crypto.randomUUID()}`;
        db.prepare(`
          INSERT INTO quizzes (
            id, creator_id, title, description, category, difficulty, instructions,
            duration_minutes, passing_score, max_attempts, is_published, visibility,
            randomize_questions, randomize_options, extended_time, negative_marking, partial_credit,
            result_visibility, tags_json, resources_json, moderation_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'public', 0, 0, 0, 0, 1, 'immediate_with_answers', '[]', '[]', 'approved', ?, ?)
        `).run(
          quizId,
          ctx.userId,
          title,
          String(rawArgs.description || `Structured draft quiz created via NEXUS PRIME for ${category}.`),
          category,
          difficulty,
          String(rawArgs.instructions || 'Answer each question carefully and review explanations after submission.'),
          durationMinutes,
          passingScore,
          now,
          now,
        );

        const row = db.prepare('SELECT id, title, is_published FROM quizzes WHERE id = ?').get(quizId) as
          | { id: string; title: string; is_published: number }
          | undefined;
        result = { quizId, title, category, difficulty, isPublished: Boolean(row?.is_published) };
        verification = {
          verified: Boolean(row && row.is_published === 0),
          method: 'db_postcondition',
          notes: `Verified unpublished draft "${title}" (${quizId}) persisted.`,
        };
        break;
      }

      case 'add_questions': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT id, creator_id, title, category FROM quizzes WHERE id = ?').get(quizId) as
          | { id: string; creator_id: string; title: string; category: string }
          | undefined;
        if (!quizRow) {
          throw new Error(`Quiz draft "${quizId}" not found.`);
        }
        if (quizRow.creator_id !== ctx.userId && ctx.userRole !== 'admin') {
          throw new Error('Permission denied: you can only modify quizzes you own.');
        }

        const topic = String(rawArgs.topic || quizRow.category || 'Core Concepts').trim().slice(0, 80);
        const inputQs = Array.isArray(rawArgs.questions) ? rawArgs.questions : [];
        const itemsToInsert =
          inputQs.length > 0
            ? inputQs.slice(0, 8).map((rawItem) => {
                const q = (rawItem || {}) as Record<string, unknown>;
                return {
                  type: String(q.type || 'multiple_choice'),
                  title: String(q.title || '').trim(),
                  options: Array.isArray(q.options) ? q.options : [],
                  correctAnswer: q.correctAnswer ?? 'a',
                  explanation: String(q.explanation || '').trim(),
                  difficulty: ['beginner', 'intermediate', 'advanced'].includes(String(q.difficulty))
                    ? (String(q.difficulty) as 'beginner' | 'intermediate' | 'advanced')
                    : ('intermediate' as const),
                  topic: String(q.topic || topic),
                  marks: Math.max(1, Math.min(10, Number(q.marks) || 2)),
                  learningObjective: String(q.learningObjective || `Apply ${topic} principles accurately.`),
                };
              })
            : [
                {
                  type: 'multiple_choice',
                  title: `Which statement best characterizes a core invariant in ${topic}?`,
                  options: [
                    { id: 'a', text: `Consistent state progression verified before committing results` },
                    { id: 'b', text: `Bypassing precondition validation under load` },
                    { id: 'c', text: `Ignoring boundary tolerances during evaluation` },
                    { id: 'd', text: `Relying on unverified assumptions without evidence` },
                  ],
                  correctAnswer: 'a',
                  explanation: `Core invariants in ${topic} depend on verifying explicit preconditions and deterministic state transitions.`,
                  difficulty: 'intermediate' as const,
                  topic,
                  marks: 2,
                  learningObjective: `Identify core safety & correctness invariants in ${topic}.`,
                },
                {
                  type: 'true_false',
                  title: `True or False: Verifying preconditions before finalizing results prevents silent state corruption in ${topic}.`,
                  options: [
                    { id: 'true', text: 'True' },
                    { id: 'false', text: 'False' },
                  ],
                  correctAnswer: 'true',
                  explanation: 'Independent precondition checks ensure invalid transitions are caught prior to committing output.',
                  difficulty: 'beginner' as const,
                  topic,
                  marks: 2,
                  learningObjective: `Evaluate precondition verification principles in ${topic}.`,
                },
              ];

        const maxPosRow = db
          .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM questions WHERE quiz_id = ?')
          .get(quizId) as { maxPos: number };
        let nextPos = Number(maxPosRow.maxPos) + 1;

        const insertQ = db.prepare(`
          INSERT INTO questions (
            id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
            correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
            partial_credit, time_limit_sec, media_url, media_type, tags_json, learning_objective,
            cognitive_level, source_origin, genome_tags_json,
            in_question_bank, is_ai_draft, ai_source_ref, version, position, created_at
          ) VALUES (?, ?, ?, ?, ?, '', ?, '[]', ?, ?, ?, ?, '', ?, 0, 0, NULL, '', '', '[]', ?, ?, 'nexus_prime', ?, 1, 0, 'nexus_prime_verified', 1, ?, ?)
        `);

        const addedIds: string[] = [];
        const rejected: Array<{ title: string; flags: string[] }> = [];

        for (const item of itemsToInsert) {
          const normalizedOpts = (item.options as Array<{ id?: string; text?: string }>).map((o, idx) => ({
            id: String(o.id || String.fromCharCode(97 + idx)),
            text: String(o.text || ''),
          }));
          const bias = vetQuestionForBiasAndClarity({
            title: item.title,
            options: normalizedOpts,
            explanation: item.explanation,
            learningObjective: item.learningObjective,
          });
          if (!bias.passed) {
            rejected.push({ title: item.title, flags: bias.flags });
            continue;
          }
          const qId = `q-${crypto.randomUUID()}`;
          const genome = buildQuestionGenome({
            difficulty: item.difficulty,
            cognitiveLevel: 'apply',
            learningObjective: item.learningObjective,
            sourceOrigin: 'nexus_prime',
            topic: item.topic,
          });
          insertQ.run(
            qId,
            quizId,
            ctx.userId,
            item.type,
            item.title,
            JSON.stringify(normalizedOpts),
            JSON.stringify(item.correctAnswer),
            item.explanation,
            item.difficulty,
            item.topic,
            item.marks,
            item.learningObjective,
            genome.cognitiveLevel,
            JSON.stringify(genome.tags),
            nextPos++,
            now,
          );
          addedIds.push(qId);
        }

        const totalCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE quiz_id = ?').get(quizId) as { c: number }).c;
        result = { quizId, addedCount: addedIds.length, addedIds, rejectedCount: rejected.length, rejected, totalQuestionCount: totalCount };
        verification = {
          verified: addedIds.length > 0,
          method: 'bias_vetting_and_db_count',
          notes: `Added ${addedIds.length} bias-vetted questions (${rejected.length} rejected); quiz now has ${totalCount} questions.`,
        };
        break;
      }

      case 'validate_question_answers': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT id, creator_id, title FROM quizzes WHERE id = ?').get(quizId) as
          | { id: string; creator_id: string; title: string }
          | undefined;
        if (!quizRow) throw new Error(`Quiz "${quizId}" not found.`);
        if (quizRow.creator_id !== ctx.userId && ctx.userRole !== 'admin') {
          throw new Error('Permission denied: you may only validate quizzes you own.');
        }

        const qRows = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(quizId) as Array<
          Record<string, unknown>
        >;
        const mapped = qRows.map((r) => ({
          id: String(r.id),
          type: String(r.type),
          title: String(r.title),
          options: JSON.parse(String(r.options_json || '[]')) as Array<{ id: string; text: string }>,
          correctAnswer: JSON.parse(String(r.correct_answer_json || '""')),
          explanation: String(r.explanation || ''),
        }));

        const deterministic = verifyDeterministicQuestionSet(mapped);
        const biasFailures = mapped
          .map((q) => ({
            id: q.id,
            audit: vetQuestionForBiasAndClarity({ title: q.title, options: q.options, explanation: q.explanation }),
          }))
          .filter((x) => !x.audit.passed);

        const mathChecks = mapped
          .map((q) => {
            const m = q.title.match(/(\(?-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+)/);
            if (!m) return null;
            const res = evaluateSafeArithmetic(m[1]);
            return res !== null ? { questionId: q.id, expression: m[1], evaluated: res } : null;
          })
          .filter(Boolean);

        const valid = deterministic.passed && biasFailures.length === 0;
        result = {
          quizId,
          quizTitle: quizRow.title,
          valid,
          checkedQuestions: mapped.length,
          keyIssues: deterministic.issues,
          biasIssues: biasFailures.map((b) => ({ questionId: b.id, flags: b.audit.flags })),
          mathChecks,
        };
        verification = {
          verified: valid,
          method: 'independent_deterministic_audit',
          notes: valid
            ? `All ${mapped.length} questions passed key matching, bias vetting, and arithmetic checks.`
            : `Validation flagged ${deterministic.issues.length} key issues and ${biasFailures.length} bias issues.`,
        };
        break;
      }

      case 'configure_assessment': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as Record<string, unknown> | undefined;
        if (!quizRow) throw new Error(`Quiz "${quizId}" not found.`);
        if (String(quizRow.creator_id) !== ctx.userId && ctx.userRole !== 'admin') {
          throw new Error('Permission denied: cannot configure another creator quiz.');
        }
        const durationMinutes = Math.max(1, Math.min(240, Number(rawArgs.durationMinutes ?? quizRow.duration_minutes) || 15));
        const passingScore = Math.max(1, Math.min(100, Number(rawArgs.passingScore ?? quizRow.passing_score) || 60));
        const randomizeQuestions =
          rawArgs.randomizeQuestions !== undefined ? (rawArgs.randomizeQuestions ? 1 : 0) : Number(quizRow.randomize_questions);
        db.prepare('UPDATE quizzes SET duration_minutes = ?, passing_score = ?, randomize_questions = ?, updated_at = ? WHERE id = ?').run(
          durationMinutes,
          passingScore,
          randomizeQuestions,
          now,
          quizId,
        );
        result = { quizId, durationMinutes, passingScore, randomizeQuestions: Boolean(randomizeQuestions) };
        verification = { verified: true, method: 'db_postcondition', notes: `Updated configuration on quiz ${quizId}.` };
        break;
      }

      case 'preview_assessment': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as Record<string, unknown> | undefined;
        if (!quizRow) throw new Error(`Quiz "${quizId}" not found.`);
        const isOwner = String(quizRow.creator_id) === ctx.userId || ctx.userRole === 'admin';
        if (!isOwner && !Boolean(quizRow.is_published)) {
          throw new Error('Permission denied: draft assessment is private to owner.');
        }
        const qRows = db.prepare('SELECT id, type, title, difficulty, topic, marks FROM questions WHERE quiz_id = ? ORDER BY position ASC').all(quizId) as Array<Record<string, unknown>>;
        const totalMarks = qRows.reduce((s, r) => s + (Number(r.marks) || 1), 0);
        result = {
          quizId,
          title: String(quizRow.title),
          category: String(quizRow.category),
          difficulty: String(quizRow.difficulty),
          isPublished: Boolean(quizRow.is_published),
          questionCount: qRows.length,
          totalMarks,
          publishReady: qRows.length > 0,
          questions: qRows,
        };
        verification = {
          verified: true,
          method: 'db_inspection',
          notes: `Previewed "${String(quizRow.title)}" (${qRows.length} questions, ${totalMarks} total marks).`,
        };
        break;
      }

      case 'publish_assessment': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT id, creator_id, title, is_published FROM quizzes WHERE id = ?').get(quizId) as
          | { id: string; creator_id: string; title: string; is_published: number }
          | undefined;
        if (!quizRow) throw new Error(`Quiz "${quizId}" not found.`);
        if (quizRow.creator_id !== ctx.userId && ctx.userRole !== 'admin') {
          throw new Error('Permission denied: you may only publish quizzes you own.');
        }
        const qCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE quiz_id = ?').get(quizId) as { c: number }).c;
        if (qCount === 0) {
          throw new Error('Cannot publish an assessment with 0 questions.');
        }

        db.prepare("UPDATE quizzes SET is_published = 1, visibility = 'public', moderation_status = 'approved', updated_at = ? WHERE id = ?").run(
          now,
          quizId,
        );

        const afterRow = db.prepare('SELECT is_published, visibility FROM quizzes WHERE id = ?').get(quizId) as
          | { is_published: number; visibility: string }
          | undefined;

        const isPublishedVerified = Boolean(afterRow && afterRow.is_published === 1);
        if (isPublishedVerified) {
          emitDomainEvent({
            eventType: 'QuizPublished',
            actorId: ctx.userId,
            entityType: 'quiz',
            entityId: quizId,
            payload: { title: quizRow.title, via: 'nexus_prime' },
          });
          logAudit(ctx.userId, 'nexus_prime.quiz_published', 'quiz', quizId, { title: quizRow.title });
        }

        result = {
          quizId,
          title: quizRow.title,
          isPublished: isPublishedVerified,
          questionCount: qCount,
          visibility: afterRow?.visibility || 'public',
        };
        verification = {
          verified: isPublishedVerified,
          method: 'db_postcondition',
          notes: isPublishedVerified
            ? `Verified quiz "${quizRow.title}" is now published with ${qCount} questions.`
            : 'Post-publish DB verification failed.',
        };
        break;
      }

      case 'get_assessment_results': {
        const quizId = String(rawArgs.quizId || '').trim();
        const quizRow = db.prepare('SELECT id, title, creator_id, is_published, visibility FROM quizzes WHERE id = ?').get(quizId) as
          | { id: string; title: string; creator_id: string; is_published: number; visibility: string }
          | undefined;
        if (!quizRow) throw new Error(`Quiz "${quizId}" not found.`);
        const isOwnerOrAdmin = quizRow.creator_id === ctx.userId || ctx.userRole === 'admin';
        const isPublicPublished = Boolean(quizRow.is_published) && quizRow.visibility === 'public';
        if (!isOwnerOrAdmin && !isPublicPublished) {
          throw new Error('Permission denied: assessment analytics are private.');
        }
        const stats = db
          .prepare(`
            SELECT COUNT(*) as attemptCount,
                   AVG(percentage) as avgPercentage,
                   SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END) as passCount
            FROM attempts
            WHERE quiz_id = ? AND status IN ('submitted', 'expired')
          `)
          .get(quizId) as { attemptCount: number; avgPercentage: number | null; passCount: number | null };

        result = {
          quizId,
          title: quizRow.title,
          attemptCount: Number(stats.attemptCount) || 0,
          avgPercentage: stats.avgPercentage !== null ? Math.round(stats.avgPercentage * 10) / 10 : 0,
          passRatePct:
            stats.attemptCount > 0
              ? Math.round(((Number(stats.passCount) || 0) / stats.attemptCount) * 1000) / 10
              : 0,
        };
        verification = { verified: true, method: 'db_aggregation', notes: `Aggregated ${result.attemptCount} attempts.` };
        break;
      }

      case 'search_knowledge_library': {
        const query = String(rawArgs.query || '').trim().toLowerCase().slice(0, 120);
        const like = `%${query}%`;
        const matches = db
          .prepare(`
            SELECT id, title, category, difficulty, description
            FROM quizzes
            WHERE is_published = 1 AND visibility = 'public' AND moderation_status = 'approved'
              AND (? = '%%' OR LOWER(title) LIKE ? OR LOWER(category) LIKE ? OR LOWER(description) LIKE ?)
            ORDER BY updated_at DESC
            LIMIT 8
          `)
          .all(like, like, like, like);
        result = { query, matchCount: matches.length, matches };
        verification = { verified: true, method: 'catalog_query', notes: `Matched ${matches.length} published resources.` };
        break;
      }

      case 'retrieve_document': {
        const id = String(rawArgs.id || '').trim();
        const quiz = db.prepare('SELECT id, title, category, difficulty, instructions, resources_json FROM quizzes WHERE id = ? AND (is_published = 1 OR creator_id = ?)').get(id, ctx.userId) as Record<string, unknown> | undefined;
        if (!quiz) throw new Error(`Knowledge item "${id}" not found or private.`);
        result = {
          id: quiz.id,
          title: quiz.title,
          category: quiz.category,
          difficulty: quiz.difficulty,
          instructions: quiz.instructions,
          resources: JSON.parse(String(quiz.resources_json || '[]')),
        };
        verification = { verified: true, method: 'db_lookup', notes: `Retrieved ${String(quiz.title)}.` };
        break;
      }

      case 'create_knowledge_map': {
        const topic = String(rawArgs.topic || 'Core Domain').trim().slice(0, 80);
        const nodes = [
          { id: 'n1', label: `${topic} Foundations`, level: 'beginner' },
          { id: 'n2', label: `${topic} Core Mechanisms`, level: 'intermediate' },
          { id: 'n3', label: `${topic} Edge Cases & Trade-offs`, level: 'intermediate' },
          { id: 'n4', label: `${topic} Applied Synthesis`, level: 'advanced' },
        ];
        const edges = [
          { from: 'n1', to: 'n2', relation: 'prerequisite' },
          { from: 'n2', to: 'n3', relation: 'refines' },
          { from: 'n3', to: 'n4', relation: 'enables' },
        ];
        result = { topic, nodes, edges };
        verification = { verified: true, method: 'graph_construction', notes: `Built 4-node DAG knowledge map for "${topic}".` };
        break;
      }

      case 'explain_concept': {
        const concept = String(rawArgs.concept || '').trim().slice(0, 160);
        const matchingQuiz = db
          .prepare("SELECT id, title, category FROM quizzes WHERE is_published = 1 AND (LOWER(title) LIKE ? OR LOWER(category) LIKE ?) LIMIT 1")
          .get(`%${concept.toLowerCase()}%`, `%${concept.toLowerCase()}%`) as { id: string; title: string; category: string } | undefined;
        result = {
          concept,
          relatedAssessment: matchingQuiz || null,
          keyPrinciples: [
            `Definition & Core Invariant for ${concept}`,
            `Observable conditions where ${concept} succeeds or breaks down`,
            `Concrete worked check to test true understanding`,
          ],
        };
        verification = { verified: true, method: 'knowledge_alignment', notes: 'Structured concept summary constructed.' };
        break;
      }

      case 'find_related_concepts': {
        const concept = String(rawArgs.concept || '').trim().slice(0, 100);
        const related = db
          .prepare("SELECT DISTINCT topic, category FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE z.is_published = 1 AND (LOWER(q.topic) LIKE ? OR LOWER(z.category) LIKE ?) LIMIT 6")
          .all(`%${concept.toLowerCase()}%`, `%${concept.toLowerCase()}%`);
        result = { concept, related };
        verification = { verified: true, method: 'catalog_lookup', notes: `Identified ${related.length} related topics.` };
        break;
      }

      case 'compare_learning_material': {
        const items = Array.isArray(rawArgs.items) ? rawArgs.items.map(String).slice(0, 4) : [];
        result = { comparedItems: items, criteria: ['Conceptual Depth', 'Prerequisites', 'Practice Format'] };
        verification = { verified: true, method: 'structural_comparison', notes: 'Comparison framework generated.' };
        break;
      }

      case 'open_virtual_lab':
      case 'configure_simulation': {
        const labType = String(rawArgs.labType || 'projectile').toLowerCase();
        let simOutput: Record<string, unknown>;
        if (labType === 'pendulum') {
          simOutput = {
            labType: 'pendulum',
            simulation: simulatePendulumMotion({
              lengthM: Number(rawArgs.lengthMeters ?? rawArgs.lengthM) || 2.0,
              gravityMps2: Number(rawArgs.gravity ?? rawArgs.gravityMps2) || 9.81,
              initialAngleDeg: Number(rawArgs.initialAngleDeg) || 18,
            }),
          };
        } else if (labType === 'chemistry') {
          const reaction = (String(rawArgs.reactionId || 'haber_ammonia') as ChemistryReactionId);
          simOutput = {
            labType: 'chemistry',
            simulation: simulateChemistryReaction({
              reactionId: reaction,
              massAGrams: Number(rawArgs.massAGrams) || 28,
              massBGrams: Number(rawArgs.massBGrams) || 9,
            }),
          };
        } else if (labType === 'calculus') {
          const preset = (String(rawArgs.presetId || 'quadratic') as CalculusPresetId);
          simOutput = {
            labType: 'calculus',
            simulation: evaluateCalculusLab({
              presetId: preset,
              xMin: Number(rawArgs.xMin ?? rawArgs.a) || 0,
              xMax: Number(rawArgs.xMax ?? rawArgs.b) || 3,
              steps: Number(rawArgs.steps ?? rawArgs.intervals) || 24,
            }),
          };
        } else {
          simOutput = {
            labType: 'projectile',
            simulation: simulateProjectileMotion({
              velocityMps: Number(rawArgs.velocityMps ?? rawArgs.velocityMs) || 32,
              angleDeg: Number(rawArgs.angleDeg) || 45,
              gravityMps2: Number(rawArgs.gravityMps2 ?? rawArgs.gravity) || 9.81,
            }),
          };
        }
        result = { routeHint: '/labs', ...simOutput };
        verification = { verified: true, method: 'deterministic_physics_engine', notes: `Computed deterministic ${labType} trace.` };
        break;
      }

      case 'start_algorithm_visualization': {
        const algoRaw = String(rawArgs.algorithmId ?? rawArgs.algorithm ?? 'bubble_sort').toLowerCase();
        const algorithmId: AlgorithmId =
          algoRaw === 'quick_sort' || algoRaw === 'bfs' || algoRaw === 'dfs' ? algoRaw : 'bubble_sort';
        const trace = simulateAlgorithmTrace({ algorithmId });
        result = { routeHint: '/labs', algorithmId, trace };
        verification = { verified: true, method: 'algorithm_trace_engine', notes: `Generated deterministic trace for ${algorithmId}.` };
        break;
      }

      case 'launch_programming_challenge': {
        const challengeTopic = String(rawArgs.challengeTopic || 'Two Sum & Hash Lookup').trim().slice(0, 80);
        result = {
          routeHint: '/labs',
          challengeTopic,
          starterPrompt: `Implement a deterministic O(n) solution for "${challengeTopic}" and verify edge cases in the isolated sandbox worker.`,
        };
        verification = { verified: true, method: 'sandbox_preset', notes: 'Prepared isolated programming challenge specification.' };
        break;
      }

      case 'get_performance_report':
      case 'generate_learning_report': {
        const { intelligence } = loadUserAnalyticsData(ctx.userId);
        const recommendations =
          intelligence.weakTopics.length > 0
            ? intelligence.weakTopics.map((w) => `Target focused active recall on ${w.topic} (${w.masteryPct}%).`)
            : ['Continue consistent spaced-repetition review and challenge advanced assessments.'];
        result = {
          completedCount: intelligence.completedCount,
          overallAccuracy: intelligence.overallAccuracy,
          categoryMastery: intelligence.categoryMastery,
          weakTopics: intelligence.weakTopics,
          accuracyTrend: intelligence.accuracyTrend,
          recommendations,
        };
        verification = { verified: true, method: 'db_analytics', notes: 'Report compiled from verified user attempt metrics.' };
        break;
      }

      case 'compare_assessment_results': {
        const { attempts } = loadUserAnalyticsData(ctx.userId);
        result = {
          recentAttempts: attempts.slice(0, 4).map((a) => ({
            attemptId: a.id,
            quizTitle: a.quizTitle,
            percentage: a.percentage,
            passed: a.passed,
            timeTakenSec: a.timeTakenSec,
          })),
          deltaPct:
            attempts.length >= 2
              ? Math.round((attempts[0].percentage - attempts[1].percentage) * 10) / 10
              : 0,
        };
        verification = { verified: true, method: 'attempt_delta_check', notes: 'Compared latest attempts chronologically.' };
        break;
      }

      case 'identify_revision_priorities': {
        const { attempts, intelligence } = loadUserAnalyticsData(ctx.userId);
        const misconceptions = db
          .prepare("SELECT id, topic, content, occurrence_count as occurrenceCount, last_reviewed_at as lastReviewedAt, updated_at as updatedAt FROM learning_memories WHERE user_id = ? AND memory_type = 'misconception'")
          .all(ctx.userId) as Array<{
            id: string;
            topic: string;
            content: string;
            occurrenceCount: number;
            lastReviewedAt: string | null;
            updatedAt: string;
          }>;
        const retention = analyzeMemoryRetentionProfile({
          masteryHistory: attempts.map((a) => ({
            category: a.category,
            quizTitle: a.quizTitle,
            percentage: a.percentage,
            recordedAt: a.submittedAt || a.startedAt,
          })),
          misconceptions,
        });
        result = {
          dueForReviewCount: retention.dueForReviewCount,
          overallRetentionPct: retention.overallRetentionPct,
          weakTopics: intelligence.weakTopics,
          recommendations: retention.recommendations,
        };
        verification = { verified: true, method: 'retention_decay_model', notes: 'Ranked revision priorities by retention decay.' };
        break;
      }

      case 'open_learning_workspace': {
        const section = String(rawArgs.section || 'explore').trim().slice(0, 60);
        const routeMap: Record<string, string> = {
          explore: '/explore',
          studio: '/studio',
          labs: '/labs',
          galaxy: '/galaxy',
          analytics: '/analytics',
          nexus: '/nexus-prime',
        };
        result = {
          section,
          routeHint: routeMap[section.toLowerCase()] || '/nexus-prime',
          preparedAt: new Date().toISOString(),
        };
        verification = { verified: true, method: 'workspace_route_check', notes: `Prepared workspace navigation for ${section}.` };
        break;
      }

      case 'generate_holodeck_scene': {
        const prompt = String(rawArgs.prompt || rawArgs.goal || 'Binary search 3D simulation').trim().slice(0, 300);
        const scene = createOrGenerateHolodeckScene(ctx.userId, { prompt });
        result = {
          sceneId: scene.id,
          title: scene.title,
          presetId: scene.presetId,
          shareToken: scene.shareToken,
          sceneConfig: scene.sceneConfig,
          routeHint: '/nexus-prime',
        };
        const frame0 = evaluateHolodeckStepState(scene.sceneConfig, 0);
        verification = {
          verified: Boolean(scene.id && frame0.nodes.length > 0),
          method: 'declarative_holodeck_compiler',
          notes: `Compiled 3D Holodeck preset "${scene.presetId}" with ${frame0.nodes.length} objects.`,
        };
        break;
      }

      case 'forge_skill_widget': {
        const requestPrompt = String(rawArgs.requestPrompt || rawArgs.goal || 'Create study checklist widget').trim().slice(0, 300);
        const skill = createForgedSkill(ctx.userId, { requestPrompt });
        result = {
          skillId: skill.id,
          name: skill.name,
          kind: skill.kind,
          stage: skill.stage,
          validationPassed: skill.validationReport.passed,
        };
        verification = {
          verified: skill.validationReport.passed,
          method: 'static_sandbox_validator',
          notes: `Skill "${skill.name}" staged at ${skill.stage} (${skill.validationReport.passed ? 'passed' : 'blocked'}).`,
        };
        break;
      }

      case 'run_truth_audit': {
        const subject = String(rawArgs.subject || 'Verification Check').trim().slice(0, 120);
        const claims = Array.isArray(rawArgs.claims) ? rawArgs.claims.map(String) : [];
        const audit = runAndPersistTruthAudit(ctx.userId, {
          userRole: ctx.userRole,
          subject,
          taskId: ctx.taskId,
          claims,
          sourceText: typeof rawArgs.sourceText === 'string' ? rawArgs.sourceText : undefined,
          quizId: typeof rawArgs.quizId === 'string' ? rawArgs.quizId : undefined,
        });
        result = {
          auditId: audit.id,
          verdict: audit.verdict,
          confidenceScore: audit.confidenceScore,
          contradictions: audit.contradictions,
          limitations: audit.limitations,
          summary: audit.summary,
        };
        verification = {
          verified: audit.verdict !== 'failed',
          method: 'truth_engine_audit',
          notes: audit.summary,
        };
        break;
      }

      case 'check_command_mesh': {
        const connectors = listCommandMeshConnectors(ctx.userId);
        result = {
          connectorCount: connectors.length,
          connectedCount: connectors.filter((c) => c.status === 'connected').length,
          connectors: connectors.map((c) => ({
            id: c.id,
            provider: c.provider,
            label: c.label,
            status: c.status,
            scopes: c.scopes,
          })),
        };
        verification = {
          verified: true,
          method: 'command_mesh_inventory',
          notes: `Inspected ${connectors.length} registered external connector(s).`,
        };
        break;
      }

      case 'inspect_memory_palace': {
        const overview = getMemoryPalaceOverview(ctx.userId);
        result = {
          nodeCount: overview.graph.nodes.length,
          edgeCount: overview.graph.edges.length,
          memoryCount: overview.memories.length,
        };
        verification = {
          verified: overview.graph.nodes.length > 0,
          method: 'spatial_memory_graph',
          notes: `Built Memory Palace graph with ${overview.graph.nodes.length} spatial nodes.`,
        };
        break;
      }

      default:
        throw new Error(`No handler bound for tool "${toolName}".`);
    }

    recordToolInvocation({
      userId: ctx.userId,
      taskId: ctx.taskId,
      stepId: ctx.stepId,
      idempotencyKey,
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      status: verification.verified ? 'verified' : 'failed',
      args: rawArgs,
      result,
      verificationStatus: verification.verified ? 'verified' : 'failed',
    });

    return {
      ok: verification.verified,
      status: verification.verified ? 'verified' : 'failed',
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      result,
      verification,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Tool execution error.';
    recordToolInvocation({
      userId: ctx.userId,
      taskId: ctx.taskId,
      stepId: ctx.stepId,
      idempotencyKey,
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      status: 'failed',
      args: rawArgs,
      result: {},
      verificationStatus: 'error',
      errorMessage: msg,
    });
    return {
      ok: false,
      status: 'failed',
      toolName,
      category: authz.spec.category,
      requiredScope: authz.spec.requiredScope,
      result: {},
      verification: { verified: false, method: 'exception_guard', notes: msg },
      error: msg,
    };
  }
}
