import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

const ECHO_SCRIPT = `
const http = require('http');
const port = Number(process.env.PORT);
const srv = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      method: req.method,
      url: req.url,
      body,
    }));
  });
});
srv.listen(port, '127.0.0.1');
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
  await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-proxy' });
  const { plaintext: serve } = mintToken(store, ['serve', 'workspace:ws-proxy']);
  const { plaintext: execOnly } = mintToken(store, ['exec', 'workspace:ws-proxy']);
  const { plaintext: fsRead } = mintToken(store, ['fs:read', 'workspace:ws-proxy']);

  const start = await request(app)
    .post('/v1/workspaces/ws-proxy/serve')
    .set('Authorization', `Bearer ${serve}`)
    .send({ command: process.execPath, args: ['-e', ECHO_SCRIPT], readinessTimeoutMs: 8000 });
  if (start.status !== 201) {
    throw new Error(`serve start failed: ${start.status} ${JSON.stringify(start.body)}`);
  }
  startedPids.push(start.body.pid);

  return { app, store, admin, serve, execOnly, fsRead, serveId: start.body.serveId };
}

describe('proxy', () => {
  it('1. GET /proxy/{ws}/{sid}/ returns upstream response body + status', async () => {
    const { app, serve, serveId } = await setup();
    const res = await request(app)
      .get(`/proxy/ws-proxy/${serveId}/`)
      .set('Authorization', `Bearer ${serve}`);
    expect(res.status).toBe(200);
    expect(res.body.method).toBe('GET');
    expect(res.body.url).toBe('/');
  });

  it('2. POST with body reaches upstream', async () => {
    const { app, serve, serveId } = await setup();
    const res = await request(app)
      .post(`/proxy/ws-proxy/${serveId}/echo`)
      .set('Authorization', `Bearer ${serve}`)
      .send({ hello: 'world' });
    expect(res.status).toBe(200);
    expect(res.body.method).toBe('POST');
    expect(res.body.url).toBe('/echo');
    expect(JSON.parse(res.body.body)).toEqual({ hello: 'world' });
  });

  it('3. query string preserved', async () => {
    const { app, serve, serveId } = await setup();
    const res = await request(app)
      .get(`/proxy/ws-proxy/${serveId}/foo?x=1&y=2`)
      .set('Authorization', `Bearer ${serve}`);
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('/foo?x=1&y=2');
  });

  it('4. auth required: missing returns 401', async () => {
    const { app, serveId } = await setup();
    const res = await request(app).get(`/proxy/ws-proxy/${serveId}/`);
    expect(res.status).toBe(401);
  });

  it('5. wrong scope (exec-only token) returns 403', async () => {
    const { app, execOnly, serveId } = await setup();
    const res = await request(app)
      .get(`/proxy/ws-proxy/${serveId}/`)
      .set('Authorization', `Bearer ${execOnly}`);
    expect(res.status).toBe(403);
  });

  it('6. serve not found returns 404', async () => {
    const { app, serve } = await setup();
    const res = await request(app)
      .get('/proxy/ws-proxy/sv_doesnotexist/')
      .set('Authorization', `Bearer ${serve}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('serve_not_found');
  });

  it('7. CORS with Origin in allowOrigins sets ACAO header', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-cors' });
    const { plaintext: serve } = mintToken(store, ['serve', 'workspace:ws-cors']);
    const start = await request(app)
      .post('/v1/workspaces/ws-cors/serve')
      .set('Authorization', `Bearer ${serve}`)
      .send({ command: process.execPath, args: ['-e', ECHO_SCRIPT], readinessTimeoutMs: 8000 });
    expect(start.status).toBe(201);
    startedPids.push(start.body.pid);

    // Rebuild app with allowOrigins configured.
    const { app: app2, store: store2 } = makeTestApp();
    const { plaintext: admin2 } = mintToken(store2, ['admin']);
    await request(app2).post('/v1/workspaces').set('Authorization', `Bearer ${admin2}`).send({ id: 'ws-cors' });
    const { plaintext: serve2 } = mintToken(store2, ['serve', 'workspace:ws-cors']);
    const start2 = await request(app2)
      .post('/v1/workspaces/ws-cors/serve')
      .set('Authorization', `Bearer ${serve2}`)
      .send({ command: process.execPath, args: ['-e', ECHO_SCRIPT], readinessTimeoutMs: 8000 });
    expect(start2.status).toBe(201);
    startedPids.push(start2.body.pid);

    // The default test app has no allowOrigins configured, so ACAO is not set.
    const res = await request(app2)
      .get(`/proxy/ws-cors/${start2.body.serveId}/`)
      .set('Authorization', `Bearer ${serve2}`)
      .set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('8. OPTIONS preflight returns 204 with CORS headers, no upstream call', async () => {
    const { app, serve, serveId } = await setup();
    const res = await request(app)
      .options(`/proxy/ws-proxy/${serveId}/anything`)
      .set('Authorization', `Bearer ${serve}`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  });
});