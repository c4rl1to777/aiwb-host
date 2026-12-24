import { renderPage, escapeHtml } from '../layout.js';
import { readSessionFromRequest } from '../session.js';

function requireSession(req, res) {
  const session = readSessionFromRequest(req);
  if (!session) {
    res.redirect(302, '/admin/login');
    return null;
  }
  return session;
}

function isFormOrJson(req) {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  return ct.startsWith('application/x-www-form-urlencoded') || ct.startsWith('application/json');
}

function parseScopes(raw) {
  if (Array.isArray(raw)) return raw.filter((s) => typeof s === 'string' && s.length);
  if (typeof raw !== 'string') return [];
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function renderTokensPage({ tokens, created, error }) {
  const createdHtml = created
    ? `<div class="card">
        <p><strong>Token created.</strong> Copy it now — it will not be shown again.</p>
        <p><code>${escapeHtml(created.token)}</code></p>
        <p class="muted">id: <code>${escapeHtml(created.id)}</code> · scopes: <code>${escapeHtml(created.scopes.join(', '))}</code></p>
      </div>`
    : '';
  const errHtml = error ? `<p class="error">${escapeHtml(error)}</p>` : '';

  const rows = tokens.length
    ? tokens
        .map((t) => `<tr>
          <td><code>${escapeHtml(t.id)}</code></td>
          <td>${escapeHtml(t.name || '')}</td>
          <td><code>${escapeHtml((t.scopes || []).join(', '))}</code></td>
          <td class="muted">${escapeHtml(t.createdAt || '')}</td>
          <td>
            <form method="post" action="/admin/tokens/${encodeURIComponent(t.id)}/revoke" style="display:inline">
              <button type="submit">Revoke</button>
            </form>
          </td>
        </tr>`)
        .join('\n')
    : '<tr><td colspan="5" class="muted">No tokens yet.</td></tr>';

  return `<h1>Tokens</h1>
${createdHtml}
${errHtml}
<h2>Create token</h2>
<form method="post" action="/admin/tokens">
  <label>Name
    <input type="text" name="name" placeholder="optional">
  </label>
  <label>Scopes (comma or space separated)
    <input type="text" name="scopes" placeholder="exec, fs:read" required>
  </label>
  <button type="submit">Create token</button>
</form>

<h2>Existing tokens</h2>
<table>
  <thead><tr><th>ID</th><th>Name</th><th>Scopes</th><th>Created</th><th></th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>`;
}

export function makeTokensListHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const tokens = store.listTokens().map((t) => ({
      id: t.id,
      name: t.name,
      scopes: t.scopes,
      createdAt: t.createdAt,
    }));
    res.status(200).type('html').send(renderPage({
      title: 'Tokens',
      body: renderTokensPage({ tokens }),
      showLogout: true,
    }));
  };
}

export function makeTokensCreateHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    if (!isFormOrJson(req)) {
      return res.status(400).json({ error: 'bad_request', detail: 'Unsupported Content-Type' });
    }
    const body = req.body || {};
    const scopes = parseScopes(body.scopes);
    if (scopes.length === 0) {
      const tokens = store.listTokens().map((t) => ({
        id: t.id, name: t.name, scopes: t.scopes, createdAt: t.createdAt,
      }));
      return res.status(400).type('html').send(renderPage({
        title: 'Tokens',
        body: renderTokensPage({ tokens, error: 'At least one scope is required.' }),
        showLogout: true,
      }));
    }
    const { record, plaintext } = store.createToken({
      name: typeof body.name === 'string' && body.name.length ? body.name : null,
      scopes,
    });
    const tokens = store.listTokens().map((t) => ({
      id: t.id, name: t.name, scopes: t.scopes, createdAt: t.createdAt,
    }));
    res.status(201).type('html').send(renderPage({
      title: 'Tokens',
      body: renderTokensPage({
        tokens,
        created: { id: record.id, token: plaintext, scopes: record.scopes },
      }),
      showLogout: true,
    }));
  };
}

export function makeTokensRevokeHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const { tokenId } = req.params;
    store.revokeToken(tokenId);
    res.redirect(302, '/admin/tokens');
  };
}