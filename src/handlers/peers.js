import { isAdmin } from '../auth.js';
import { PeerStore, timingSafeEqualHex } from '../peer-store.js';
import { sha256hex } from '../store.js';

function peerStoreOf(store) {
  if (!store.peerStore) {
    store.peerStore = new PeerStore(store.workRoot);
  }
  return store.peerStore;
}

function publicPeer(p) {
  return {
    id: p.id,
    direction: p.direction,
    status: p.status,
    displayName: p.displayName,
    url: p.url,
    capabilitiesRequested: p.capabilitiesRequested,
    capabilitiesAccepted: p.capabilitiesAccepted,
    createdAt: p.createdAt,
    acceptedAt: p.acceptedAt,
    lastSeenAt: p.lastSeenAt,
  };
}

function isSubset(sub, sup) {
  if (!Array.isArray(sub)) return true;
  const set = new Set(Array.isArray(sup) ? sup : []);
  return sub.every((c) => set.has(c));
}

function registerUrlFor(store) {
  let cfg = {};
  try {
    if (typeof store.readConfig === 'function') cfg = store.readConfig() || {};
    else if (typeof store.config === 'function') cfg = store.config() || {};
  } catch { cfg = {}; }
  const rawBind = cfg.bind;
  const bind = (rawBind && rawBind !== '0.0.0.0') ? rawBind : '127.0.0.1';
  const port = Number.isFinite(Number(cfg.port)) && Number(cfg.port) > 0 ? Number(cfg.port) : 7777;
  return `http://${bind}:${port}/v1/peers/register`;
}

// ── 1. POST /v1/peers/invitations ──────────────────────────────────
export function makeCreateInvitationHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const body = req.body || {};
    const offered = Array.isArray(body.offeredCapabilities) ? body.offeredCapabilities.map(String) : [];
    const ps = peerStoreOf(store);
    const { record, secret } = ps.createInvitation({
      displayName: body.displayName,
      offeredCapabilities: offered,
      ttlSec: body.ttlSec,
    });
    req.auditSummary = {
      argsSummary: `inv=${record.id} caps=${offered.join(',')}`,
      resultSummary: 'created',
    };
    res.status(201).json({
      id: record.id,
      secret,
      url: registerUrlFor(store),
      expiresAt: record.expiresAt,
      offeredCapabilities: record.offeredCapabilities,
    });
  };
}

// ── 2. POST /v1/peers/register (unauthed) ──────────────────────────
export function makeRegisterPeerHandler(store) {
  return (req, res) => {
    const body = req.body || {};
    const { invitationId, secret, displayName, url, capabilitiesRequested } = body;
    if (typeof invitationId !== 'string' || typeof secret !== 'string') {
      return res.status(400).json({ error: 'bad_request', detail: 'invitationId and secret are required' });
    }
    const ps = peerStoreOf(store);
    const inv = ps.findInvitation(invitationId);
    const check = ps.validateInvitationSecret(inv, secret);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error, detail: 'Invalid invitation or secret' });
    }
    if (inv.consumedBy !== null) {
      return res.status(403).json({ error: 'invitation_consumed', detail: 'Invitation already used' });
    }
    if (new Date(inv.expiresAt).getTime() <= Date.now()) {
      return res.status(403).json({ error: 'invitation_expired', detail: 'Invitation has expired' });
    }
    const requested = Array.isArray(capabilitiesRequested) ? capabilitiesRequested.map(String) : [];
    if (!isSubset(requested, inv.offeredCapabilities)) {
      return res.status(400).json({
        error: 'bad_request',
        detail: 'capabilitiesRequested must be a subset of offeredCapabilities',
      });
    }
    const peer = ps.createPeer({
      displayName,
      url,
      capabilitiesRequested: requested,
      invitationId,
    });
    ps.markInvitationConsumed(invitationId, peer.id);
    req.auditSource = 'peer';
    req.auditSummary = {
      argsSummary: `peer=${peer.id} inv=${invitationId}`,
      resultSummary: 'pending',
    };
    res.status(201).json({ peerId: peer.id, status: 'pending' });
  };
}

// ── 3. GET /v1/peer-registrations/{peerId} (unauthed) ──────────────
export function makePollRegistrationHandler(store) {
  return (req, res) => {
    const { peerId } = req.params;
    const invitationId = req.query.invitationId;
    const secret = req.query.secret;
    if (typeof invitationId !== 'string' || typeof secret !== 'string') {
      return res.status(400).json({ error: 'bad_request', detail: 'invitationId and secret are required' });
    }
    const ps = peerStoreOf(store);
    const inv = ps.findInvitation(invitationId);
    const check = ps.validateInvitationSecret(inv, secret);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error, detail: 'Invalid invitation or secret' });
    }
    if (inv.consumedBy !== peerId) {
      return res.status(403).json({ error: 'invalid_secret', detail: 'Invitation does not belong to this peer' });
    }
    const peer = ps.findPeer(peerId);
    if (!peer) {
      return res.status(404).json({ error: 'not_found', detail: `Peer not found: ${peerId}` });
    }
    if (peer.status === 'accepted') {
      const token = ps.takePendingToken(peerId);
      if (token) {
        return res.status(200).json({ status: 'accepted', token });
      }
      return res.status(200).json({ status: 'accepted' });
    }
    return res.status(200).json({ status: peer.status });
  };
}

// ── 4. POST /v1/peers/{peerId}/accept ──────────────────────────────
export function makeAcceptPeerHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const { peerId } = req.params;
    const ps = peerStoreOf(store);
    const peer = ps.findPeer(peerId);
    if (!peer) {
      return res.status(404).json({ error: 'not_found', detail: `Peer not found: ${peerId}` });
    }
    if (peer.status !== 'pending') {
      return res.status(409).json({ error: 'conflict', detail: `Peer is not pending (status=${peer.status})` });
    }
    const body = req.body || {};
    const accepted = Array.isArray(body.acceptedCapabilities)
      ? body.acceptedCapabilities.map(String)
      : [];
    // Lenient: acceptedCapabilities must be a subset of what the peer requested.
    if (!isSubset(accepted, peer.capabilitiesRequested)) {
      return res.status(400).json({
        error: 'bad_request',
        detail: 'acceptedCapabilities must be a subset of capabilitiesRequested',
      });
    }
    const { record: tokenRecord, plaintext } = store.createToken({
      name: `peer:${peerId}`,
      scopes: accepted,
    });
    ps.updatePeer(peerId, {
      status: 'accepted',
      tokenId: tokenRecord.id,
      acceptedAt: new Date().toISOString(),
      capabilitiesAccepted: accepted,
    });
    ps.setPendingToken(peerId, plaintext);
    req.auditSummary = {
      argsSummary: `peer=${peerId} caps=${accepted.join(',')}`,
      resultSummary: 'accepted',
    };
    res.status(200).json({ ok: true, tokenForPeer: plaintext });
  };
}

// ── 5. POST /v1/peers/{peerId}/reject ──────────────────────────────
export function makeRejectPeerHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const { peerId } = req.params;
    const ps = peerStoreOf(store);
    const peer = ps.findPeer(peerId);
    if (!peer) {
      return res.status(404).json({ error: 'not_found', detail: `Peer not found: ${peerId}` });
    }
    if (peer.status !== 'pending') {
      return res.status(409).json({ error: 'conflict', detail: `Peer is not pending (status=${peer.status})` });
    }
    ps.updatePeer(peerId, { status: 'rejected' });
    req.auditSummary = { argsSummary: `peer=${peerId}`, resultSummary: 'rejected' };
    res.status(200).json({ ok: true });
  };
}

// ── 6. DELETE /v1/peers/{peerId} ───────────────────────────────────
export function makeRevokePeerHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const { peerId } = req.params;
    const ps = peerStoreOf(store);
    const peer = ps.findPeer(peerId);
    if (!peer) {
      return res.status(404).json({ error: 'not_found', detail: `Peer not found: ${peerId}` });
    }
    if (peer.tokenId) {
      store.revokeToken(peer.tokenId);
    }
    ps.updatePeer(peerId, { status: 'revoked' });
    req.auditSummary = { argsSummary: `peer=${peerId}`, resultSummary: 'revoked' };
    res.status(200).json({ ok: true });
  };
}

// ── 7. GET /v1/peers ───────────────────────────────────────────────
export function makeListPeersHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const ps = peerStoreOf(store);
    res.status(200).json({ peers: ps.listPeers().map(publicPeer) });
  };
}