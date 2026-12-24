import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

describe('peer invitations', () => {
  it('POST /v1/peers/invitations requires admin → 403 with exec token', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: exec } = mintToken(store, ['exec']);
    const res = await request(app)
      .post('/v1/peers/invitations')
      .set('Authorization', `Bearer ${exec}`)
      .send({ offeredCapabilities: ['exec'] });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('POST /v1/peers/invitations → 201 with {id, secret, url, expiresAt, offeredCapabilities}', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const res = await request(app)
      .post('/v1/peers/invitations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ displayName: 'Bob', offeredCapabilities: ['exec', 'fs:read'] });
    expect(res.status).toBe(201);
    expect(res.body.id).toMatch(/^inv_/);
    expect(typeof res.body.secret).toBe('string');
    expect(res.body.secret.length).toBeGreaterThan(10);
    expect(res.body.url).toContain('/v1/peers/register');
    expect(typeof res.body.expiresAt).toBe('string');
    expect(res.body.offeredCapabilities).toEqual(['exec', 'fs:read']);
  });

  it('secret is not retrievable after creation (GET /v1/peers does not include it)', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await request(app)
      .post('/v1/peers/invitations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ offeredCapabilities: ['exec'] });
    const list = await request(app).get('/v1/peers').set('Authorization', `Bearer ${admin}`);
    expect(list.status).toBe(200);
    const serialized = JSON.stringify(list.body);
    expect(serialized).not.toContain(inv.body.secret);
  });

  it('expiry set correctly (expiresAt = createdAt + ttlSec)', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const before = Date.now();
    const res = await request(app)
      .post('/v1/peers/invitations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ offeredCapabilities: ['exec'], ttlSec: 60 });
    expect(res.status).toBe(201);
    const expiresMs = new Date(res.body.expiresAt).getTime();
    expect(expiresMs).toBeGreaterThanOrEqual(before + 60 * 1000 - 1000);
    expect(expiresMs).toBeLessThanOrEqual(Date.now() + 60 * 1000 + 1000);
  });
});