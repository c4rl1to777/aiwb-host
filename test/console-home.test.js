import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console home', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/home shows workspace list', async () => {
    const { app, store } = makeTestApp();
    store.createWorkspace({ id: 'ws-home-1' });
    store.createWorkspace({ id: 'ws-home-2' });
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/home');
    expect(res.status).toBe(200);
    expect(res.text).toContain('ws-home-1');
    expect(res.text).toContain('ws-home-2');
  });

  it('GET /admin/home shows uptime and version', async () => {
    const { app } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/home');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Uptime');
    expect(res.text).toContain('Version');
    expect(res.text).toContain('1.0.0');
  });

  it('workspace count matches store', async () => {
    const { app, store } = makeTestApp();
    store.createWorkspace({ id: 'ws-count-a' });
    store.createWorkspace({ id: 'ws-count-b' });
    store.createWorkspace({ id: 'ws-count-c' });
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/home');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Workspaces: <code>3</code>');
  });
});
