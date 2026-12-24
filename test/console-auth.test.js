import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';
import { readConfig } from '../src/console/config-io.js';

describe('console auth', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin with no passwordHash → 302 /admin/setup', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/admin');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/setup');
  });

  it('POST /admin/setup creates config.passwordHash, sets cookie, 302 /admin/home', async () => {
    const { app, store } = makeTestApp();
    const res = await request(app)
      .post('/admin/setup')
      .type('form')
      .send({ password: 'supersecret' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/home');
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toBeTruthy();
    expect(String(setCookie)).toContain('aiwb_session=');
    expect(String(setCookie)).toContain('HttpOnly');
    expect(String(setCookie)).toContain('SameSite=Strict');

    const config = readConfig(store.workRoot);
    expect(config.passwordHash).toBeTruthy();
    expect(config.passwordHash.algo).toBe('scrypt');
    expect(config.passwordHash.salt).toMatch(/^[0-9a-f]+$/);
    expect(config.passwordHash.hash).toMatch(/^[0-9a-f]+$/);
  });

  it('POST /admin/setup rejects short password with 400', async () => {
    const { app, store } = makeTestApp();
    const res = await request(app)
      .post('/admin/setup')
      .type('form')
      .send({ password: 'short' });
    expect(res.status).toBe(400);
    const config = readConfig(store.workRoot);
    expect(config.passwordHash).toBeNull();
  });

  it('GET /admin/setup after password set → 404', async () => {
    const { app } = makeTestApp();
    await request(app).post('/admin/setup').type('form').send({ password: 'supersecret' });
    const res = await request(app).get('/admin/setup');
    expect(res.status).toBe(404);
  });

  it('POST /admin/login with wrong password → 401', async () => {
    const { app } = makeTestApp();
    await request(app).post('/admin/setup').type('form').send({ password: 'supersecret' });
    const res = await request(app)
      .post('/admin/login')
      .type('form')
      .send({ password: 'wrongpassword' });
    expect(res.status).toBe(401);
  });

  it('POST /admin/login with correct password → 302 + cookie', async () => {
    const { app } = makeTestApp();
    await request(app).post('/admin/setup').type('form').send({ password: 'supersecret' });
    const res = await request(app)
      .post('/admin/login')
      .type('form')
      .send({ password: 'supersecret' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/home');
    expect(String(res.headers['set-cookie'])).toContain('aiwb_session=');
  });

  it('GET /admin/home with valid session → 200 HTML containing "Workspaces"', async () => {
    const { app } = makeTestApp();
    const agent = request.agent(app);
    await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
    const res = await agent.get('/admin/home');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('Workspaces');
  });

  it('POST /admin/logout clears session; subsequent GET /admin → redirect', async () => {
    const { app } = makeTestApp();
    const agent = request.agent(app);
    await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
    const home = await agent.get('/admin/home');
    expect(home.status).toBe(200);

    const out = await agent.post('/admin/logout');
    expect(out.status).toBe(302);
    expect(out.headers.location).toBe('/admin/login');

    const after = await agent.get('/admin');
    expect(after.status).toBe(302);
    expect(after.headers.location).toBe('/admin/login');
  });

  it('session cookie works for /v1/status (synthetic admin token)', async () => {
    const { app } = makeTestApp();
    const agent = request.agent(app);
    await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
    const res = await agent.get('/v1/status');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('workspaces');
  });

  it('bearer token still works when session cookie is present (bearer wins)', async () => {
    const { app, store } = makeTestApp();
    const agent = request.agent(app);
    await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });

    // A token with no admin scope: if the session cookie were used, the
    // request would succeed. Bearer must win, so /v1/tokens → 403.
    const { plaintext: execToken } = mintToken(store, ['exec']);
    const res = await agent
      .get('/v1/tokens')
      .set('Authorization', `Bearer ${execToken}`);
    expect(res.status).toBe(403);
  });
});