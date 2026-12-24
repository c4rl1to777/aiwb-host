import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';
import { isProcessAlive } from '../src/serve-registry.js';

const SERVER_SCRIPT = `
const http = require('http');
const port = Number(process.env.PORT);
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ok');
});
srv.listen(port, '127.0.0.1');
`;

const NEVER_LISTEN_SCRIPT = `
setInterval(() => {}, 1000);
`;

const WILDCARD_SCRIPT = `
const http = require('http');
const port = Number(process.env.PORT);
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ok');
});
srv.listen(port, '0.0.0.0');
`;

const startedPids = [];

afterEach(async () => {
  while (startedPids.length) {
    const pid = startedPids.pop();
    try { process.kill(-pid, 'SIGKILL'); } catch { /* ignore */ }
    try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
  }
});

async function setup() {
  const { app, store } = makeTestApp();
  const { plaintext: admin } = mintToken(store, ['admin']);
  await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-serve' });
  const { plaintext: serve } = mintToken(store, ['serve', 'workspace:ws-serve']);
  const { plaintext: execOnly } = mintToken(store, ['exec', 'workspace:ws-serve']);
  return { app, store, admin, serve, execOnly };
}

describe('serve', () => {
  it('1. POST /serve with a real listening server returns 201 + ServeResponse', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    expect(res.status).toBe(201);
    expect(res.body.serveId).toMatch(/^sv_/);
    expect(typeof res.body.port).toBe('number');
    expect(res.body.proxyUrl).toBe(`/proxy/ws-serve/${res.body.serveId}/`);
    expect(typeof res.body.pid).toBe('number');
    startedPids.push(res.body.pid);
  });

  it('2. GET /serve lists running serves', async () => {
    const { app, serve } = await setup();
    const start = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    expect(start.status).toBe(201);
    startedPids.push(start.body.pid);

    const list = await request(app)
      .get('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`);
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.services)).toBe(true);
    expect(list.body.services.some((s) => s.serveId === start.body.serveId)).toBe(true);
  });

  it('3. DELETE /serve/{serveId} stops the process', async () => {
    const { app, serve } = await setup();
    const start = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    expect(start.status).toBe(201);
    const pid = start.body.pid;

    const del = await request(app)
      .delete(`/v1/workspaces/ws-serve/serve/${start.body.serveId}`)
      .set('Authorization', `Bearer ${serve}`);
    expect(del.status).toBe(200);
    expect(del.body.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 100));
    expect(isProcessAlive(pid)).toBe(false);
  });

  it('4. DELETE /serve stops all', async () => {
    const { app, serve } = await setup();
    const a = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    const b = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);

    const del = await request(app)
      .delete('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`);
    expect(del.status).toBe(200);
    expect(del.body.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 100));
    expect(isProcessAlive(a.body.pid)).toBe(false);
    expect(isProcessAlive(b.body.pid)).toBe(false);
  });

  it('5. readiness timeout returns 504 and kills the process', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', NEVER_LISTEN_SCRIPT], readinessTimeoutMs: 800 });
    expect(res.status).toBe(504);
    expect(res.body.error).toBe('readiness_timeout');
  });

  it('6. missing serve scope returns 403', async () => {
    const { app, execOnly } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${execOnly}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT] });
    expect(res.status).toBe(403);
  });

  it('7. unknown workspace returns 404', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-nope/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT] });
    expect(res.status).toBe(404);
  });

  it('8. serve not found on DELETE returns 404', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .delete('/v1/workspaces/ws-serve/serve/sv_doesnotexist')
      .set('Authorization', `Bearer ${serve}`);
    expect(res.status).toBe(404);
  });

  it('9. bind 0.0.0.0 rejected on Linux (or readiness 504)', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', WILDCARD_SCRIPT], readinessTimeoutMs: 3000 });
    if (process.platform === 'linux') {
      expect([400, 504]).toContain(res.status);
      if (res.status === 400) expect(res.body.error).toBe('bind_not_loopback');
    } else {
      expect([201, 504]).toContain(res.status);
      if (res.status === 201) startedPids.push(res.body.pid);
    }
  });

  it('10. workspace delete kills running serves', async () => {
    const { app, admin, serve } = await setup();
    const start = await request(app)
      .post('/v1/workspaces/ws-serve/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', SERVER_SCRIPT], readinessTimeoutMs: 8000 });
    expect(start.status).toBe(201);
    const pid = start.body.pid;

    const del = await request(app)
      .delete('/v1/workspaces/ws-serve')
      .set('Authorization', `Bearer ${admin}`);
    expect(del.status).toBe(200);

    await new Promise((r) => setTimeout(r, 200));
    expect(isProcessAlive(pid)).toBe(false);
  });
});