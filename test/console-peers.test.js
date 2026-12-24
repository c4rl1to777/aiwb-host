import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console peers', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/peers requires session → 302 /admin/login', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/admin/peers');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/login');
  });

  it('GET /admin/peers renders stub page', async () => {
    const { app } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/peers');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('Peers');
  });
});