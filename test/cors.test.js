import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createApp } from '../src/server.js';

const ALLOWED = ['http://localhost:5173', 'http://127.0.0.1:5173'];

function makeApp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiwb-cors-'));
  const store = new Store(root);
  const { plaintext } = store.createToken({ name: 'admin', scopes: ['admin'] });
  // Mirror production wiring from src/index.js: config nested under options.config
  const config = { allowOrigins: ALLOWED };
  const app = createApp(store, { config });
  return { app, store, root, token: plaintext };
}

describe('CORS middleware', () => {
  let ctx;
  beforeEach(() => { ctx = makeApp(); });
  afterEach(() => { try { fs.rmSync(ctx.root, { recursive: true, force: true }); } catch {} });

  it('GET /.well-known/workbench-host with allowed origin emits ACAO + Vary', async () => {
    const res = await request(ctx.app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['vary']).toMatch(/Origin/i);
  });

  it('GET /.well-known/workbench-host with second allowed origin emits ACAO', async () => {
    const res = await request(ctx.app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://127.0.0.1:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
  });

  it('GET /.well-known/workbench-host with disallowed origin omits ACAO but keeps Vary', async () => {
    const res = await request(ctx.app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['vary']).toMatch(/Origin/i);
  });

  it('OPTIONS /v1/health preflight returns 204 with ACAO/ACAM/ACAH', async () => {
    const res = await request(ctx.app)
      .options('/v1/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Authorization');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-methods']).toMatch(/GET/);
    expect(res.headers['access-control-allow-headers']).toMatch(/Authorization/i);
  });

  it('GET /v1/health with disallowed origin omits ACAO', async () => {
    const res = await request(ctx.app)
      .get('/v1/health')
      .set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('GET /v1/health with no Origin header returns 200 without ACAO', async () => {
    const res = await request(ctx.app).get('/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});