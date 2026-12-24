import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console workspaces', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/workspaces lists workspaces (HTML contains each id)', async () => {
    const { app, store } = makeTestApp();
    store.createWorkspace({ id: 'ws-list-1' });
    store.createWorkspace({ id: 'ws-list-2' });
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/workspaces');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('ws-list-1');
    expect(res.text).toContain('ws-list-2');
  });

  it('GET /admin/workspaces/:id shows detail', async () => {
    const { app, store } = makeTestApp();
    const ws = store.createWorkspace({ id: 'ws-detail-1', labels: { env: 'prod' } });
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/workspaces/ws-detail-1');
    expect(res.status).toBe(200);
    expect(res.text).toContain('ws-detail-1');
    expect(res.text).toContain(ws.path);
    expect(res.text).toContain('env');
    expect(res.text).toContain('prod');
    expect(res.text).toContain('Delete workspace');
  });

  it('GET /admin/workspaces/nonexistent → 404', async () => {
    const { app } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/workspaces/does-not-exist');
    expect(res.status).toBe(404);
  });
});