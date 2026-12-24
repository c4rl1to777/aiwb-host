import { isAdmin } from '../auth.js';

function publicToken(t) {
  return {
    id: t.id,
    name: t.name,
    scopes: t.scopes,
    createdAt: t.createdAt,
  };
}

export function makeListTokensHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const tokens = store.listTokens().map(publicToken);
    res.status(200).json({ tokens });
  };
}

export function makeCreateTokenHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const body = req.body || {};
    if (!Array.isArray(body.scopes)) {
      return res.status(400).json({ error: 'bad_request', detail: 'scopes must be an array' });
    }
    const { record, plaintext } = store.createToken({
      name: body.name,
      scopes: body.scopes,
    });
    res.status(201).json({ ...publicToken(record), token: plaintext });
  };
}

export function makeRevokeTokenHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const { tokenId } = req.params;
    const ok = store.revokeToken(tokenId);
    if (!ok) {
      return res.status(404).json({ error: 'not_found', detail: `Token not found: ${tokenId}` });
    }
    res.status(200).json({ ok: true });
  };
}