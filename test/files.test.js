import { describe, it, expect } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { makeTestApp, mintToken } from './helpers.js';

async function setup(quota) {
  const { app, store } = makeTestApp();
  const { plaintext: admin } = mintToken(store, ['admin']);
  await request(app)
    .post('/v1/workspaces')
    .set('Authorization', `Bearer ${admin}`)
    .send({ id: 'ws-files', quota });
  const { plaintext: fsToken } = mintToken(store, ['fs:read', 'fs:write', 'fs:list', 'workspace:ws-files']);
  return { app, store, admin, fsToken };
}

describe('files', () => {
  it('invariant 1: path traversal rejected with 403 and no host path echoed', async () => {
    const { app, fsToken } = await setup();
    const bad = ['../etc/passwd', '/etc/passwd', 'a/../../etc/passwd'];
    for (const p of bad) {
      const res = await request(app)
        .get('/v1/workspaces/ws-files/files')
        .query({ path: p, encoding: 'utf8' })
        .set('Authorization', `Bearer ${fsToken}`);
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain('/etc/passwd');
    }
  });

  it('invariant 1: symlink inside workspace pointing outside is rejected', async () => {
    const { app, store, fsToken } = await setup();
    const ws = store.findWorkspace('ws-files');
    const linkPath = path.join(ws.path, 'escape');
    try {
      fs.symlinkSync('/etc/passwd', linkPath);
    } catch {
      // symlink may fail on some platforms; skip gracefully
      return;
    }
    const res = await request(app)
      .get('/v1/workspaces/ws-files/files')
      .query({ path: 'escape', encoding: 'utf8' })
      .set('Authorization', `Bearer ${fsToken}`);
    expect(res.status).toBe(403);
  });

  it('invariant 1: allowed paths — "./", trailing slash, unicode', async () => {
    const { app, fsToken } = await setup();
    const w1 = await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: './hello.txt', content: 'hi' });
    expect(w1.status).toBe(200);

    const w2 = await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: 'café/日本語.txt', content: 'unicode' });
    expect(w2.status).toBe(200);

    const r = await request(app)
      .get('/v1/workspaces/ws-files/files')
      .query({ path: 'café/日本語.txt', encoding: 'utf8' })
      .set('Authorization', `Bearer ${fsToken}`);
    expect(r.status).toBe(200);
    expect(r.text).toBe('unicode');
  });

  it('invariant 6: binary round-trip via base64', async () => {
    const { app, fsToken } = await setup();
    const bytes = crypto.randomBytes(256);
    const b64 = bytes.toString('base64');
    const w = await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: 'bin.dat', content: b64, encoding: 'base64' });
    expect(w.status).toBe(200);

    const r = await request(app)
      .get('/v1/workspaces/ws-files/files')
      .query({ path: 'bin.dat', encoding: 'base64' })
      .set('Authorization', `Bearer ${fsToken}`);
    expect(r.status).toBe(200);
    expect(r.body.encoding).toBe('base64');
    expect(Buffer.from(r.body.content, 'base64').equals(bytes)).toBe(true);
  });

  it('invariant 7: delete non-empty dir requires recursive=true', async () => {
    const { app, fsToken } = await setup();
    await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: 'dir/a.txt', content: 'x' });

    const bad = await request(app)
      .delete('/v1/workspaces/ws-files/files')
      .query({ path: 'dir', recursive: 'false' })
      .set('Authorization', `Bearer ${fsToken}`);
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('bad_request');

    const ok = await request(app)
      .delete('/v1/workspaces/ws-files/files')
      .query({ path: 'dir', recursive: 'true' })
      .set('Authorization', `Bearer ${fsToken}`);
    expect(ok.status).toBe(200);
  });

  it('invariant 8: write parents=false + missing dir → 404', async () => {
    const { app, fsToken } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: 'missing/deep/file.txt', content: 'x', parents: false });
    expect(res.status).toBe(404);
  });

  it('invariant 9: quota exceeded → 400 quota_exceeded', async () => {
    const { app, fsToken } = await setup({ cpu: 1, memMb: 512, diskMb: 1 });
    const big = 'a'.repeat(2 * 1024 * 1024); // 2 MB > 1 MB quota
    const res = await request(app)
      .post('/v1/workspaces/ws-files/files')
      .set('Authorization', `Bearer ${fsToken}`)
      .send({ path: 'big.txt', content: big });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('quota_exceeded');
  });
});