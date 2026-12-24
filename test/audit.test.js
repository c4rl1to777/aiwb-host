import { describe, it, expect } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestApp, mintToken } from './helpers.js';
import { auditDir, auditFileForDate, writeAuditEntry } from '../src/audit.js';

async function setupWorkspace(app, admin) {
  await request(app)
    .post('/v1/workspaces')
    .set('Authorization', `Bearer ${admin}`)
    .send({ id: 'ws1' });
}

describe('audit', () => {
  it('1. exec writes one audit entry op="exec" status="ok"', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    const res = await request(app)
      .post('/v1/workspaces/ws1/exec')
      .set('Authorization', `Bearer ${admin}`)
      .send({ command: 'echo', args: ['hi'] });
    expect(res.status).toBe(200);

    const audit = await request(app).get('/v1/audit?op=exec').set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    const execEntries = audit.body.entries.filter((e) => e.op === 'exec');
    expect(execEntries.length).toBe(1);
    expect(execEntries[0].status).toBe('ok');
    expect(execEntries[0].workspaceId).toBe('ws1');
  });

  it('2. exec with bad token (401) → NO audit entry for op="exec"', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    const res = await request(app)
      .post('/v1/workspaces/ws1/exec')
      .set('Authorization', 'Bearer aiwb_not_a_real_token')
      .send({ command: 'echo', args: ['hi'] });
    expect(res.status).toBe(401);

    const audit = await request(app).get('/v1/audit?op=exec').set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    expect(audit.body.entries.filter((e) => e.op === 'exec').length).toBe(0);
  });

  it('3. GET /v1/audit?limit=10 returns <= 10 entries, descending ts', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    for (let i = 0; i < 15; i++) {
      await request(app)
        .post('/v1/workspaces/ws1/exec')
        .set('Authorization', `Bearer ${admin}`)
        .send({ command: 'echo', args: [String(i)] });
    }

    const audit = await request(app).get('/v1/audit?limit=10').set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    expect(audit.body.entries.length).toBeLessThanOrEqual(10);
    const ts = audit.body.entries.map((e) => new Date(e.ts).getTime());
    for (let i = 1; i < ts.length; i++) {
      expect(ts[i - 1]).toBeGreaterThanOrEqual(ts[i]);
    }
  });

  it('4. GET /v1/audit?op=exec filters correctly', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    await request(app)
      .post('/v1/workspaces/ws1/exec')
      .set('Authorization', `Bearer ${admin}`)
      .send({ command: 'echo', args: ['a'] });
    await request(app)
      .post('/v1/workspaces/ws1/files/mkdir')
      .set('Authorization', `Bearer ${admin}`)
      .send({ path: 'sub' });

    const audit = await request(app).get('/v1/audit?op=exec').set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    expect(audit.body.entries.length).toBeGreaterThan(0);
    expect(audit.body.entries.every((e) => e.op === 'exec')).toBe(true);
  });

  it('5. GET /v1/audit?since=<past> filters by date', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    await request(app)
      .post('/v1/workspaces/ws1/exec')
      .set('Authorization', `Bearer ${admin}`)
      .send({ command: 'echo', args: ['a'] });

    const future = new Date(Date.now() + 60_000).toISOString();
    const audit = await request(app)
      .get(`/v1/audit?since=${encodeURIComponent(future)}`)
      .set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    expect(audit.body.entries.length).toBe(0);
  });

  it('6. files.write entry contains no file content in argsSummary', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await setupWorkspace(app, admin);

    await request(app)
      .post('/v1/workspaces/ws1/files')
      .set('Authorization', `Bearer ${admin}`)
      .send({ path: 'secret.txt', content: 'SECRET_MARKER' });

    const audit = await request(app).get('/v1/audit').set('Authorization', `Bearer ${admin}`);
    expect(audit.status).toBe(200);
    const serialized = JSON.stringify(audit.body.entries);
    expect(serialized).not.toContain('SECRET_MARKER');
  });

  it('7. audit rotation: writing across two dates produces two files', async () => {
    const { store } = makeTestApp();
    const day1 = '2025-01-15T12:00:00.000Z';
    const day2 = '2025-01-16T12:00:00.000Z';
    writeAuditEntry(store.workRoot, { op: 'exec', ts: day1, argsSummary: 'a', resultSummary: 'ok' });
    writeAuditEntry(store.workRoot, { op: 'exec', ts: day2, argsSummary: 'b', resultSummary: 'ok' });

    const dir = auditDir(store.workRoot);
    const files = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
    expect(files).toEqual(['2025-01-15.jsonl', '2025-01-16.jsonl']);
    expect(fs.existsSync(auditFileForDate(store.workRoot, day1))).toBe(true);
    expect(fs.existsSync(auditFileForDate(store.workRoot, day2))).toBe(true);
  });

  it('8. non-admin GET /v1/audit → 403', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: exec } = mintToken(store, ['exec']);
    const res = await request(app).get('/v1/audit').set('Authorization', `Bearer ${exec}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });
});