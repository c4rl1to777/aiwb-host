import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers.js';
import { clearAllSessions } from '../src/console/session.js';
import { writeAuditEntry } from '../src/audit.js';

async function loggedInAgent(app) {
  const agent = request.agent(app);
  await agent.post('/admin/setup').type('form').send({ password: 'supersecret' });
  return agent;
}

describe('console audit', () => {
  beforeEach(() => {
    clearAllSessions();
  });

  it('GET /admin/audit requires session → 302 /admin/login', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/admin/audit');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/login');
  });

  it('GET /admin/audit renders entries', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    writeAuditEntry(store.workRoot, {
      op: 'exec',
      workspaceId: 'ws_abc',
      tokenId: 'tok_1',
      source: 'workbench',
      argsSummary: 'echo hi',
      status: 'ok',
    });
    const res = await agent.get('/admin/audit');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('exec');
    expect(res.text).toContain('ws_abc');
  });

  it('GET /admin/audit filters by op', async () => {
    const { app, store } = makeTestApp();
    const agent = await loggedInAgent(app);
    writeAuditEntry(store.workRoot, { op: 'exec', status: 'ok' });
    writeAuditEntry(store.workRoot, { op: 'files.write', status: 'ok' });
    const res = await agent.get('/admin/audit?op=files.write');
    expect(res.status).toBe(200);
    expect(res.text).toContain('files.write');
    expect(res.text).not.toContain('<code>exec</code>');
  });

  it('GET /admin/audit with no entries renders empty state', async () => {
    const { app } = makeTestApp();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/admin/audit');
    expect(res.status).toBe(200);
    expect(res.text).toContain('No audit entries');
  });
});