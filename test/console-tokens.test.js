import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console tokens', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/tokens requires session → 302 /admin/login', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/admin/tokens');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/login');
  });

  it('GET /admin/tokens lists existing tokens', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    store.createToken({ name: 'ci', scopes: ['exec'] });
    const res = await agent.get('/admin/tokens');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('ci');
    expect(res.text).toContain('exec');
  });

  it('POST /admin/tokens creates a token and shows plaintext once', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent
      .post('/admin/tokens')
      .type('form')
      .send({ name: 'newtok', scopes: 'exec, fs:read' });
    expect(res.status).toBe(201);
    expect(res.text).toContain('aiwb_');
    const tokens = store.listTokens();
    expect(tokens.length).toBe(1);
    expect(tokens[0].name).toBe('newtok');
    expect(tokens[0].scopes).toEqual(['exec', 'fs:read']);
  });

  it('POST /admin/tokens with no scopes → 400', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.post('/admin/tokens').type('form').send({ name: 'x', scopes: '' });
    expect(res.status).toBe(400);
    expect(store.listTokens().length).toBe(0);
  });

  it('POST /admin/tokens/:id/revoke removes the token', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    const { record } = store.createToken({ name: 'gone', scopes: ['exec'] });
    const res = await agent.post(`/admin/tokens/${record.id}/revoke`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/tokens');
    expect(store.listTokens().length).toBe(0);
  });
});