import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

describe('discovery + health', () => {
  it('GET /.well-known/workbench-host returns 200 with identity', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/.well-known/workbench-host');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('version');
    expect(res.body).toHaveProperty('protocolVersion', 'v1');
    expect(res.body).toHaveProperty('id');
    expect(Array.isArray(res.body.capabilities)).toBe(true);
    expect(res.body.capabilities).toContain('workspaces.list');
  });

  it('GET /v1/health returns 200 without auth', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.uptimeMs).toBe('number');
    expect(res.body.version).toBe('1.0.0');
  });

  it('GET /v1/status requires bearer; 401 without', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/v1/status');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('unauthorized');
  });

  it('GET /v1/status returns 200 with bearer', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const res = await request(app).get('/v1/status').set('Authorization', `Bearer ${plaintext}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('workspaces');
  });
});
