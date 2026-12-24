import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';
import { readConfig } from '../src/console/config-io.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console settings', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/settings requires session → 302 /admin/login', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/admin/settings');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/login');
  });

  it('GET /admin/settings renders current config', async () => {
    const { app } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/settings');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('127.0.0.1');
    expect(res.text).toContain('7777');
  });

  it('POST /admin/settings updates config', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent
      .post('/admin/settings')
      .type('form')
      .send({ bind: '0.0.0.0', port: '8888', logLevel: 'debug', allowOrigins: 'http://a.test, http://b.test' });
    expect(res.status).toBe(200);
    const config = readConfig(store.workRoot);
    expect(config.bind).toBe('0.0.0.0');
    expect(config.port).toBe(8888);
    expect(config.logLevel).toBe('debug');
    expect(config.allowOrigins).toEqual(['http://a.test', 'http://b.test']);
  });

  it('POST /admin/settings rejects invalid port → 400', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.post('/admin/settings').type('form').send({ port: '99999' });
    expect(res.status).toBe(400);
    const config = readConfig(store.workRoot);
    expect(config.port).toBe(7777);
  });
});