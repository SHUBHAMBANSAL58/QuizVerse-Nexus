import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, requireAuth, type AuthedRequest } from '../auth';

const ALLOWED_MEMORY_TYPES = new Set(['goal', 'topic_note', 'misconception', 'preference', 'revision_plan']);

export function createPrivacyRouter(): Router {
  const router = Router();

  router.get('/privacy/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare(
        `SELECT memory_retention_days as memoryRetentionDays,
                share_anonymized_pulse as shareAnonymizedPulse,
                store_teach_back_memories as storeTeachBackMemories,
                updated_at as updatedAt
         FROM privacy_preferences
         WHERE user_id = ?`,
      )
      .get(req.user!.id) as
      | {
          memoryRetentionDays: number;
          shareAnonymizedPulse: number;
          storeTeachBackMemories: number;
          updatedAt: string;
        }
      | undefined;

    res.json({
      preferences: {
        memoryRetentionDays: row ? Number(row.memoryRetentionDays) : 180,
        shareAnonymizedPulse: row ? Boolean(row.shareAnonymizedPulse) : true,
        storeTeachBackMemories: row ? Boolean(row.storeTeachBackMemories) : true,
        updatedAt: row ? row.updatedAt : null,
      },
    });
  });

  router.put('/privacy/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const rawDays = Number(req.body?.memoryRetentionDays ?? 180);
    if (!Number.isFinite(rawDays) || rawDays < 7 || rawDays > 3650) {
      return res.status(400).json({ error: 'memoryRetentionDays must be between 7 and 3650 days.' });
    }
    const memoryRetentionDays = Math.round(rawDays);
    const shareAnonymizedPulse = req.body?.shareAnonymizedPulse !== false;
    const storeTeachBackMemories = req.body?.storeTeachBackMemories !== false;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO privacy_preferences (user_id, memory_retention_days, share_anonymized_pulse, store_teach_back_memories, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        memory_retention_days = excluded.memory_retention_days,
        share_anonymized_pulse = excluded.share_anonymized_pulse,
        store_teach_back_memories = excluded.store_teach_back_memories,
        updated_at = excluded.updated_at
    `).run(req.user!.id, memoryRetentionDays, shareAnonymizedPulse ? 1 : 0, storeTeachBackMemories ? 1 : 0, now);

    logAudit(req.user!.id, 'privacy.preferences_update', 'user', req.user!.id, {
      memoryRetentionDays,
      shareAnonymizedPulse,
      storeTeachBackMemories,
    });

    res.json({
      preferences: {
        memoryRetentionDays,
        shareAnonymizedPulse,
        storeTeachBackMemories,
        updatedAt: now,
      },
    });
  });

  router.get('/notifications/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare(
        `SELECT in_app_milestones as inAppMilestones,
                duel_invites as duelInvites,
                study_room_alerts as studyRoomAlerts,
                weekly_digest as weeklyDigest,
                updated_at as updatedAt
         FROM notification_preferences
         WHERE user_id = ?`,
      )
      .get(req.user!.id) as
      | {
          inAppMilestones: number;
          duelInvites: number;
          studyRoomAlerts: number;
          weeklyDigest: number;
          updatedAt: string;
        }
      | undefined;

    res.json({
      preferences: {
        inAppMilestones: row ? Boolean(row.inAppMilestones) : true,
        duelInvites: row ? Boolean(row.duelInvites) : true,
        studyRoomAlerts: row ? Boolean(row.studyRoomAlerts) : true,
        weeklyDigest: row ? Boolean(row.weeklyDigest) : false,
        updatedAt: row ? row.updatedAt : null,
      },
    });
  });

  router.put('/notifications/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const inAppMilestones = req.body?.inAppMilestones !== false;
    const duelInvites = req.body?.duelInvites !== false;
    const studyRoomAlerts = req.body?.studyRoomAlerts !== false;
    const weeklyDigest = Boolean(req.body?.weeklyDigest);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO notification_preferences (user_id, in_app_milestones, duel_invites, study_room_alerts, weekly_digest, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        in_app_milestones = excluded.in_app_milestones,
        duel_invites = excluded.duel_invites,
        study_room_alerts = excluded.study_room_alerts,
        weekly_digest = excluded.weekly_digest,
        updated_at = excluded.updated_at
    `).run(req.user!.id, inAppMilestones ? 1 : 0, duelInvites ? 1 : 0, studyRoomAlerts ? 1 : 0, weeklyDigest ? 1 : 0, now);

    res.json({
      preferences: {
        inAppMilestones,
        duelInvites,
        studyRoomAlerts,
        weeklyDigest,
        updatedAt: now,
      },
    });
  });

  router.get('/privacy/inventory', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.user!.id;
    const countOf = (sql: string) => Number((db.prepare(sql).get(uid) as { c: number } | undefined)?.c || 0);

    res.json({
      inventory: {
        attempts: countOf('SELECT COUNT(*) as c FROM attempts WHERE user_id = ?'),
        learningMemories: countOf('SELECT COUNT(*) as c FROM learning_memories WHERE user_id = ?'),
        quizzesAuthored: countOf('SELECT COUNT(*) as c FROM quizzes WHERE creator_id = ?'),
        certificates: countOf('SELECT COUNT(*) as c FROM certificates WHERE user_id = ?'),
        achievements: countOf('SELECT COUNT(*) as c FROM achievements WHERE user_id = ?'),
        developerApiKeys: countOf('SELECT COUNT(*) as c FROM developer_api_keys WHERE user_id = ? AND revoked_at IS NULL'),
        developerWebhooks: countOf('SELECT COUNT(*) as c FROM developer_webhooks WHERE user_id = ?'),
      },
    });
  });

  router.post('/privacy/purge-memories', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.user!.id;
    const rawType = typeof req.body?.memoryType === 'string' ? req.body.memoryType.trim() : '';
    const olderThanDays =
      req.body?.olderThanDays !== undefined && req.body?.olderThanDays !== null
        ? Number(req.body.olderThanDays)
        : null;

    if (rawType && !ALLOWED_MEMORY_TYPES.has(rawType)) {
      return res.status(400).json({ error: 'Invalid memoryType filter.' });
    }
    if (olderThanDays !== null && (!Number.isFinite(olderThanDays) || olderThanDays < 0 || olderThanDays > 3650)) {
      return res.status(400).json({ error: 'olderThanDays must be between 0 and 3650.' });
    }

    let info: { changes: number };
    const cutoffIso =
      olderThanDays !== null
        ? new Date(Date.now() - olderThanDays * 86_400_000).toISOString()
        : null;

    if (rawType && cutoffIso) {
      info = db
        .prepare('DELETE FROM learning_memories WHERE user_id = ? AND memory_type = ? AND updated_at < ?')
        .run(uid, rawType, cutoffIso);
    } else if (rawType) {
      info = db
        .prepare('DELETE FROM learning_memories WHERE user_id = ? AND memory_type = ?')
        .run(uid, rawType);
    } else if (cutoffIso) {
      info = db
        .prepare('DELETE FROM learning_memories WHERE user_id = ? AND updated_at < ?')
        .run(uid, cutoffIso);
    } else {
      info = db.prepare('DELETE FROM learning_memories WHERE user_id = ?').run(uid);
    }

    logAudit(uid, 'privacy.purge_memories', 'learning_memories', uid, {
      deletedCount: info.changes,
      memoryType: rawType || 'all',
      olderThanDays,
    });

    res.json({ deletedCount: info.changes });
  });

  return router;
}
