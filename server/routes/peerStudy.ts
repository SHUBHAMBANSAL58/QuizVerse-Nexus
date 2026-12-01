import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, rateLimit, requireAuth, type AuthedRequest } from '../auth';
import { emitDomainEvent } from '../observability';
import {
  closePeerStudyRoom,
  createPeerStudyRoom,
  expireStalePeerStudyRooms,
  extendPeerStudyRoomTtl,
  mapRowToRoomSummary,
  verifyRoomAccessForUser,
} from '../peerStudyWs';

export function createPeerStudyRouter() {
  const router = Router();

  // Only list active or recently hosted private rooms owned by the authenticated user
  router.get('/peer-study/rooms', requireAuth, (req: AuthedRequest, res: Response) => {
    expireStalePeerStudyRooms();
    const rows = db
      .prepare(`
        SELECT * FROM peer_study_rooms
        WHERE host_user_id = ?
        ORDER BY created_at DESC
        LIMIT 25
      `)
      .all(req.user!.id) as Array<Parameters<typeof mapRowToRoomSummary>[0]>;

    res.json({
      rooms: rows.map(mapRowToRoomSummary),
    });
  });

  // Create a temporary private peer study room
  router.post(
    '/peer-study/rooms',
    requireAuth,
    rateLimit('peer_study_create', 20, 60_000),
    (req: AuthedRequest, res: Response) => {
      const title = String(req.body?.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      const topic = String(req.body?.topic || 'Collaborative Study').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Collaborative Study';
      const ttlMinutes = Number(req.body?.ttlMinutes ?? 60);
      const passcode = String(req.body?.passcode || '').trim().slice(0, 64);
      const initialMaterial = req.body?.initialMaterial && typeof req.body.initialMaterial === 'object'
        ? (req.body.initialMaterial as { title: string; type?: string; content?: string; url?: string })
        : null;

      if (title.length < 3) {
        return res.status(400).json({ error: 'Room title must be at least 3 characters.' });
      }
      if (!Number.isFinite(ttlMinutes) || ttlMinutes < 15 || ttlMinutes > 240) {
        return res.status(400).json({ error: 'Temporary room duration must be between 15 and 240 minutes.' });
      }
      if (passcode && passcode.length < 4) {
        return res.status(400).json({ error: 'Optional room passcode must be at least 4 characters.' });
      }

      const room = createPeerStudyRoom({
        host: req.user!,
        title,
        topic,
        ttlMinutes,
        passcode,
        initialMaterial,
      });

      logAudit(req.user!.id, 'peer_study.create', 'peer_study_room', room.id, {
        roomCode: room.roomCode,
        ttlMinutes,
        hasPasscode: room.hasPasscode,
      });
      emitDomainEvent({
        eventType: 'PeerStudyRoomCreated',
        actorId: req.user!.id,
        entityType: 'peer_study_room',
        entityId: room.id,
        payload: { roomCode: room.roomCode, topic: room.topic },
      });

      res.status(201).json({ room });
    },
  );

  // Verify access and retrieve state for a private room by invite code
  router.post(
    '/peer-study/rooms/:code/join',
    requireAuth,
    rateLimit('peer_study_join', 40, 60_000),
    (req: AuthedRequest, res: Response) => {
      const passcode = String(req.body?.passcode || '');
      const result = verifyRoomAccessForUser(req.params.code, req.user!, passcode);
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      res.json({ room: result.room });
    },
  );

  // Extend temporary room TTL (host only)
  router.post('/peer-study/rooms/:code/extend', requireAuth, (req: AuthedRequest, res: Response) => {
    const minutes = Number(req.body?.minutes ?? 30);
    const result = extendPeerStudyRoomTtl(req.params.code, req.user!, minutes);
    if (!result.ok) {
      return res.status(result.statusCode).json({ error: result.error });
    }
    res.json({ expiresAt: result.expiresAt });
  });

  // Host terminates temporary room immediately
  router.post('/peer-study/rooms/:code/close', requireAuth, (req: AuthedRequest, res: Response) => {
    const result = closePeerStudyRoom(req.params.code, req.user!);
    if (!result.ok) {
      return res.status(result.statusCode).json({ error: result.error });
    }
    logAudit(req.user!.id, 'peer_study.close', 'peer_study_room', req.params.code.toUpperCase(), {});
    res.json({ ok: true });
  });

  return router;
}
