import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { Store } from '../src/store.js';
import { createApp } from '../src/server.js';
import { writeConfig } from '../src/console/config-io.js';

function makeTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aiwb-cors-'));
}

describe('app-level CORS', () => {
  let root;
  let store;
  let app;

  beforeEach(() => {
    root = makeTempRoot();
    writeConfig(root, {
      allowOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    });
    store = new Store(root);
    // Mirror production wiring: config nested under options.config
    const config = { allowOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'] };
    app = createApp(store, { config });
  });

  afterEach(() => {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('emits ACAO for allowed origin on /.well-known', async () => {
    const res = await request(app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['vary']).toMatch(/Origin/i);
  });

  it('emits ACAO for second allowed origin', async () => {
    const res = await request(app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://127.0.0.1:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
  });

  it('does not emit ACAO for disallowed origin but keeps Vary', async () => {
    const res = await request(app)
      .get('/.well-known/workbench-host')
      .set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['vary']).toMatch(/Origin/i);
  });

  it('handles OPTIONS preflight with 204 and CORS headers', async () => {
    const res = await request(app)
      .options('/v1/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Authorization');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-methods']).toMatch(/GET/);
    expect(res.headers['access-control-allow-headers']).toMatch(/Authorization/i);
  });

  it('does not emit ACAO for disallowed origin on /v1/health', async () => {
    const res = await request(app)
      .get('/v1/health')
      .set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not emit ACAO when no Origin header is present', async () => {
    const res = await request(app).get('/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});