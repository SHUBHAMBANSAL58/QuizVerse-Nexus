import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from './db';
import { resolveSessionUser, type AuthUser } from './auth';
import {
  appendStudyAnnotation,
  normalizeStudyMaterialInput,
  upsertStudyMaterial,
  type PeerStudyAnnotation,
  type PeerStudyMaterial,
  type PeerStudyParticipant,
  type PeerStudyRoomState,
  type PeerStudyRoomSummary,
} from '../src/lib/peerStudy';

interface LivePeerEntry {
  participant: PeerStudyParticipant;
  sockets: Set<WebSocket>;
}

interface PeerStudyRoomRow {
  id: string;
  room_code: string;
  host_user_id: string;
  host_name: string;
  title: string;
  topic: string;
  passcode_hash: string;
  status: 'active' | 'expired' | 'closed';
  active_material_id: string | null;
  materials_json: string;
  annotations_json: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

const roomPresence = new Map<string, Map<string, LivePeerEntry>>();

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function hashRoomPasscode(passcode: string): string {
  const clean = passcode.trim();
  if (!clean) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyRoomPasscode(passcode: string, storedHash: string): boolean {
  if (!storedHash) return true;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(passcode.trim(), salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getPresenceList(roomCode: string): PeerStudyParticipant[] {
  const members = roomPresence.get(roomCode);
  if (!members) return [];
  return Array.from(members.values()).map((entry) => ({
    ...entry.participant,
    connected: entry.sockets.size > 0,
  }));
}

export function broadcastPeerStudyEvent(roomCode: string, payload: Record<string, unknown>) {
  const members = roomPresence.get(roomCode);
  if (!members) return;
  const serialized = JSON.stringify(payload);
  for (const entry of members.values()) {
    for (const sock of entry.sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
}

function mapRowToRoomState(row: PeerStudyRoomRow): PeerStudyRoomState {
  const materials = safeJsonParse<PeerStudyMaterial[]>(row.materials_json, []);
  const annotations = safeJsonParse<PeerStudyAnnotation[]>(row.annotations_json, []);
  const expired = new Date(row.expires_at).getTime() <= Date.now();
  const status: 'active' | 'expired' | 'closed' =
    row.status === 'closed' ? 'closed' : expired || row.status === 'expired' ? 'expired' : 'active';

  return {
    id: row.id,
    roomCode: row.room_code,
    title: row.title,
    topic: row.topic,
    hostUserId: row.host_user_id,
    hostName: row.host_name,
    hasPasscode: Boolean(row.passcode_hash),
    expiresAt: row.expires_at,
    status,
    activeMaterialId: row.active_material_id,
    materials,
    annotations,
    participants: getPresenceList(row.room_code),
    createdAt: row.created_at,
  };
}

export function mapRowToRoomSummary(row: PeerStudyRoomRow): PeerStudyRoomSummary {
  const materials = safeJsonParse<PeerStudyMaterial[]>(row.materials_json, []);
  const expired = new Date(row.expires_at).getTime() <= Date.now();
  const status: 'active' | 'expired' | 'closed' =
    row.status === 'closed' ? 'closed' : expired || row.status === 'expired' ? 'expired' : 'active';

  return {
    id: row.id,
    roomCode: row.room_code,
    title: row.title,
    topic: row.topic,
    hostUserId: row.host_user_id,
    hostName: row.host_name,
    hasPasscode: Boolean(row.passcode_hash),
    expiresAt: row.expires_at,
    status,
    materialCount: materials.length,
    participantCount: getPresenceList(row.room_code).filter((p) => p.connected).length,
    createdAt: row.created_at,
  };
}

export function expireStalePeerStudyRooms(): number {
  const nowIso = new Date().toISOString();
  const stale = db
    .prepare(
      "SELECT room_code FROM peer_study_rooms WHERE status = 'active' AND expires_at <= ?",
    )
    .all(nowIso) as Array<{ room_code: string }>;

  if (stale.length === 0) return 0;

  db.prepare(
    "UPDATE peer_study_rooms SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at <= ?",
  ).run(nowIso, nowIso);

  for (const row of stale) {
    broadcastPeerStudyEvent(row.room_code, {
      type: 'room:expired',
      roomCode: row.room_code,
      expiresAt: nowIso,
    });
    roomPresence.delete(row.room_code);
  }
  return stale.length;
}

export function getRoomRowByCode(rawCode: string): PeerStudyRoomRow | null {
  expireStalePeerStudyRooms();
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;
  const row = db
    .prepare('SELECT * FROM peer_study_rooms WHERE room_code = ?')
    .get(code) as PeerStudyRoomRow | undefined;
  return row || null;
}

export function createPeerStudyRoom(params: {
  host: AuthUser;
  title: string;
  topic: string;
  ttlMinutes: number;
  passcode?: string;
  initialMaterial?: { title: string; type?: string; content?: string; url?: string } | null;
}): PeerStudyRoomState {
  expireStalePeerStudyRooms();
  const id = `ps-${crypto.randomUUID().slice(0, 12)}`;
  const roomCode = `PS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date();
  const clampedTtl = Math.max(15, Math.min(240, Math.round(params.ttlMinutes || 60)));
  const expiresAt = new Date(now.getTime() + clampedTtl * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  const materials: PeerStudyMaterial[] = [];
  let activeMaterialId: string | null = null;
  if (params.initialMaterial) {
    const normalized = normalizeStudyMaterialInput(params.initialMaterial);
    if (normalized.ok) {
      const matId = `mat-${crypto.randomUUID().slice(0, 10)}`;
      materials.push({
        id: matId,
        title: normalized.value.title,
        type: normalized.value.type,
        content: normalized.value.content,
        url: normalized.value.url,
        authorId: params.host.id,
        authorName: params.host.name,
        updatedAt: nowIso,
      });
      activeMaterialId = matId;
    }
  }

  const passcodeHash = params.passcode ? hashRoomPasscode(params.passcode) : '';

  db.prepare(`
    INSERT INTO peer_study_rooms (
      id, room_code, host_user_id, host_name, title, topic, passcode_hash,
      status, active_material_id, materials_json, annotations_json, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, '[]', ?, ?, ?)
  `).run(
    id,
    roomCode,
    params.host.id,
    params.host.name,
    params.title,
    params.topic,
    passcodeHash,
    activeMaterialId,
    JSON.stringify(materials),
    expiresAt,
    nowIso,
    nowIso,
  );

  const created = getRoomRowByCode(roomCode)!;
  return mapRowToRoomState(created);
}

export function verifyRoomAccessForUser(
  rawCode: string,
  user: AuthUser,
  passcode = '',
): { ok: true; room: PeerStudyRoomState; row: PeerStudyRoomRow } | { ok: false; statusCode: number; error: string } {
  const row = getRoomRowByCode(rawCode);
  if (!row) {
    return { ok: false, statusCode: 404, error: 'Private study room not found.' };
  }
  if (row.status === 'closed') {
    return { ok: false, statusCode: 410, error: 'This private study room was closed by the host.' };
  }
  if (row.status === 'expired' || new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, statusCode: 410, error: 'This temporary study room has expired.' };
  }
  const isHost = row.host_user_id === user.id;
  if (!isHost && row.passcode_hash && !verifyRoomPasscode(passcode, row.passcode_hash)) {
    return { ok: false, statusCode: 403, error: 'Invalid room passcode for this private study room.' };
  }
  return { ok: true, room: mapRowToRoomState(row), row };
}

export function closePeerStudyRoom(
  rawCode: string,
  user: AuthUser,
): { ok: true } | { ok: false; statusCode: number; error: string } {
  const row = getRoomRowByCode(rawCode);
  if (!row) {
    return { ok: false, statusCode: 404, error: 'Private study room not found.' };
  }
  if (row.host_user_id !== user.id && user.role !== 'admin') {
    return { ok: false, statusCode: 403, error: 'Only the room host can close this temporary study room.' };
  }
  const nowIso = new Date().toISOString();
  db.prepare("UPDATE peer_study_rooms SET status = 'closed', updated_at = ? WHERE id = ?").run(nowIso, row.id);
  broadcastPeerStudyEvent(row.room_code, {
    type: 'room:closed',
    roomCode: row.room_code,
    closedBy: user.name,
  });
  roomPresence.delete(row.room_code);
  return { ok: true };
}

export function extendPeerStudyRoomTtl(
  rawCode: string,
  user: AuthUser,
  addMinutes = 30,
): { ok: true; expiresAt: string } | { ok: false; statusCode: number; error: string } {
  const row = getRoomRowByCode(rawCode);
  if (!row) {
    return { ok: false, statusCode: 404, error: 'Private study room not found.' };
  }
  if (row.host_user_id !== user.id && user.role !== 'admin') {
    return { ok: false, statusCode: 403, error: 'Only the room host can extend room expiration.' };
  }
  if (row.status !== 'active') {
    return { ok: false, statusCode: 409, error: 'Cannot extend an expired or closed study room.' };
  }
  const nowMs = Date.now();
  const baseMs = Math.max(nowMs, new Date(row.expires_at).getTime());
  const maxAllowedMs = nowMs + 240 * 60 * 1000;
  const nextExpiresMs = Math.min(maxAllowedMs, baseMs + Math.max(5, Math.min(120, addMinutes)) * 60 * 1000);
  const nextExpiresIso = new Date(nextExpiresMs).toISOString();
  db.prepare('UPDATE peer_study_rooms SET expires_at = ?, updated_at = ? WHERE id = ?').run(
    nextExpiresIso,
    new Date().toISOString(),
    row.id,
  );
  broadcastPeerStudyEvent(row.room_code, {
    type: 'room:extended',
    roomCode: row.room_code,
    expiresAt: nextExpiresIso,
  });
  return { ok: true, expiresAt: nextExpiresIso };
}

export function attachPeerStudyWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/peer-study') {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  // Periodic expiration sweep every 30 seconds
  setInterval(() => {
    expireStalePeerStudyRooms();
  }, 30 * 1000).unref();

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const queryToken = url.searchParams.get('token') || '';
    const cookieHeader = req.headers.cookie || '';
    let cookieToken = '';
    for (const pair of cookieHeader.split(';')) {
      const idx = pair.indexOf('=');
      if (idx !== -1 && pair.slice(0, idx).trim() === 'qvn_session') {
        cookieToken = decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }

    const authUser = resolveSessionUser(queryToken || cookieToken);
    if (!authUser) {
      ws.send(JSON.stringify({ type: 'error', message: 'Authentication required for private peer study rooms.' }));
      ws.close(4001, 'Authentication required');
      return;
    }

    let joinedRoomCode: string | null = null;
    let msgWindowStart = Date.now();
    let msgWindowCount = 0;

    const leaveCurrentRoom = () => {
      if (!joinedRoomCode) return;
      const roomCode = joinedRoomCode;
      joinedRoomCode = null;
      const members = roomPresence.get(roomCode);
      if (!members) return;
      const entry = members.get(authUser.id);
      if (entry) {
        entry.sockets.delete(ws);
        if (entry.sockets.size === 0) {
          members.delete(authUser.id);
        }
      }
      if (members.size === 0) {
        roomPresence.delete(roomCode);
      } else {
        broadcastPeerStudyEvent(roomCode, {
          type: 'presence:update',
          participants: getPresenceList(roomCode),
        });
      }
    };

    ws.on('message', (raw) => {
      const nowMs = Date.now();
      if (nowMs - msgWindowStart > 5000) {
        msgWindowStart = nowMs;
        msgWindowCount = 0;
      }
      msgWindowCount += 1;
      if (msgWindowCount > 60) {
        ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded. Slow down live study room messages.' }));
        return;
      }

      const text = raw.toString();
      if (text.length > 32768) {
        ws.send(JSON.stringify({ type: 'error', message: 'WebSocket payload too large.' }));
        return;
      }

      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid WebSocket payload.' }));
          return;
        }
        msg = parsed as Record<string, unknown>;
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid WebSocket payload.' }));
        return;
      }

      const type = String(msg.type || '');

      if (type === 'room:join') {
        const code = String(msg.roomCode || '').trim().toUpperCase();
        const passcode = String(msg.passcode || '');
        const access = verifyRoomAccessForUser(code, authUser, passcode);
        if (!access.ok) {
          ws.send(JSON.stringify({ type: 'error', message: access.error, statusCode: access.statusCode }));
          return;
        }

        if (joinedRoomCode && joinedRoomCode !== access.room.roomCode) {
          leaveCurrentRoom();
        }
        joinedRoomCode = access.room.roomCode;

        let members = roomPresence.get(joinedRoomCode);
        if (!members) {
          members = new Map();
          roomPresence.set(joinedRoomCode, members);
        }
        let entry = members.get(authUser.id);
        if (!entry) {
          entry = {
            participant: {
              userId: authUser.id,
              userName: authUser.name,
              role: authUser.role,
              connected: true,
              joinedAt: new Date().toISOString(),
            },
            sockets: new Set(),
          };
          members.set(authUser.id, entry);
        }
        entry.sockets.add(ws);
        entry.participant.connected = true;

        ws.send(
          JSON.stringify({
            type: 'study:state',
            room: {
              ...access.room,
              participants: getPresenceList(joinedRoomCode),
            },
          }),
        );
        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'presence:update',
          participants: getPresenceList(joinedRoomCode),
        });
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom();
        return;
      }

      if (!joinedRoomCode) {
        ws.send(JSON.stringify({ type: 'error', message: 'Join a private study room before sending updates.' }));
        return;
      }

      const row = getRoomRowByCode(joinedRoomCode);
      if (!row || row.status !== 'active') {
        ws.send(
          JSON.stringify({
            type: row?.status === 'closed' ? 'room:closed' : 'room:expired',
            roomCode: joinedRoomCode,
          }),
        );
        leaveCurrentRoom();
        return;
      }

      const nowIso = new Date().toISOString();
      const materials = safeJsonParse<PeerStudyMaterial[]>(row.materials_json, []);
      const annotations = safeJsonParse<PeerStudyAnnotation[]>(row.annotations_json, []);

      if (type === 'material:add') {
        const normalized = normalizeStudyMaterialInput({
          title: msg.title,
          type: msg.materialType || msg.kind,
          content: msg.content,
          url: msg.url,
        });
        if (!normalized.ok) {
          ws.send(JSON.stringify({ type: 'error', message: normalized.error }));
          return;
        }
        if (materials.length >= 40) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room material limit (40 items) reached.' }));
          return;
        }

        const item: PeerStudyMaterial = {
          id: `mat-${crypto.randomUUID().slice(0, 10)}`,
          title: normalized.value.title,
          type: normalized.value.type,
          content: normalized.value.content,
          url: normalized.value.url,
          authorId: authUser.id,
          authorName: authUser.name,
          updatedAt: nowIso,
        };
        const nextMaterials = upsertStudyMaterial(materials, item);
        const nextActiveId = row.active_material_id || item.id;

        db.prepare(
          'UPDATE peer_study_rooms SET materials_json = ?, active_material_id = ?, updated_at = ? WHERE id = ?',
        ).run(JSON.stringify(nextMaterials), nextActiveId, nowIso, row.id);

        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'material:added',
          material: item,
          activeMaterialId: nextActiveId,
        });
        return;
      }

      if (type === 'material:update') {
        const targetId = String(msg.id || '').trim();
        const existing = materials.find((m) => m.id === targetId);
        if (!existing) {
          ws.send(JSON.stringify({ type: 'error', message: 'Study material not found.' }));
          return;
        }
        if (existing.authorId !== authUser.id && row.host_user_id !== authUser.id) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the author or host can edit this material.' }));
          return;
        }
        const normalized = normalizeStudyMaterialInput({
          title: msg.title ?? existing.title,
          type: msg.materialType ?? existing.type,
          content: msg.content ?? existing.content,
          url: msg.url ?? existing.url,
        });
        if (!normalized.ok) {
          ws.send(JSON.stringify({ type: 'error', message: normalized.error }));
          return;
        }
        const updatedItem: PeerStudyMaterial = {
          ...existing,
          title: normalized.value.title,
          type: normalized.value.type,
          content: normalized.value.content,
          url: normalized.value.url,
          updatedAt: nowIso,
        };
        const nextMaterials = upsertStudyMaterial(materials, updatedItem);
        db.prepare('UPDATE peer_study_rooms SET materials_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(nextMaterials),
          nowIso,
          row.id,
        );
        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'material:updated',
          material: updatedItem,
        });
        return;
      }

      if (type === 'material:remove') {
        const targetId = String(msg.id || '').trim();
        const existing = materials.find((m) => m.id === targetId);
        if (!existing) {
          ws.send(JSON.stringify({ type: 'error', message: 'Study material not found.' }));
          return;
        }
        if (existing.authorId !== authUser.id && row.host_user_id !== authUser.id) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the author or host can remove this material.' }));
          return;
        }
        const nextMaterials = materials.filter((m) => m.id !== targetId);
        const nextActiveId =
          row.active_material_id === targetId ? nextMaterials[0]?.id ?? null : row.active_material_id;
        db.prepare(
          'UPDATE peer_study_rooms SET materials_json = ?, active_material_id = ?, updated_at = ? WHERE id = ?',
        ).run(JSON.stringify(nextMaterials), nextActiveId, nowIso, row.id);
        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'material:removed',
          materialId: targetId,
          activeMaterialId: nextActiveId,
        });
        return;
      }

      if (type === 'focus:set') {
        const materialId = msg.materialId ? String(msg.materialId).trim() : null;
        if (materialId && !materials.some((m) => m.id === materialId)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Target study material not found in room.' }));
          return;
        }
        db.prepare('UPDATE peer_study_rooms SET active_material_id = ?, updated_at = ? WHERE id = ?').run(
          materialId,
          nowIso,
          row.id,
        );
        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'focus:changed',
          activeMaterialId: materialId,
          focusedBy: authUser.name,
        });
        return;
      }

      if (type === 'note:post') {
        const body = String(msg.body || '').trim().slice(0, 1000);
        if (body.length < 1) {
          ws.send(JSON.stringify({ type: 'error', message: 'Discussion note cannot be empty.' }));
          return;
        }
        const materialId = msg.materialId && materials.some((m) => m.id === String(msg.materialId))
          ? String(msg.materialId)
          : null;
        const note: PeerStudyAnnotation = {
          id: `ann-${crypto.randomUUID().slice(0, 10)}`,
          userId: authUser.id,
          userName: authUser.name,
          body,
          materialId,
          createdAt: nowIso,
        };
        const nextAnnotations = appendStudyAnnotation(annotations, note);
        db.prepare('UPDATE peer_study_rooms SET annotations_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(nextAnnotations),
          nowIso,
          row.id,
        );
        broadcastPeerStudyEvent(joinedRoomCode, {
          type: 'note:posted',
          annotation: note,
        });
        return;
      }

      ws.send(JSON.stringify({ type: 'error', message: `Unsupported message type: ${type}` }));
    });

    ws.on('close', () => {
      leaveCurrentRoom();
    });
  });
}
