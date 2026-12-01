import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `quizverse-omniverse-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = tempDbPath;
delete process.env.GEMINI_API_KEY;

const { db, initDatabase } = await import('./db');
const { createApiRouter } = await import('./routes');

let server: http.Server;
let baseUrl = '';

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
  const text = await res.text();
  let data = {} as T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    // non-json
  }
  return { status: res.status, data };
}

before(async () => {
  initDatabase();
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter());

  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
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

test('Omniverse & Ascendant API enforces auth/ownership, IoT revocation, spatial lock, genesis gate, and marketplace cloning', async () => {
  const regA = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Architect One', email: 'arch1@omni.edu', password: 'Password123!', role: 'creator' }),
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token;

  const regB = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Learner Two', email: 'learn2@omni.edu', password: 'Password123!', role: 'student' }),
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token;

  // Unauthenticated mutation blocked
  const anonSave = await reqJson('/api/omniverse/worlds', {
    method: 'POST',
    body: JSON.stringify({ prompt: 'Operating systems kernel' }),
  });
  assert.equal(anonSave.status, 401);

  // Create & version world -> user B cannot mutate or restore user A's world
  const wCreate = await reqJson<{ world: { id: string; version: number; schema: unknown } }>('/api/omniverse/worlds', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ title: 'Kernel World v1', prompt: 'Operating systems kernel', presetId: 'os_kernel' }),
  });
  assert.equal(wCreate.status, 201);
  const worldId = wCreate.data.world.id;

  const wUpdate = await reqJson<{ world: { version: number } }>('/api/omniverse/worlds', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ worldId, title: 'Kernel World v2', schema: wCreate.data.world.schema, versionSummary: 'Moved CPU' }),
  });
  assert.equal(wUpdate.status, 200);
  assert.equal(wUpdate.data.world.version, 2);

  const wForbidden = await reqJson('/api/omniverse/worlds/' + worldId + '/restore', {
    method: 'POST',
    token: tokenB,
    body: JSON.stringify({ version: 1 }),
  });
  assert.equal(wForbidden.status, 403);

  const wRestore = await reqJson<{ world: { version: number } }>('/api/omniverse/worlds/' + worldId + '/restore', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ version: 1 }),
  });
  assert.equal(wRestore.status, 200);
  assert.equal(wRestore.data.world.version, 3);

  // Digital Twin + IoT device ingest + revoke enforcement
  const twinRes = await reqJson<{ twin: { id: string } }>('/api/omniverse/twins', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ name: 'Lab Reactor', domain: 'thermal_reactor', loadFactor: 0.7 }),
  });
  assert.equal(twinRes.status, 201);
  const twinId = twinRes.data.twin.id;

  const devRes = await reqJson<{ device: { id: string }; ingestSecretOnce: string }>(`/api/omniverse/twins/${twinId}/devices`, {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ deviceName: 'Probe Alpha', sensorKey: 'core_temp_c', unit: '°C' }),
  });
  assert.equal(devRes.status, 201);
  const deviceId = devRes.data.device.id;
  const deviceSecret = devRes.data.ingestSecretOnce;
  assert.ok(deviceSecret.startsWith('qvn_iot_'));

  const ingestOk = await reqJson<{ provenance: string }>(`/api/iot/devices/${deviceId}/ingest`, {
    method: 'POST',
    headers: { 'x-device-key': deviceSecret },
    body: JSON.stringify({ value: 91.5 }),
  });
  assert.equal(ingestOk.status, 200);
  assert.equal(ingestOk.data.provenance, 'live_ingested');

  const twinsList = await reqJson<{ twins: Array<{ id: string; snapshot: { provenanceSummary: string; alerts: unknown[] } }> }>(
    '/api/omniverse/twins',
    { token: tokenA },
  );
  assert.equal(twinsList.data.twins[0].snapshot.provenanceSummary, 'live_ingested');
  assert.ok(twinsList.data.twins[0].snapshot.alerts.length >= 1);

  const revokeRes = await reqJson(`/api/iot/devices/${deviceId}`, { method: 'DELETE', token: tokenA });
  assert.equal(revokeRes.status, 200);

  const ingestRevoked = await reqJson(`/api/iot/devices/${deviceId}/ingest`, {
    method: 'POST',
    headers: { 'x-device-key': deviceSecret },
    body: JSON.stringify({ value: 44 }),
  });
  assert.equal(ingestRevoked.status, 403);

  // Spatial room create, join, lock by host blocks non-host mutation
  const roomRes = await reqJson<{ room: { roomCode: string } }>('/api/omniverse/spatial-rooms', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ title: 'Kernel Study Cohort', worldId }),
  });
  assert.equal(roomRes.status, 201);
  const roomCode = roomRes.data.room.roomCode;

  await reqJson(`/api/omniverse/spatial-rooms/${roomCode}/action`, {
    method: 'POST',
    token: tokenB,
    body: JSON.stringify({ action: 'join' }),
  });
  await reqJson(`/api/omniverse/spatial-rooms/${roomCode}/action`, {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ action: 'toggle_lock' }),
  });
  const lockedAttempt = await reqJson(`/api/omniverse/spatial-rooms/${roomCode}/action`, {
    method: 'POST',
    token: tokenB,
    body: JSON.stringify({ action: 'add_annotation', annotationText: 'Test note' }),
  });
  assert.equal(lockedAttempt.status, 403);

  // Genesis explicit approval gate
  const genCreate = await reqJson<{ project: { id: string; approved: boolean } }>('/api/omniverse/genesis', {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ title: 'Harmonic Oscilloscope', goal: 'Model spring damping interactively' }),
  });
  assert.equal(genCreate.status, 201);
  assert.equal(genCreate.data.project.approved, false);

  const genDeny = await reqJson(`/api/omniverse/genesis/${genCreate.data.project.id}/publish`, {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ explicitApproval: false }),
  });
  assert.equal(genDeny.status, 400);

  const genApprove = await reqJson<{ project: { published: boolean } }>(`/api/omniverse/genesis/${genCreate.data.project.id}/publish`, {
    method: 'POST',
    token: tokenA,
    body: JSON.stringify({ explicitApproval: true }),
  });
  assert.equal(genApprove.status, 200);
  assert.equal(genApprove.data.project.published, true);

  // Marketplace list & clone
  const mktRes = await reqJson<{ templates: Array<{ id: string }> }>('/api/omniverse/marketplace');
  assert.equal(mktRes.status, 200);
  assert.ok(mktRes.data.templates.length >= 4);

  const cloneRes = await reqJson(`/api/omniverse/marketplace/${mktRes.data.templates[0].id}/clone`, {
    method: 'POST',
    token: tokenB,
  });
  assert.equal(cloneRes.status, 201);
});
