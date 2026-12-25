import { renderPage, escapeHtml } from '../layout.js';
import { readSessionFromRequest } from '../session.js';
import { readConfig, updateConfig } from '../config-io.js';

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

function renderSettingsPage(config, { saved = false, error = null } = {}) {
  const savedHtml = saved ? '<p class="muted">Settings saved.</p>' : '';
  const errHtml = error ? `<p class="error">${escapeHtml(error)}</p>` : '';
  return `<h1>Settings</h1>
${savedHtml}
${errHtml}
<form method="post" action="/admin/settings">
  <label>Bind address
    <input type="text" name="bind" value="${escapeHtml(config.bind)}">
  </label>
  <label>Port
    <input type="number" name="port" value="${escapeHtml(config.port)}" min="1" max="65535">
  </label>
  <label>Log level
    <input type="text" name="logLevel" value="${escapeHtml(config.logLevel)}" placeholder="info|debug|trace">
  </label>
  <p class="muted">Set to <code>debug</code> or <code>trace</code> for per-request logging (applies without restart).</p>
  <label>Allow origins (comma separated)
    <input type="text" name="allowOrigins" value="${escapeHtml((config.allowOrigins || []).join(', '))}">
  </label>
  <button type="submit">Save</button>
</form>`;
}

export function makeSettingsGetHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    const config = readConfig(store.workRoot);
    res.status(200).type('html').send(renderPage({
      title: 'Settings',
      body: renderSettingsPage(config),
      showLogout: true,
    }));
  };
}

export function makeSettingsPostHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
    if (!isFormOrJson(req)) {
      return res.status(400).json({ error: 'bad_request', detail: 'Unsupported Content-Type' });
    }
    const body = req.body || {};
    const patch = {};

    if (typeof body.bind === 'string' && body.bind.length) patch.bind = body.bind;
    if (body.port !== undefined && body.port !== '') {
      const port = Number(body.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        const config = readConfig(store.workRoot);
        return res.status(400).type('html').send(renderPage({
          title: 'Settings',
          body: renderSettingsPage(config, { error: 'Port must be an integer between 1 and 65535.' }),
          showLogout: true,
        }));
      }
      patch.port = port;
    }
    if (typeof body.logLevel === 'string' && body.logLevel.length) patch.logLevel = body.logLevel;
    if (typeof body.allowOrigins === 'string') {
      patch.allowOrigins = body.allowOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const config = updateConfig(store.workRoot, patch);
    res.status(200).type('html').send(renderPage({
      title: 'Settings',
      body: renderSettingsPage(config, { saved: true }),
      showLogout: true,
    }));
  };
}