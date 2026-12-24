import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';

async function invite(app, admin, offered = ['exec', 'fs:read'], ttlSec = 900) {
  const res = await request(app)
    .post('/v1/peers/invitations')
    .set('Authorization', `Bearer ${admin}`)
    .send({ offeredCapabilities: offered, ttlSec });
  return res.body;
}

describe('peer registration', () => {
  it('POST /v1/peers/register with valid invitation → 201 pending', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const res = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    expect(res.status).toBe(201);
    expect(res.body.peerId).toMatch(/^peer_/);
    expect(res.body.status).toBe('pending');
  });

  it('re-use invitation → 403 (invitation already consumed)', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const body = {
      invitationId: inv.id,
      secret: inv.secret,
      displayName: 'Carlos',
      url: 'https://carlos.example.com',
      capabilitiesRequested: ['exec'],
    };
    const first = await request(app).post('/v1/peers/register').send(body);
    expect(first.status).toBe(201);
    const second = await request(app).post('/v1/peers/register').send(body);
    expect(second.status).toBe(403);
  });

  it('wrong secret → 403', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const res = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: 'not-the-secret',
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    expect(res.status).toBe(403);
  });

  it('expired invitation → 403', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec'], 1);
    // Force expiry by rewriting the stored invitation.
    const ps = store.peerStore;
    const data = ps._read();
    const rec = data.invitations.find((i) => i.id === inv.id);
    rec.expiresAt = new Date(Date.now() - 1000).toISOString();
    ps._write(data);
    const res = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('invitation_expired');
  });

  it('capabilitiesRequested not subset of offered → 400', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec']);
    const res = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec', 'serve'],
      });
    expect(res.status).toBe(400);
  });

  it('poll before accept → 200 {status: "pending"}', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    const poll = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    expect(poll.status).toBe(200);
    expect(poll.body.status).toBe('pending');
    expect(poll.body.token).toBeUndefined();
  });

  it('accept → 200 {ok, tokenForPeer}', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    const acc = await request(app)
      .post(`/v1/peers/${reg.body.peerId}/accept`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ acceptedCapabilities: ['exec'] });
    expect(acc.status).toBe(200);
    expect(acc.body.ok).toBe(true);
    expect(acc.body.tokenForPeer).toMatch(/^aiwb_/);
  });

  it('poll after accept → 200 {status: "accepted", token: "aiwb_..."}', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    await request(app)
      .post(`/v1/peers/${reg.body.peerId}/accept`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ acceptedCapabilities: ['exec'] });
    const poll = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    expect(poll.status).toBe(200);
    expect(poll.body.status).toBe('accepted');
    expect(poll.body.token).toMatch(/^aiwb_/);
  });

  it('second poll → 200 {status: "accepted"} (no token, cleared)', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    await request(app)
      .post(`/v1/peers/${reg.body.peerId}/accept`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ acceptedCapabilities: ['exec'] });
    const first = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    expect(first.body.token).toMatch(/^aiwb_/);
    const second = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    expect(second.status).toBe(200);
    expect(second.body.status).toBe('accepted');
    expect(second.body.token).toBeUndefined();
  });

  it('reject → peer status "rejected"; poll → {status: "rejected"}', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    const rej = await request(app)
      .post(`/v1/peers/${reg.body.peerId}/reject`)
      .set('Authorization', `Bearer ${admin}`);
    expect(rej.status).toBe(200);
    const poll = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    expect(poll.status).toBe(200);
    expect(poll.body.status).toBe('rejected');
    expect(poll.body.token).toBeUndefined();
  });

  it('revoke → peer token returns 401 on /v1/workspaces', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin);
    const reg = await request(app)
      .post('/v1/peers/register')
      .send({
        invitationId: inv.id,
        secret: inv.secret,
        displayName: 'Carlos',
        url: 'https://carlos.example.com',
        capabilitiesRequested: ['exec'],
      });
    await request(app)
      .post(`/v1/peers/${reg.body.peerId}/accept`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ acceptedCapabilities: ['exec'] });
    const poll = await request(app)
      .get(`/v1/peer-registrations/${reg.body.peerId}`)
      .query({ invitationId: inv.id, secret: inv.secret });
    const peerToken = poll.body.token;
    expect(peerToken).toMatch(/^aiwb_/);

    const before = await request(app).get('/v1/workspaces').set('Authorization', `Bearer ${peerToken}`);
    expect(before.status).toBe(200);

    const del = await request(app)
      .delete(`/v1/peers/${reg.body.peerId}`)
      .set('Authorization', `Bearer ${admin}`);
    expect(del.status).toBe(200);

    const after = await request(app).get('/v1/workspaces').set('Authorization', `Bearer ${peerToken}`);
    expect(after.status).toBe(401);
  });

  it('GET /v1/peers requires admin', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: exec } = mintToken(store, ['exec']);
    const res = await request(app).get('/v1/peers').set('Authorization', `Bearer ${exec}`);
    expect(res.status).toBe(403);
  });
});