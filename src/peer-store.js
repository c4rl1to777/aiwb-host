import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha256hex } from './store.js';

export function generateInvitationId() {
  return 'inv_' + crypto.randomBytes(8).toString('hex');
}

export function generatePeerId() {
  return 'peer_' + crypto.randomBytes(8).toString('hex');
}

export function generateInvitationSecret() {
  return crypto.randomBytes(24).toString('base64url');
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Constant-time comparison of two hex strings of equal length.
 * Returns false if lengths differ (timingSafeEqual throws on length mismatch).
 */
export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export class PeerStore {
  constructor(workRoot) {
    this.workRoot = workRoot;
    this.peersFile = path.join(workRoot, 'peers.json');
    // Transient: peerId -> plaintext token. Never persisted.
    this.pendingTokenDelivery = new Map();
  }

  _read() {
    const data = readJson(this.peersFile, null);
    if (!data || typeof data !== 'object') {
      return { invitations: [], peers: [] };
    }
    if (!Array.isArray(data.invitations)) data.invitations = [];
    if (!Array.isArray(data.peers)) data.peers = [];
    return data;
  }

  _write(data) {
    writeJsonAtomic(this.peersFile, data);
  }

  // ── invitations ──────────────────────────────────────────────────
  listInvitations() {
    return this._read().invitations;
  }

  findInvitation(id) {
    return this._read().invitations.find((i) => i.id === id) || null;
  }

  createInvitation({ displayName, offeredCapabilities, ttlSec }) {
    const id = generateInvitationId();
    const secret = generateInvitationSecret();
    const now = Date.now();
    const ttl = Number.isFinite(ttlSec) && ttlSec > 0 ? ttlSec : 900;
    const record = {
      id,
      secretHash: sha256hex(secret),
      displayName: displayName || null,
      offeredCapabilities: Array.isArray(offeredCapabilities) ? offeredCapabilities.slice() : [],
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttl * 1000).toISOString(),
      consumedBy: null,
    };
    const data = this._read();
    data.invitations.push(record);
    this._write(data);
    return { record, secret };
  }

  /**
   * Validate an invitation secret against a stored invitation.
   * Returns { ok: true } or { ok: false, error, status }.
   */
  validateInvitationSecret(invitation, secret) {
    if (!invitation) {
      return { ok: false, status: 403, error: 'invitation_not_found' };
    }
    if (typeof secret !== 'string' || secret.length === 0) {
      return { ok: false, status: 403, error: 'invalid_secret' };
    }
    const hash = sha256hex(secret);
    if (!timingSafeEqualHex(hash, invitation.secretHash)) {
      return { ok: false, status: 403, error: 'invalid_secret' };
    }
    return { ok: true };
  }

  markInvitationConsumed(invitationId, peerId) {
    const data = this._read();
    const inv = data.invitations.find((i) => i.id === invitationId);
    if (!inv) return false;
    inv.consumedBy = peerId;
    this._write(data);
    return true;
  }

  // ── peers ────────────────────────────────────────────────────────
  listPeers() {
    return this._read().peers;
  }

  findPeer(id) {
    return this._read().peers.find((p) => p.id === id) || null;
  }

  createPeer({ displayName, url, capabilitiesRequested, invitationId }) {
    const id = generatePeerId();
    const record = {
      id,
      direction: 'inbound',
      status: 'pending',
      displayName: displayName || null,
      url: url || null,
      capabilitiesRequested: Array.isArray(capabilitiesRequested) ? capabilitiesRequested.slice() : [],
      capabilitiesAccepted: [],
      tokenId: null,
      invitationId: invitationId || null,
      createdAt: new Date().toISOString(),
      acceptedAt: null,
      lastSeenAt: null,
    };
    const data = this._read();
    data.peers.push(record);
    this._write(data);
    return record;
  }

  updatePeer(id, patch) {
    const data = this._read();
    const idx = data.peers.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    data.peers[idx] = { ...data.peers[idx], ...patch };
    this._write(data);
    return data.peers[idx];
  }

  // ── transient token delivery ─────────────────────────────────────
  setPendingToken(peerId, plaintext) {
    this.pendingTokenDelivery.set(peerId, plaintext);
  }

  takePendingToken(peerId) {
    const v = this.pendingTokenDelivery.get(peerId);
    if (v !== undefined) this.pendingTokenDelivery.delete(peerId);
    return v === undefined ? null : v;
  }
}