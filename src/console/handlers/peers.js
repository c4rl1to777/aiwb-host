import { renderPage, escapeHtml } from '../layout.js';
import { readSessionFromRequest } from '../session.js';
import { PeerStore } from '../../peer-store.js';

function requireSession(req, res) {
  const session = readSessionFromRequest(req);
  if (!session) {
    res.redirect(302, '/admin/login');
    return null;
  }
  return session;
}

function peerStoreOf(store) {
  if (!store.peerStore) {
    store.peerStore = new PeerStore(store.workRoot);
  }
  return store.peerStore;
}

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toISOString().replace('T', ' ').slice(0, 19);
  } catch {
    return String(iso);
  }
}

function capsCell(list) {
  if (!Array.isArray(list) || list.length === 0) return '<span class="muted">—</span>';
  return list.map((c) => `<code>${escapeHtml(c)}</code>`).join(' ');
}

function renderPendingTable(peers) {
  if (peers.length === 0) {
    return '<p class="muted">No pending peer registrations.</p>';
  }
  const rows = peers.map((p) => `
    <tr>
      <td><code>${escapeHtml(p.id)}</code></td>
      <td>${escapeHtml(p.displayName || '—')}</td>
      <td>${escapeHtml(p.url || '—')}</td>
      <td>${capsCell(p.capabilitiesRequested)}</td>
      <td>${fmtTime(p.createdAt)}</td>
      <td>
        <form method="post" action="/admin/peers/${escapeHtml(p.id)}/accept" style="display:inline-flex;flex-direction:row;gap:0.4rem;align-items:center;max-width:none">
          <input type="text" name="acceptedCapabilities" value="${escapeHtml((p.capabilitiesRequested || []).join(','))}" placeholder="exec,fs:read" style="padding:0.3rem;font-size:0.9rem">
          <button type="submit">Accept</button>
        </form>
        <form method="post" action="/admin/peers/${escapeHtml(p.id)}/reject" style="display:inline;max-width:none">
          <button type="submit">Reject</button>
        </form>
      </td>
    </tr>`).join('');
  return `<table>
    <thead><tr><th>Peer</th><th>Name</th><th>URL</th><th>Requested</th><th>Created</th><th>Actions</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderAcceptedTable(peers) {
  if (peers.length === 0) {
    return '<p class="muted">No accepted peers.</p>';
  }
  const rows = peers.map((p) => `
    <tr>
      <td><code>${escapeHtml(p.id)}</code></td>
      <td>${escapeHtml(p.displayName || '—')}</td>
      <td>${escapeHtml(p.url || '—')}</td>
      <td>${capsCell(p.capabilitiesAccepted)}</td>
      <td>${fmtTime(p.acceptedAt)}</td>
      <td>
        <form method="post" action="/admin/peers/${escapeHtml(p.id)}/revoke" style="display:inline;max-width:none">
          <button type="submit">Revoke</button>
        </form>
      </td>
    </tr>`).join('');
  return `<table>
    <thead><tr><th>Peer</th><th>Name</th><th>URL</th><th>Accepted</th><th>Accepted at</th><th>Actions</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderInvitationsTable(invitations) {
  if (invitations.length === 0) {
    return '<p class="muted">No invitations yet.</p>';
  }
  const now = Date.now();
  const rows = invitations.map((inv) => {
    const expired = new Date(inv.expiresAt).getTime() <= now;
    const consumed = inv.consumedBy !== null;
    const state = consumed ? 'consumed' : expired ? 'expired' : 'open';
    return `
    <tr>
      <td><code>${escapeHtml(inv.id)}</code></td>
      <td>${escapeHtml(inv.displayName || '—')}</td>
      <td>${capsCell(inv.offeredCapabilities)}</td>
      <td>${fmtTime(inv.expiresAt)}</td>
      <td>${escapeHtml(state)}</td>
    </tr>`;
  }).join('');
  return `<table>
    <thead><tr><th>Invitation</th><th>Name</th><th>Offered</th><th>Expires</th><th>State</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderInviteForm() {
  return `<div class="card">
    <h2>Create invitation</h2>
    <form method="post" action="/admin/peers/invite">
      <label>Display name <input type="text" name="displayName" placeholder="Bob's workbench"></label>
      <label>Offered capabilities <input type="text" name="offeredCapabilities" value="exec,fs:read" placeholder="exec,fs:read"></label>
      <label>TTL (seconds) <input type="number" name="ttlSec" value="900" min="1"></label>
      <button type="submit">Create invitation</button>
    </form>
  </div>`;
}

function renderSecretBanner(secret, invitationId) {
  if (!secret) return '';
  return `<div class="card">
    <h2>Invitation created</h2>
    <p>Share this secret out-of-band. It is shown <strong>once</strong>.</p>
    <p>Invitation id: <code>${escapeHtml(invitationId)}</code></p>
    <p>Secret: <code>${escapeHtml(secret)}</code></p>
  </div>`;
}

export function makePeersHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const ps = peerStoreOf(store);
    const peers = ps.listPeers();
    const invitations = ps.listInvitations();
    const pending = peers.filter((p) => p.status === 'pending');
    const accepted = peers.filter((p) => p.status === 'accepted');
    const body = `<h1>Peers</h1>
${renderInviteForm()}
<h2>Pending registrations</h2>
${renderPendingTable(pending)}
<h2>Accepted peers</h2>
${renderAcceptedTable(accepted)}
<h2>Invitations</h2>
${renderInvitationsTable(invitations)}`;
    res.status(200).type('html').send(renderPage({
      title: 'Peers',
      body,
      showLogout: true,
    }));
  };
}

export function makePeersInviteHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const ps = peerStoreOf(store);
    const offered = String(req.body?.offeredCapabilities || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ttlSec = Number.parseInt(req.body?.ttlSec, 10);
    const { record, secret } = ps.createInvitation({
      displayName: req.body?.displayName || null,
      offeredCapabilities: offered,
      ttlSec: Number.isFinite(ttlSec) && ttlSec > 0 ? ttlSec : 900,
    });
    const peers = ps.listPeers();
    const invitations = ps.listInvitations();
    const pending = peers.filter((p) => p.status === 'pending');
    const accepted = peers.filter((p) => p.status === 'accepted');
    const body = `<h1>Peers</h1>
${renderSecretBanner(secret, record.id)}
${renderInviteForm()}
<h2>Pending registrations</h2>
${renderPendingTable(pending)}
<h2>Accepted peers</h2>
${renderAcceptedTable(accepted)}
<h2>Invitations</h2>
${renderInvitationsTable(invitations)}`;
    res.status(200).type('html').send(renderPage({
      title: 'Peers',
      body,
      showLogout: true,
    }));
  };
}

export function makePeersAcceptHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const ps = peerStoreOf(store);
    const peerId = req.params.peerId;
    const peer = ps.findPeer(peerId);
    if (!peer || peer.status !== 'pending') {
      return res.redirect(302, '/admin/peers');
    }
    const accepted = String(req.body?.acceptedCapabilities || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const requested = new Set(peer.capabilitiesRequested || []);
    const filtered = accepted.filter((c) => requested.has(c));
    const { record: tokenRecord, plaintext } = store.createToken({
      name: `peer:${peerId}`,
      scopes: filtered,
    });
    ps.updatePeer(peerId, {
      status: 'accepted',
      tokenId: tokenRecord.id,
      acceptedAt: new Date().toISOString(),
      capabilitiesAccepted: filtered,
    });
    ps.setPendingToken(peerId, plaintext);
    res.redirect(302, '/admin/peers');
  };
}

export function makePeersRejectHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const ps = peerStoreOf(store);
    const peerId = req.params.peerId;
    const peer = ps.findPeer(peerId);
    if (peer && peer.status === 'pending') {
      ps.updatePeer(peerId, { status: 'rejected' });
    }
    res.redirect(302, '/admin/peers');
  };
}

export function makePeersRevokeHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const ps = peerStoreOf(store);
    const peerId = req.params.peerId;
    const peer = ps.findPeer(peerId);
    if (peer) {
      if (peer.tokenId) store.revokeToken(peer.tokenId);
      ps.updatePeer(peerId, { status: 'revoked' });
    }
    res.redirect(302, '/admin/peers');
  };
}