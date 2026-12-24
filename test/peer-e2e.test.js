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

async function register(app, inv, requested = ['exec']) {
  return request(app)
    .post('/v1/peers/register')
    .send({
      invitationId: inv.id,
      secret: inv.secret,
      displayName: 'Carlos',
      url: 'https://carlos.example.com',
      capabilitiesRequested: requested,
    });
}

async function accept(app, admin, peerId, caps = ['exec']) {
  return request(app)
    .post(`/v1/peers/${peerId}/accept`)
    .set('Authorization', `Bearer ${admin}`)
    .send({ acceptedCapabilities: caps });
}

async function poll(app, peerId, inv) {
  return request(app)
    .get(`/v1/peer-registrations/${peerId}`)
    .query({ invitationId: inv.id, secret: inv.secret });
}

describe('peer federation E2E', () => {
  it('full lifecycle: invite → register → accept → poll → exec on host', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);

    // Host creates a workspace the peer will exec in.
    const ws = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'ws_peer_e2e' });
    expect(ws.status).toBe(201);

    // 1. Invite
    const inv = await invite(app, admin, ['exec', 'fs:read']);
    expect(inv.id).toMatch(/^inv_/);
    expect(inv.secret).toBeTruthy();

    // 2. Register (unauthed)
    const reg = await register(app, inv, ['exec']);
    expect(reg.status).toBe(201);
    const peerId = reg.body.peerId;
    expect(peerId).toMatch(/^peer_/);

    // 3. Poll before accept
    const p1 = await poll(app, peerId, inv);
    expect(p1.status).toBe(200);
    expect(p1.body.status).toBe('pending');
    expect(p1.body.token).toBeUndefined();

    // 4. Accept
    const acc = await accept(app, admin, peerId, ['exec']);
    expect(acc.status).toBe(200);
    expect(acc.body.tokenForPeer).toMatch(/^aiwb_/);

    // 5. Poll after accept → token delivered once
    const p2 = await poll(app, peerId, inv);
    expect(p2.status).toBe(200);
    expect(p2.body.status).toBe('accepted');
    const peerToken = p2.body.token;
    expect(peerToken).toMatch(/^aiwb_/);

    // 6. Second poll → no token
    const p3 = await poll(app, peerId, inv);
    expect(p3.status).toBe(200);
    expect(p3.body.status).toBe('accepted');
    expect(p3.body.token).toBeUndefined();

    // 7. Peer uses its token to exec on the host
    const exec = await request(app)
      .post('/v1/workspaces/ws_peer_e2e/exec')
      .set('Authorization', `Bearer ${peerToken}`)
      .send({ command: 'echo', args: ['hello-from-peer'] });
    expect(exec.status).toBe(200);
    expect(exec.body.exitCode).toBe(0);
    expect(exec.body.stdout).toContain('hello-from-peer');

    // 8. Peer can list workspaces
    const list = await request(app)
      .get('/v1/workspaces')
      .set('Authorization', `Bearer ${peerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.workspaces.some((w) => w.id === 'ws_peer_e2e')).toBe(true);

    // 9. Revoke → peer token immediately 401
    const del = await request(app)
      .delete(`/v1/peers/${peerId}`)
      .set('Authorization', `Bearer ${admin}`);
    expect(del.status).toBe(200);

    const after = await request(app)
      .get('/v1/workspaces')
      .set('Authorization', `Bearer ${peerToken}`);
    expect(after.status).toBe(401);
  });

  it('peer token is scoped to accepted capabilities only', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec', 'fs:read']);
    const reg = await register(app, inv, ['exec', 'fs:read']);
    const peerId = reg.body.peerId;

    // Accept only exec, not fs:read.
    await accept(app, admin, peerId, ['exec']);
    const p = await poll(app, peerId, inv);
    const peerToken = p.body.token;

    // exec works
    const ws = await request(app)
      .post('/v1/workspaces')
      .set('Authorization', `Bearer ${admin}`)
      .send({ id: 'ws_scope_test' });
    expect(ws.status).toBe(201);

    const exec = await request(app)
      .post('/v1/workspaces/ws_scope_test/exec')
      .set('Authorization', `Bearer ${peerToken}`)
      .send({ command: 'echo', args: ['ok'] });
    expect(exec.status).toBe(200);

    // fs:read was not granted → 403
    const read = await request(app)
      .get('/v1/workspaces/ws_scope_test/files')
      .query({ path: 'nope.txt' })
      .set('Authorization', `Bearer ${peerToken}`);
    expect(read.status).toBe(403);
  });

  it('rejected peer never receives a token', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec']);
    const reg = await register(app, inv, ['exec']);
    const peerId = reg.body.peerId;

    const rej = await request(app)
      .post(`/v1/peers/${peerId}/reject`)
      .set('Authorization', `Bearer ${admin}`);
    expect(rej.status).toBe(200);

    const p = await poll(app, peerId, inv);
    expect(p.status).toBe(200);
    expect(p.body.status).toBe('rejected');
    expect(p.body.token).toBeUndefined();
  });

  it('peer token plaintext is never persisted to peers.json or tokens.json', async () => {
    const { app, store, workRoot } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec']);
    const reg = await register(app, inv, ['exec']);
    const peerId = reg.body.peerId;
    await accept(app, admin, peerId, ['exec']);
    const p = await poll(app, peerId, inv);
    const peerToken = p.body.token;
    expect(peerToken).toMatch(/^aiwb_/);

    const fs = await import('node:fs');
    const path = await import('node:path');
    const peersRaw = fs.readFileSync(path.join(workRoot, 'peers.json'), 'utf8');
    const tokensRaw = fs.readFileSync(path.join(workRoot, 'tokens.json'), 'utf8');
    expect(peersRaw).not.toContain(peerToken);
    expect(tokensRaw).not.toContain(peerToken);
  });

  it('console peers page renders pending/accepted/invitations tables', async () => {
    const { app, store } = makeTestApp();
    const { plaintext: admin } = mintToken(store, ['admin']);
    const inv = await invite(app, admin, ['exec']);
    const reg = await register(app, inv, ['exec']);
    const peerId = reg.body.peerId;

    // Log in to the console via setup + login.
    const setup = await request(app)
      .post('/admin/setup')
      .type('form')
      .send({ password: 'hunter2hunter2' });
    expect([200, 302]).toContain(setup.status);

    const login = await request(app)
      .post('/admin/login')
      .type('form')
      .send({ password: 'hunter2hunter2' });
    expect([200, 302]).toContain(login.status);
    const cookie = login.headers['set-cookie'];
    expect(cookie).toBeTruthy();

    const page = await request(app)
      .get('/admin/peers')
      .set('Cookie', cookie);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Pending registrations');
    expect(page.text).toContain('Accepted peers');
    expect(page.text).toContain('Invitations');
    expect(page.text).toContain(peerId);
    expect(page.text).toContain(inv.id);
  });
});