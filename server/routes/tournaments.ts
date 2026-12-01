import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, requireAuth, type AuthedRequest } from '../auth';
import { createArenaRoom } from '../arenaWs';

export function createTournamentsRouter(): Router {
  const router = Router();

  router.get('/tournaments', (req: AuthedRequest, res: Response) => {
    const userId = req.user?.id || '';
    const rows = db
      .prepare(`
        SELECT t.id, t.creator_id as creatorId, u.name as creatorName,
               t.quiz_id as quizId, q.title as quizTitle, t.title, t.description,
               t.starts_at as startsAt, t.status, t.max_participants as maxParticipants,
               t.room_code as roomCode, t.created_at as createdAt,
               (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participantCount,
               EXISTS(SELECT 1 FROM tournament_participants tp WHERE tp.tournament_id = t.id AND tp.user_id = ?) as joined
        FROM tournaments t
        JOIN users u ON u.id = t.creator_id
        JOIN quizzes q ON q.id = t.quiz_id
        ORDER BY CASE t.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END, t.starts_at ASC
        LIMIT 30
      `)
      .all(userId) as Array<Record<string, unknown>>;

    res.json({
      tournaments: rows.map((r) => ({
        ...r,
        joined: Boolean(r.joined),
        participantCount: Number(r.participantCount) || 0,
        maxParticipants: Number(r.maxParticipants) || 32,
      })),
    });
  });

  router.post('/tournaments', requireAuth, (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const quizId = String(req.body?.quizId || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 500);
    const maxParticipants = Math.max(4, Math.min(256, Number(req.body?.maxParticipants) || 32));

    if (title.length < 4) {
      return res.status(400).json({ error: 'Tournament title must be at least 4 characters.' });
    }
    if (!quizId) {
      return res.status(400).json({ error: 'Select a published quiz for this tournament.' });
    }

    const quiz = db
      .prepare('SELECT id, title, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
      .get(quizId) as
      | { id: string; title: string; creator_id: string; is_published: number; visibility: string }
      | undefined;
    if (!quiz) {
      return res.status(404).json({ error: 'Selected quiz not found.' });
    }
    const canHost =
      quiz.creator_id === req.user!.id ||
      req.user!.role === 'admin' ||
      (Boolean(quiz.is_published) && quiz.visibility === 'public');
    if (!canHost) {
      return res.status(403).json({ error: 'Cannot create a tournament from an unpublished or private quiz.' });
    }

    let startsAt = new Date(Date.now() + 30 * 60_000).toISOString();
    if (req.body?.startsAt) {
      const d = new Date(String(req.body.startsAt));
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Invalid tournament start time.' });
      }
      startsAt = d.toISOString();
    }

    const id = `trn-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const status = req.body?.startLiveNow ? 'live' : 'upcoming';
    let roomCode: string | null = null;
    if (status === 'live') {
      const room = createArenaRoom(quiz.id, req.user!.id, req.user!.name, req.user!.role === 'admin', true, 'arena', null);
      roomCode = room?.code || null;
    }

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO tournaments (id, creator_id, quiz_id, title, description, starts_at, status, max_participants, room_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, req.user!.id, quiz.id, title, description, startsAt, status, maxParticipants, roomCode, now);

      db.prepare(`
        INSERT INTO tournament_participants (tournament_id, user_id, display_name, score, best_percentage, rank, joined_at)
        VALUES (?, ?, ?, 0, 0, NULL, ?)
      `).run(id, req.user!.id, req.user!.name, now);
    });
    tx();

    logAudit(req.user!.id, 'tournament.create', 'tournament', id, { title, quizId, status });
    res.status(201).json({
      tournament: {
        id,
        creatorId: req.user!.id,
        creatorName: req.user!.name,
        quizId: quiz.id,
        quizTitle: quiz.title,
        title,
        description,
        startsAt,
        status,
        maxParticipants,
        participantCount: 1,
        joined: true,
        roomCode,
        createdAt: now,
      },
    });
  });

  router.get('/tournaments/:id', (req: AuthedRequest, res: Response) => {
    const tournament = db
      .prepare(`
        SELECT t.id, t.creator_id as creatorId, u.name as creatorName,
               t.quiz_id as quizId, q.title as quizTitle, t.title, t.description,
               t.starts_at as startsAt, t.status, t.max_participants as maxParticipants,
               t.room_code as roomCode, t.created_at as createdAt,
               (SELECT COUNT(*) FROM tournament_participants tp WHERE tp.tournament_id = t.id) as participantCount
        FROM tournaments t
        JOIN users u ON u.id = t.creator_id
        JOIN quizzes q ON q.id = t.quiz_id
        WHERE t.id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!tournament) return res.status(404).json({ error: 'Tournament not found.' });

    const participants = db
      .prepare(`
        SELECT user_id as userId, display_name as displayName, score, best_percentage as bestPercentage,
               rank, joined_at as joinedAt
        FROM tournament_participants
        WHERE tournament_id = ?
        ORDER BY score DESC, best_percentage DESC, joined_at ASC
      `)
      .all(req.params.id);

    res.json({ tournament, participants });
  });

  router.post('/tournaments/:id/join', requireAuth, (req: AuthedRequest, res: Response) => {
    const tournament = db
      .prepare('SELECT id, max_participants as maxParticipants, status FROM tournaments WHERE id = ?')
      .get(req.params.id) as { id: string; maxParticipants: number; status: string } | undefined;
    if (!tournament) return res.status(404).json({ error: 'Tournament not found.' });
    if (tournament.status === 'completed') {
      return res.status(409).json({ error: 'This tournament has already concluded.' });
    }

    const existing = db
      .prepare('SELECT user_id FROM tournament_participants WHERE tournament_id = ? AND user_id = ?')
      .get(tournament.id, req.user!.id);
    if (!existing) {
      const cnt = (
        db.prepare('SELECT COUNT(*) as c FROM tournament_participants WHERE tournament_id = ?').get(tournament.id) as { c: number }
      ).c;
      if (cnt >= tournament.maxParticipants) {
        return res.status(409).json({ error: 'Tournament bracket capacity is full.' });
      }
      db.prepare(`
        INSERT INTO tournament_participants (tournament_id, user_id, display_name, score, best_percentage, rank, joined_at)
        VALUES (?, ?, ?, 0, 0, NULL, ?)
      `).run(tournament.id, req.user!.id, req.user!.name, new Date().toISOString());
    }

    res.json({ ok: true });
  });

  router.post('/tournaments/:id/launch', requireAuth, (req: AuthedRequest, res: Response) => {
    const tournament = db
      .prepare('SELECT id, creator_id as creatorId, quiz_id as quizId, room_code as roomCode, status FROM tournaments WHERE id = ?')
      .get(req.params.id) as
      | { id: string; creatorId: string; quizId: string; roomCode: string | null; status: string }
      | undefined;
    if (!tournament) return res.status(404).json({ error: 'Tournament not found.' });
    if (tournament.creatorId !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the tournament organizer or admin can launch the live room.' });
    }
    if (tournament.status === 'completed') {
      return res.status(409).json({ error: 'Tournament is already completed.' });
    }

    let roomCode = tournament.roomCode;
    if (!roomCode) {
      const created = createArenaRoom(
        tournament.quizId,
        req.user!.id,
        req.user!.name,
        req.user!.role === 'admin',
        true,
        'arena',
        null,
      );
      if (!created) {
        return res.status(400).json({ error: 'Unable to open Arena room for this quiz.' });
      }
      roomCode = created.code;
    }

    db.prepare("UPDATE tournaments SET status = 'live', room_code = ? WHERE id = ?").run(roomCode, tournament.id);
    logAudit(req.user!.id, 'tournament.launch', 'tournament', tournament.id, { roomCode });
    res.json({ ok: true, roomCode });
  });

  router.post('/tournaments/:id/finish', requireAuth, (req: AuthedRequest, res: Response) => {
    const tournament = db
      .prepare('SELECT id, creator_id as creatorId, status FROM tournaments WHERE id = ?')
      .get(req.params.id) as { id: string; creatorId: string; status: string } | undefined;
    if (!tournament) return res.status(404).json({ error: 'Tournament not found.' });
    if (tournament.creatorId !== req.user!.id && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the tournament organizer or admin can finalize standings.' });
    }
    if (tournament.status === 'completed') {
      return res.json({ ok: true, alreadyCompleted: true });
    }

    const participants = db
      .prepare(`
        SELECT user_id as userId, score
        FROM tournament_participants
        WHERE tournament_id = ?
        ORDER BY score DESC, best_percentage DESC, joined_at ASC
      `)
      .all(tournament.id) as Array<{ userId: string; score: number }>;

    const tx = db.transaction(() => {
      db.prepare("UPDATE tournaments SET status = 'completed' WHERE id = ?").run(tournament.id);
      participants.forEach((p, idx) => {
        db.prepare('UPDATE tournament_participants SET rank = ? WHERE tournament_id = ? AND user_id = ?').run(
          idx + 1,
          tournament.id,
          p.userId,
        );
        const xpAward = idx === 0 ? 150 : idx === 1 ? 80 : idx === 2 ? 40 : 15;
        db.prepare('UPDATE users SET xp = xp + ? WHERE id = ?').run(xpAward, p.userId);
      });
    });
    tx();

    logAudit(req.user!.id, 'tournament.finish', 'tournament', tournament.id, {
      participantCount: participants.length,
    });
    res.json({ ok: true });
  });

  return router;
}
