import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

describe('tokens', () => {
  it('POST /v1/tokens: admin → 201 with plaintext', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app)
      .post('/v1/tokens')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'ci', scopes: ['exec'] });
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^aiwb_/);
    expect(res.body.id).toMatch(/^tok_/);
    expect(res.body.scopes).toEqual(['exec']);
  });

  it('POST /v1/tokens: non-admin → 403', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: exec } = mintToken(store, ['exec']);
    const res = await request(app)
      .post('/v1/tokens')
      .set('Authorization', `Bearer ${exec}`)
      .send({ name: 'ci', scopes: ['exec'] });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('GET /v1/tokens lists tokens without plaintext', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app).get('/v1/tokens').set('Authorization', `Bearer ${admin}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.tokens)).toBe(true);
    for (const t of res.body.tokens) {
      expect(t).not.toHaveProperty('token');
      expect(t).not.toHaveProperty('hash');
    }
  });

  it('token create → verify → revoke roundtrip', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);

    const created = await request(app)
      .post('/v1/tokens')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'roundtrip', scopes: ['exec'] });
    expect(created.status).toBe(201);
    const { id, token } = created.body;

    // verify: token works
    const ok = await request(app).get('/v1/status').set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);

    // revoke
    const revoked = await request(app)
      .delete(`/v1/tokens/${id}`)
      .set('Authorization', `Bearer ${admin}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.ok).toBe(true);

    // verify: token no longer works
    const after = await request(app).get('/v1/status').set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(401);
  });

  it('DELETE /v1/tokens/{id} unknown → 404', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app)
      .delete('/v1/tokens/tok_missing')
      .set('Authorization', `Bearer ${admin}`);
    expect(res.status).toBe(404);
  });
});