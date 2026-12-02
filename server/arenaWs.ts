import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from './db';
import { resolveSessionUser } from './auth';
import { evaluateQuestionResponse } from '../src/lib/assessmentEngine';
import type {
  ArenaParticipant,
  ArenaRoomMode,
  ArenaRoomState,
  QuestionRecord,
  WhiteboardStroke,
} from '../src/types/quiz';

interface InternalRoom {
  code: string;
  quizId: string;
  quizTitle: string;
  hostUserId: string;
  mode: ArenaRoomMode;
  duelId: string | null;
  isPublic: boolean;
  status: 'lobby' | 'question' | 'reveal' | 'finished';
  currentQuestionIndex: number;
  questions: QuestionRecord[];
  questionEndsAt: number | null;
  timerHandle: ReturnType<typeof setTimeout> | null;
  participants: Map<string, ArenaParticipant>;
  answeredThisRound: Set<string>;
  sockets: Map<string, Set<WebSocket>>;
  whiteboardStrokes: WhiteboardStroke[];
  lastReveal: ArenaRoomState['lastReveal'];
  createdAt: number;
}

const rooms = new Map<string, InternalRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

function loadQuizQuestions(
  quizId: string,
  requesterId: string,
  isAdmin: boolean,
): { title: string; visibility: string; questions: QuestionRecord[] } | null {
  const quiz = db
    .prepare(
      "SELECT id, title, creator_id, visibility FROM quizzes WHERE id = ? AND is_published = 1 AND moderation_status = 'approved'",
    )
    .get(quizId) as { id: string; title: string; creator_id: string; visibility: string } | undefined;

  if (!quiz) return null;
  if (quiz.visibility === 'private' && quiz.creator_id !== requesterId && !isAdmin) {
    return null;
  }

  const rows = db
    .prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position ASC')
    .all(quizId) as Array<Record<string, unknown>>;

  const questions: QuestionRecord[] = rows.map((r) => ({
    id: String(r.id),
    quizId: String(r.quiz_id),
    creatorId: String(r.creator_id),
    type: String(r.type) as QuestionRecord['type'],
    title: String(r.title),
    description: String(r.description || ''),
    options: safeJsonParse(r.options_json, []),
    matchingPairs: safeJsonParse(r.matching_pairs_json, []),
    correctAnswer: safeJsonParse(r.correct_answer_json, ''),
    explanation: String(r.explanation || ''),
    difficulty: String(r.difficulty) as QuestionRecord['difficulty'],
    topic: String(r.topic || 'General'),
    subtopic: String(r.subtopic || ''),
    marks: Number(r.marks) || 1,
    negativeMarks: Number(r.negative_marks) || 0,
    partialCredit: Boolean(r.partial_credit),
    timeLimitSec: r.time_limit_sec ? Number(r.time_limit_sec) : null,
    mediaUrl: String(r.media_url || ''),
    mediaType: (r.media_type as QuestionRecord['mediaType']) || '',
    tags: safeJsonParse(r.tags_json, []),
    learningObjective: String(r.learning_objective || ''),
    inQuestionBank: Boolean(r.in_question_bank),
    isAiDraft: Boolean(r.is_ai_draft),
    aiSourceRef: String(r.ai_source_ref || ''),
    version: Number(r.version) || 1,
    position: Number(r.position) || 0,
  }));

  return { title: quiz.title, visibility: quiz.visibility, questions };
}

function serializeRoomState(room: InternalRoom): ArenaRoomState {
  const q =
    room.status === 'question' || room.status === 'reveal'
      ? room.questions[room.currentQuestionIndex] || null
      : null;

  const participants = Array.from(room.participants.values()).sort((a, b) => b.score - a.score);

  return {
    code: room.code,
    quizId: room.quizId,
    quizTitle: room.quizTitle,
    hostUserId: room.hostUserId,
    mode: room.mode,
    duelId: room.duelId,
    isPublic: room.isPublic,
    status: room.status,
    currentQuestionIndex: room.currentQuestionIndex,
    totalQuestions: room.questions.length,
    questionEndsAt: room.questionEndsAt,
    participants,
    whiteboardStrokes: room.whiteboardStrokes,
    currentQuestion: q
      ? {
          id: q.id,
          title: q.title,
          description: q.description,
          type: q.type,
          options: q.options,
          marks: q.marks,
          mediaUrl: q.mediaUrl || undefined,
          mediaType: q.mediaType || undefined,
        }
      : null,
    lastReveal: room.status === 'reveal' ? room.lastReveal : null,
  };
}

function broadcastPayload(room: InternalRoom, payloadObj: unknown, excludeUserId?: string, targetUserId?: string) {
  const payload = JSON.stringify(payloadObj);
  for (const [uid, sockSet] of room.sockets.entries()) {
    if (targetUserId && uid !== targetUserId) continue;
    if (excludeUserId && uid === excludeUserId) continue;
    for (const ws of sockSet) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }
}

function broadcastRoom(room: InternalRoom) {
  broadcastPayload(room, {
    type: 'room:state',
    state: serializeRoomState(room),
  });
}

function finalizeDuelRecord(room: InternalRoom) {
  if (room.mode !== 'duel' || !room.duelId) return;
  const duel = db.prepare('SELECT * FROM quiz_duels WHERE id = ?').get(room.duelId) as
    | {
        id: string;
        challenger_id: string;
        challenger_name: string;
        opponent_id: string;
        opponent_name: string;
        status: string;
      }
    | undefined;
  if (!duel || duel.status === 'completed') return;

  const challengerP = room.participants.get(duel.challenger_id);
  const opponentP = room.participants.get(duel.opponent_id);
  const cScore = challengerP?.score ?? 0;
  const oScore = opponentP?.score ?? 0;

  let winnerId: string | null = null;
  if (cScore > oScore) winnerId = duel.challenger_id;
  else if (oScore > cScore) winnerId = duel.opponent_id;

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE quiz_duels
      SET status = 'completed', challenger_score = ?, opponent_score = ?, winner_id = ?, completed_at = ?
      WHERE id = ?
    `).run(cScore, oScore, winnerId, now, duel.id);

    const upsertStats = (userId: string, displayName: string, winInc: number, lossInc: number, drawInc: number, ptsInc: number) => {
      db.prepare(`
        INSERT INTO duel_stats (user_id, display_name, wins, losses, draws, duel_points, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          display_name = excluded.display_name,
          wins = duel_stats.wins + excluded.wins,
          losses = duel_stats.losses + excluded.losses,
          draws = duel_stats.draws + excluded.draws,
          duel_points = duel_stats.duel_points + excluded.duel_points,
          updated_at = excluded.updated_at
      `).run(userId, displayName, winInc, lossInc, drawInc, ptsInc, now);
    };

    if (winnerId === duel.challenger_id) {
      upsertStats(duel.challenger_id, duel.challenger_name, 1, 0, 0, 100 + Math.round(cScore / 10));
      upsertStats(duel.opponent_id, duel.opponent_name, 0, 1, 0, 20);
    } else if (winnerId === duel.opponent_id) {
      upsertStats(duel.opponent_id, duel.opponent_name, 1, 0, 0, 100 + Math.round(oScore / 10));
      upsertStats(duel.challenger_id, duel.challenger_name, 0, 1, 0, 20);
    } else {
      upsertStats(duel.challenger_id, duel.challenger_name, 0, 0, 1, 50);
      upsertStats(duel.opponent_id, duel.opponent_name, 0, 0, 1, 50);
    }
  });
  tx();
}

function syncTournamentStandings(room: InternalRoom) {
  try {
    const tournament = db
      .prepare("SELECT id FROM tournaments WHERE room_code = ? AND status != 'completed'")
      .get(room.code) as { id: string } | undefined;
    if (!tournament) return;

    const sorted = Array.from(room.participants.values()).sort((a, b) => b.score - a.score);
    const totalQ = Math.max(1, room.questions.length);
    const tx = db.transaction(() => {
      sorted.forEach((p, idx) => {
        if (p.userId.startsWith('guest-')) return;
        const pct = Math.round((p.correctCount / totalQ) * 1000) / 10;
        db.prepare(`
          INSERT INTO tournament_participants (tournament_id, user_id, display_name, score, best_percentage, rank, joined_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tournament_id, user_id) DO UPDATE SET
            score = MAX(tournament_participants.score, excluded.score),
            best_percentage = MAX(tournament_participants.best_percentage, excluded.best_percentage),
            rank = excluded.rank
        `).run(tournament.id, p.userId, p.name, p.score, pct, idx + 1, new Date().toISOString());
      });
    });
    tx();
  } catch {
    // Never break room finish on optional tournament sync
  }
}

function startQuestionPhase(room: InternalRoom, index: number) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = null;
  }
  if (index >= room.questions.length) {
    room.status = 'finished';
    room.questionEndsAt = null;
    room.lastReveal = null;
    finalizeDuelRecord(room);
    syncTournamentStandings(room);
    broadcastRoom(room);
    return;
  }

  const q = room.questions[index];
  const durationSec = q.timeLimitSec && q.timeLimitSec > 5 ? q.timeLimitSec : 25;

  room.status = 'question';
  room.currentQuestionIndex = index;
  room.answeredThisRound.clear();
  room.lastReveal = null;
  room.questionEndsAt = Date.now() + durationSec * 1000;

  broadcastRoom(room);

  room.timerHandle = setTimeout(() => {
    revealQuestionPhase(room);
  }, durationSec * 1000);
}

function revealQuestionPhase(room: InternalRoom) {
  if (room.status !== 'question') return;
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = null;
  }

  const q = room.questions[room.currentQuestionIndex];
  room.status = 'reveal';
  room.questionEndsAt = null;
  room.lastReveal = {
    correctAnswer: q ? q.correctAnswer : '',
    explanation: q ? q.explanation || '' : '',
    answeredCount: room.answeredThisRound.size,
  };
  broadcastRoom(room);
}

export function createArenaRoom(
  quizId: string,
  hostUserId: string,
  hostName: string,
  isAdmin = false,
  isPublic = true,
  mode: ArenaRoomMode = 'arena',
  duelId: string | null = null,
): ArenaRoomState | null {
  const loaded = loadQuizQuestions(quizId, hostUserId, isAdmin);
  if (!loaded || loaded.questions.length === 0) return null;

  const effectivePublic = loaded.visibility === 'public' && mode !== 'duel' ? Boolean(isPublic) : false;
  const code = generateRoomCode();
  const room: InternalRoom = {
    code,
    quizId,
    quizTitle: loaded.title,
    hostUserId,
    mode,
    duelId,
    isPublic: effectivePublic,
    status: 'lobby',
    currentQuestionIndex: 0,
    questions: loaded.questions,
    questionEndsAt: null,
    timerHandle: null,
    participants: new Map(),
    answeredThisRound: new Set(),
    sockets: new Map(),
    whiteboardStrokes: [],
    lastReveal: null,
    createdAt: Date.now(),
  };

  room.participants.set(hostUserId, {
    userId: hostUserId,
    name: hostName,
    score: 0,
    streak: 0,
    correctCount: 0,
    answeredCount: 0,
    connected: false,
  });

  rooms.set(code, room);
  return serializeRoomState(room);
}

export function listPublicArenaRooms() {
  return Array.from(rooms.values())
    .filter((room) => room.isPublic && room.status !== 'finished')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map((room) => ({
      code: room.code,
      quizId: room.quizId,
      quizTitle: room.quizTitle,
      mode: room.mode,
      status: room.status,
      participantCount: room.participants.size,
      totalQuestions: room.questions.length,
      createdAt: room.createdAt,
    }));
}

export function getArenaRoomSnapshot(code: string): ArenaRoomState | null {
  const room = rooms.get(code.toUpperCase());
  return room ? serializeRoomState(room) : null;
}

export function getArenaTelemetry(): { activeRooms: number; connectedSockets: number } {
  let connectedSockets = 0;
  for (const room of rooms.values()) {
    for (const sockSet of room.sockets.values()) {
      connectedSockets += sockSet.size;
    }
  }
  return {
    activeRooms: rooms.size,
    connectedSockets,
  };
}

export function attachArenaWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/arena') {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  // Periodic expiration cleanup for idle rooms older than 3 hours
  setInterval(() => {
    const cutoff = Date.now() - 3 * 60 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      if (room.createdAt < cutoff) {
        if (room.timerHandle) clearTimeout(room.timerHandle);
        rooms.delete(code);
      }
    }
  }, 10 * 60 * 1000).unref();

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const token = url.searchParams.get('token') || '';
    const cookieHeader = req.headers.cookie || '';
    let cookieToken = '';
    for (const pair of cookieHeader.split(';')) {
      const idx = pair.indexOf('=');
      if (idx !== -1 && pair.slice(0, idx).trim() === 'qvn_session') {
        cookieToken = decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }

    const authUser = resolveSessionUser(cookieToken || token);
    const guestId = `guest-${crypto.randomUUID().slice(0, 8)}`;
    const clientUserId = authUser ? authUser.id : guestId;
    let clientName = authUser ? authUser.name : 'Guest Challenger';
    let joinedRoomCode: string | null = null;
    let msgWindowStart = Date.now();
    let msgWindowCount = 0;

    ws.on('message', (raw) => {
      const nowMs = Date.now();
      if (nowMs - msgWindowStart > 5000) {
        msgWindowStart = nowMs;
        msgWindowCount = 0;
      }
      msgWindowCount += 1;
      if (msgWindowCount > 60) {
        ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded. Slow down live room messages.' }));
        return;
      }

      const text = raw.toString();
      if (text.length > 65536) {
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
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room code not found or expired.' }));
          return;
        }
        if (!authUser && typeof msg.guestName === 'string' && msg.guestName.trim()) {
          clientName = msg.guestName.trim().slice(0, 32);
        }

        joinedRoomCode = code;
        const existing = room.participants.get(clientUserId);
        if (existing) {
          existing.connected = true;
        } else {
          room.participants.set(clientUserId, {
            userId: clientUserId,
            name: clientName,
            score: 0,
            streak: 0,
            correctCount: 0,
            answeredCount: 0,
            connected: true,
          });
        }

        const sockSet = room.sockets.get(clientUserId) ?? new Set<WebSocket>();
        sockSet.add(ws);
        room.sockets.set(clientUserId, sockSet);

        ws.send(JSON.stringify({ type: 'room:identity', userId: clientUserId, name: clientName }));
        broadcastRoom(room);
        return;
      }

      if (!joinedRoomCode) return;
      const room = rooms.get(joinedRoomCode);
      if (!room) return;

      if (type === 'room:start') {
        if (room.hostUserId !== clientUserId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the room host can start the match.' }));
          return;
        }
        if (room.status === 'lobby') {
          startQuestionPhase(room, 0);
        }
        return;
      }

      if (type === 'room:next') {
        if (room.hostUserId !== clientUserId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the room host can advance rounds.' }));
          return;
        }
        if (room.status === 'question') {
          revealQuestionPhase(room);
        } else if (room.status === 'reveal') {
          startQuestionPhase(room, room.currentQuestionIndex + 1);
        }
        return;
      }

      if (type === 'wb:stroke') {
        const rawPoints = Array.isArray(msg.points) ? msg.points : [];
        const points = rawPoints
          .filter(
            (p): p is { x: number; y: number } =>
              Boolean(p && typeof p === 'object' && typeof (p as { x?: unknown }).x === 'number' && typeof (p as { y?: unknown }).y === 'number'),
          )
          .slice(0, 200)
          .map((p) => ({
            x: Math.max(0, Math.min(1, Number(p.x))),
            y: Math.max(0, Math.min(1, Number(p.y))),
          }));

        if (points.length === 0) return;

        const stroke: WhiteboardStroke = {
          id: `wb-${crypto.randomUUID().slice(0, 12)}`,
          authorId: clientUserId,
          authorName: clientName,
          color: String(msg.color || '#0056d2').slice(0, 24),
          width: Math.max(1, Math.min(18, Number(msg.width) || 3)),
          points,
        };
        room.whiteboardStrokes = [...room.whiteboardStrokes.slice(-399), stroke];
        broadcastPayload(room, { type: 'wb:stroke', stroke }, clientUserId);
        return;
      }

      if (type === 'wb:clear') {
        if (room.mode !== 'study_room' && room.hostUserId !== clientUserId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Only the room host can clear the board during a competitive match.' }));
          return;
        }
        room.whiteboardStrokes = [];
        broadcastPayload(room, { type: 'wb:clear', clearedBy: clientName });
        return;
      }

      if (type === 'rtc:join' || type === 'rtc:leave' || type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
        const targetUserId = typeof msg.targetUserId === 'string' && msg.targetUserId ? msg.targetUserId : undefined;
        broadcastPayload(
          room,
          {
            type,
            fromUserId: clientUserId,
            fromName: clientName,
            sdp: msg.sdp,
            candidate: msg.candidate,
          },
          clientUserId,
          targetUserId,
        );
        return;
      }

      if (type === 'room:answer') {
        if (room.status !== 'question') return;
        if (room.answeredThisRound.has(clientUserId)) return; // Duplicate answer prevention

        const participant = room.participants.get(clientUserId);
        const question = room.questions[room.currentQuestionIndex];
        if (!participant || !question) return;

        room.answeredThisRound.add(clientUserId);
        participant.answeredCount += 1;

        const evaluation = evaluateQuestionResponse(question, msg.answer, false, true);
        if (evaluation.isCorrect || evaluation.isPartial) {
          const remainingMs = Math.max(0, (room.questionEndsAt ?? Date.now()) - Date.now());
          const speedBonus = evaluation.isCorrect ? Math.round((remainingMs / 25000) * 50) : 0;
          participant.streak += 1;
          const streakBonus = Math.min(40, (participant.streak - 1) * 10);
          participant.score += Math.round(evaluation.earnedMarks * 100) + speedBonus + streakBonus;
          if (evaluation.isCorrect) participant.correctCount += 1;
        } else {
          participant.streak = 0;
        }

        broadcastRoom(room);

        // If all connected participants answered, reveal early after brief 400ms settle
        const connectedCount = Array.from(room.participants.values()).filter((p) => p.connected).length;
        if (connectedCount > 0 && room.answeredThisRound.size >= connectedCount) {
          setTimeout(() => {
            if (room.status === 'question') revealQuestionPhase(room);
          }, 400);
        }
      }
    });

    ws.on('close', () => {
      if (!joinedRoomCode) return;
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      const sockSet = room.sockets.get(clientUserId);
      if (sockSet) {
        sockSet.delete(ws);
        if (sockSet.size === 0) {
          room.sockets.delete(clientUserId);
          const p = room.participants.get(clientUserId);
          if (p) {
            p.connected = false;
            broadcastRoom(room);
          }
          broadcastPayload(
            room,
            { type: 'rtc:leave', fromUserId: clientUserId, fromName: clientName },
            clientUserId,
          );
        }
      }
    });
  });
}
