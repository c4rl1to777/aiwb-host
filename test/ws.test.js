import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { makeTestApp, mintToken } from './helpers.js';
import { createWss } from '../src/ws.js';

const servers = [];

function startServer(app, store) {
  const server = http.createServer(app);
  const wss = createWss(server, { store });
  server.listen(0, '127.0.0.1');
  servers.push({ server, wss });
  return new Promise((resolve) => {
    server.once('listening', () => {
      resolve({ server, wss, port: server.address().port });
    });
  });
}

afterEach(async () => {
  while (servers.length) {
    const { server, wss } = servers.pop();
    for (const c of wss.clients) { try { c.close(); } catch { /* ignore */ } }
    try { wss.close(); } catch { /* ignore */ }
    await new Promise((r) => server.close(r));
  }
});

function openWs(port, protocols) {
  return new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols);
}

async function sendFrame(ws, frame) {
  ws.send(JSON.stringify(frame));
  const [data] = await once(ws, 'message');
  return JSON.parse(data.toString());
}

describe('WebSocket transport', () => {
  it('handshake with valid bearer + GET /v1/health -> 200', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/v1/health' });
    expect(res.id).toBe('req-1');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).ok).toBe(true);
    ws.close();
  });

  it('handshake with invalid token -> close 4401', async () => {
    const { app, store } = makeTestApp();
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', 'aiwb_not_a_real_token']);
    const [code] = await once(ws, 'close');
    expect(code).toBe(4401);
  });

  it('handshake with no subprotocol -> close 4401', async () => {
    const { app, store } = makeTestApp();
    const { port } = await startServer(app, store);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const [code] = await once(ws, 'close');
    expect(code).toBe(4401);
  });

  it('public route /.well-known/workbench-host -> 200', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/.well-known/workbench-host' });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).protocolVersion).toBe('v1');
    ws.close();
  });

  it('exec-scope token can GET /v1/status -> 200', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['exec']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/v1/status' });
    expect(res.status).toBe(200);
    ws.close();
  });

  it('exec-scope token GET /v1/tokens -> 403', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['exec']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/v1/tokens' });
    expect(res.status).toBe(403);
    ws.close();
  });

  it('GET /v1/workspaces/nonexistent -> 404', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/v1/workspaces/nonexistent' });
    expect(res.status).toBe(404);
    ws.close();
  });

  it('POST /v1/workspaces forwards JSON body -> 201', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const res = await sendFrame(ws, {
      id: 'req-1',
      method: 'POST',
      path: '/v1/workspaces',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'ws_ws_test' }),
    });
    expect(res.status).toBe(201);
    expect(JSON.parse(res.body).id).toBe('ws_ws_test');
    ws.close();
  });

  it('two frames on one connection echo ids correctly', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    const r1 = await sendFrame(ws, { id: 'req-1', method: 'GET', path: '/v1/health' });
    const r2 = await sendFrame(ws, { id: 'req-2', method: 'GET', path: '/v1/status' });
    expect(r1.id).toBe('req-1');
    expect(r2.id).toBe('req-2');
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    ws.close();
  });

  it('malformed frame -> 400 response, connection stays open', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const { port } = await startServer(app, store);
    const ws = openWs(port, ['bearer', plaintext]);
    await once(ws, 'open');
    ws.send('not json');
    const [data] = await once(ws, 'message');
    const errRes = JSON.parse(data.toString());
    expect(errRes.status).toBe(400);
    const ok = await sendFrame(ws, { id: 'req-2', method: 'GET', path: '/v1/health' });
    expect(ok.status).toBe(200);
    ws.close();
  });
});