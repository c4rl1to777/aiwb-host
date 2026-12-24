import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

describe('workspaces', () => {
  it('POST /v1/workspaces: 201 on success', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'ws-one', quota: { cpu: 2, memMb: 1024, diskMb: 2048 }, labels: { env: 'test' } });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('ws-one');
    expect(res.body.quota).toEqual({ cpu: 2, memMb: 1024, diskMb: 2048 });
    expect(res.body.labels).toEqual({ env: 'test' });
  });

  it('POST /v1/workspaces: 409 on duplicate id', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'ws-dup' });
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'ws-dup' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('conflict');
  });

  it('POST /v1/workspaces: 400 on invalid id', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'no spaces!' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('bad_request');
  });

  it('exec-scoped token cannot create workspace (403)', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: exec } = mintToken(store, ['exec']);
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${exec}`)
      .send({ id: 'ws-nope' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('workspace-create scope can create workspace', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: wc } = mintToken(store, ['workspace-create']);
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${wc}`)
      .send({ id: 'ws-wc' });
    expect(res.status).toBe(201);
  });

  it('workspace-create-only token (no admin) can create workspace → 201', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: wc } = mintToken(store, ['workspace-create']);
    const res = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${wc}`)
      .send({ id: 'ws-wc-only' });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('ws-wc-only');
  });

  it('GET /v1/workspaces filtered by workspace:<id> scope', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-a' });
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-b' });

    const { plaintext: scoped } = mintToken(store, ['exec', 'workspace:ws-a']);
    const res = await request(app).get('/v1/workspaces').set('Authorization', `Bearer ${scoped}`);
    expect(res.status).toBe(200);
    expect(res.body.workspaces.map((w) => w.id)).toEqual(['ws-a']);
  });

  it('GET /v1/workspaces/{id} out-of-scope returns 404', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-secret' });

    const { plaintext: scoped } = mintToken(store, ['exec', 'workspace:ws-other']);
    const res = await request(app).get('/v1/workspaces/ws-secret').set('Authorization', `Bearer ${scoped}`);
    expect(res.status).toBe(404);
  });

  it('DELETE /v1/workspaces/{id}: 200; second delete → 404', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-del' });

    const first = await request(app).delete('/v1/workspaces/ws-del').set('Authorization', `Bearer ${admin}`);
    expect(first.status).toBe(200);
    expect(first.body.ok).toBe(true);

    const second = await request(app).delete('/v1/workspaces/ws-del').set('Authorization', `Bearer ${admin}`);
    expect(second.status).toBe(404);
  });

  it('DELETE /v1/workspaces/{id} out-of-scope returns 404', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-x' });

    const { plaintext: scoped } = mintToken(store, ['exec', 'workspace:ws-y']);
    const res = await request(app).delete('/v1/workspaces/ws-x').set('Authorization', `Bearer ${scoped}`);
    expect(res.status).toBe(404);
  });
});