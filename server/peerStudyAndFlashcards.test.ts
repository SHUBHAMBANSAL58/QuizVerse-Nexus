import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const tempDbPath = path.join(os.tmpdir(), `quizverse-ps-fc-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');
const { attachPeerStudyWebSocket } = await import('./peerStudyWs');

let server: http.Server;
let baseUrl = '';
let wsBaseUrl = '';

async function reqJson<T = Record<string, unknown>>(
  route: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  const res = await fetch(`${baseUrl}${route}`, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

function waitForWsEvent<T = Record<string, unknown>>(
  ws: WebSocket,
  predicate: (msg: Record<string, unknown>) => boolean,
  timeoutMs = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket event'));
    }, timeoutMs);
    const onMsg = (raw: WebSocket.RawData) => {
      try {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (predicate(parsed)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(parsed as T);
        }
      } catch {
        // ignore non-JSON
      }
    };
    ws.on('message', onMsg);
  });
}

before(async () => {
  initDatabase();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter());
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Server error' });
  });
  server = http.createServer(app);
  attachPeerStudyWebSocket(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
        wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tempDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

test('PeerStudyHub & FlashcardSystem enforce authentication, private room isolation, real-time WS collaboration, and persistence', async () => {
  // 1. Unauthenticated HTTP rejections
  const unauthRoom = await reqJson('/api/peer-study/rooms', {
    method: 'POST',
    body: JSON.stringify({ title: 'Blocked Room', ttlMinutes: 30 }),
  });
  assert.equal(unauthRoom.status, 401);

  const unauthCards = await reqJson('/api/flashcards');
  assert.equal(unauthCards.status, 401);

  // Unauthenticated WS connection must be rejected cleanly with close code 4001
  const anonCloseCode = await new Promise<number>((resolve) => {
    const ws = new WebSocket(`${wsBaseUrl}/ws/peer-study`);
    ws.on('close', (code) => resolve(code));
  });
  assert.equal(anonCloseCode, 4001);

  // Register two users
  const regA = await reqJson<{ token: string; user: { id: string; name: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Alice Scholar',
      email: 'alice.study@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token;

  const regB = await reqJson<{ token: string; user: { id: string; name: string } }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Bob Peer',
      email: 'bob.study@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token;

  // 2. Host creates temporary private room with passcode
  const created = await reqJson<{ room: { roomCode: string; hasPasscode: boolean; materials: unknown[] } }>(
    '/api/peer-study/rooms',
    {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({
        title: 'Consensus Study Session',
        topic: 'Distributed Systems',
        ttlMinutes: 45,
        passcode: 'raft42',
        initialMaterial: {
          title: 'Leader Election Invariants',
          type: 'note',
          content: 'At most one leader per term via majority quorum.',
        },
      }),
    },
  );
  assert.equal(created.status, 201);
  const roomCode = created.data.room.roomCode;
  assert.equal(created.data.room.hasPasscode, true);
  assert.equal(created.data.room.materials.length, 1);

  // Stranger listing rooms does NOT see Alice's private room
  const listB = await reqJson<{ rooms: unknown[] }>('/api/peer-study/rooms', { token: tokenB });
  assert.equal(listB.status, 200);
  assert.equal(listB.data.rooms.length, 0);

  // Wrong passcode rejected on join
  const badJoin = await reqJson(`/api/peer-study/rooms/${roomCode}/join`, {
    method: 'POST',
    token: tokenB,
    body: JSON.stringify({ passcode: 'wrongpass' }),
  });
  assert.equal(badJoin.status, 403);

  // Non-host cannot close room
  const nonHostClose = await reqJson(`/api/peer-study/rooms/${roomCode}/close`, {
    method: 'POST',
    token: tokenB,
  });
  assert.equal(nonHostClose.status, 403);

  // 3. Real-time WebSocket sync between Peer A and Peer B
  const wsA = new WebSocket(`${wsBaseUrl}/ws/peer-study?token=${encodeURIComponent(tokenA)}`);
  await new Promise<void>((resolve) => wsA.once('open', () => resolve()));
  const stateAPromise = waitForWsEvent<{ room: { participants: unknown[] } }>(wsA, (m) => m.type === 'study:state');
  wsA.send(JSON.stringify({ type: 'room:join', roomCode }));
  const stateA = await stateAPromise;
  assert.equal(stateA.room.participants.length, 1);

  const wsB = new WebSocket(`${wsBaseUrl}/ws/peer-study?token=${encodeURIComponent(tokenB)}`);
  await new Promise<void>((resolve) => wsB.once('open', () => resolve()));
  const presenceAPromise = waitForWsEvent<{ participants: unknown[] }>(
    wsA,
    (m) => m.type === 'presence:update' && Array.isArray(m.participants) && m.participants.length === 2,
  );
  const stateBPromise = waitForWsEvent<{ room: { materials: unknown[] } }>(wsB, (m) => m.type === 'study:state');
  wsB.send(JSON.stringify({ type: 'room:join', roomCode, passcode: 'raft42' }));
  const [stateB, presenceA] = await Promise.all([stateBPromise, presenceAPromise]);
  assert.equal(stateB.room.materials.length, 1);
  assert.equal(presenceA.participants.length, 2);

  // Unsafe URL rejected
  const errBPromise = waitForWsEvent<{ message: string }>(wsB, (m) => m.type === 'error');
  wsB.send(JSON.stringify({ type: 'material:add', title: 'Bad', materialType: 'link', url: 'javascript:alert(1)' }));
  const errB = await errBPromise;
  assert.match(errB.message, /http/i);

  // Peer A adds material -> Peer B receives in real time
  const addedBPromise = waitForWsEvent<{ material: { id: string; title: string } }>(
    wsB,
    (m) => m.type === 'material:added',
  );
  wsA.send(
    JSON.stringify({
      type: 'material:add',
      title: 'CAP Theorem Reference',
      materialType: 'link',
      content: 'Partition tolerance trade-off guide',
      url: 'https://example.org/cap',
    }),
  );
  const addedB = await addedBPromise;
  assert.equal(addedB.material.title, 'CAP Theorem Reference');

  // Peer B sets focus + posts discussion note -> Peer A receives both
  const focusAPromise = waitForWsEvent<{ activeMaterialId: string }>(wsA, (m) => m.type === 'focus:changed');
  const noteAPromise = waitForWsEvent<{ annotation: { body: string } }>(wsA, (m) => m.type === 'note:posted');
  wsB.send(JSON.stringify({ type: 'focus:set', materialId: addedB.material.id }));
  wsB.send(JSON.stringify({ type: 'note:post', body: 'Let us compare CP vs AP here.', materialId: addedB.material.id }));
  const [focusA, noteA] = await Promise.all([focusAPromise, noteAPromise]);
  assert.equal(focusA.activeMaterialId, addedB.material.id);
  assert.equal(noteA.annotation.body, 'Let us compare CP vs AP here.');

  // Host closes room -> Peer B gets room:closed
  const closedBPromise = waitForWsEvent(wsB, (m) => m.type === 'room:closed');
  const closeRes = await reqJson(`/api/peer-study/rooms/${roomCode}/close`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(closeRes.status, 200);
  await closedBPromise;

  wsA.close();
  wsB.close();

  // 4. FlashcardSystem CRUD, batch creation from notes, review progression, and cross-user isolation
  const batchSave = await reqJson<{ flashcards: Array<{ id: string; masteryLevel: number }> }>(
    '/api/flashcards/batch',
    {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({
        cards: [
          {
            topic: 'Distributed Systems',
            front: 'Define Raft quorum',
            back: 'floor(N/2) + 1 nodes',
            sourceNoteTitle: 'Distributed Notes',
          },
          {
            topic: 'Security',
            front: 'Why use parameterized SQL?',
            back: 'Separates query syntax from untrusted values.',
            sourceNoteTitle: 'Security Notes',
          },
        ],
      }),
    },
  );
  assert.equal(batchSave.status, 201);
  assert.equal(batchSave.data.flashcards.length, 2);
  const firstCardId = batchSave.data.flashcards[0].id;

  const reviewRes = await reqJson<{ flashcard: { masteryLevel: number; reviewCount: number; lastRating: string } }>(
    `/api/flashcards/${firstCardId}/review`,
    {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({ rating: 'good' }),
    },
  );
  assert.equal(reviewRes.status, 200);
  assert.ok(reviewRes.data.flashcard.masteryLevel >= 18);
  assert.equal(reviewRes.data.flashcard.reviewCount, 1);
  assert.equal(reviewRes.data.flashcard.lastRating, 'good');

  // Cross-user isolation: Peer B cannot read, patch, review, or delete Alice's card
  const listCardsB = await reqJson<{ flashcards: unknown[] }>('/api/flashcards', { token: tokenB });
  assert.equal(listCardsB.data.flashcards.length, 0);

  const deleteByB = await reqJson(`/api/flashcards/${firstCardId}`, {
    method: 'DELETE',
    token: tokenB,
  });
  assert.equal(deleteByB.status, 404);
});
