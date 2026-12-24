import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from '../password.js';
import { readConfig, updateConfig } from '../config-io.js';
import {
  createSession,
  destroySession,
  readSessionFromRequest,
  sessionCookieHeader,
  clearCookieHeader,
} from '../session.js';
import { renderPage, escapeHtml } from '../layout.js';

function isFormOrJson(req) {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  return ct.startsWith('application/x-www-form-urlencoded') || ct.startsWith('application/json');
}

function readPassword(req) {
  const body = req.body || {};
  if (typeof body.password === 'string') return body.password;
  return '';
}

function setupForm(error) {
  const errHtml = error ? `<p class="error">${escapeHtml(error)}</p>` : '';
  return renderPage({
    title: 'Setup',
    nav: false,
    body: `<h1>Set up the console</h1>
<p class="muted">Choose an admin password (minimum ${MIN_PASSWORD_LENGTH} characters).</p>
${errHtml}
<form method="post" action="/admin/setup">
  <label>Password
    <input type="password" name="password" minlength="${MIN_PASSWORD_LENGTH}" required autofocus>
  </label>
  <button type="submit">Set password</button>
</form>`,
  });
}

function loginForm(error) {
  const errHtml = error ? `<p class="error">${escapeHtml(error)}</p>` : '';
  return renderPage({
    title: 'Login',
    nav: false,
    body: `<h1>Log in</h1>
${errHtml}
<form method="post" action="/admin/login">
  <label>Password
    <input type="password" name="password" required autofocus>
  </label>
  <button type="submit">Log in</button>
</form>`,
  });
}

export function makeSetupGetHandler(store) {
  return (req, res) => {
    const config = readConfig(store.workRoot);
    if (config.passwordHash) {
      return res.status(404).type('html').send(renderPage({
        title: 'Not found',
        nav: false,
        body: '<h1>Already configured</h1><p>The console password has already been set.</p>',
      }));
    }
    res.status(200).type('html').send(setupForm());
  };
}

export function makeSetupPostHandler(store) {
  return (req, res) => {
    if (!isFormOrJson(req)) {
      return res.status(400).json({ error: 'bad_request', detail: 'Unsupported Content-Type' });
    }
    const config = readConfig(store.workRoot);
    if (config.passwordHash) {
      return res.status(404).json({ error: 'not_found', detail: 'Console already configured' });
    }
    const password = readPassword(req);
    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).type('html').send(
        setupForm(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`),
      );
    }
    updateConfig(store.workRoot, { passwordHash: hashPassword(password) });
    const session = createSession();
    res.setHeader('Set-Cookie', sessionCookieHeader(session.id, { secure: !!req.secure }));
    res.redirect(302, '/admin/home');
  };
}

export function makeLoginGetHandler(store) {
  return (req, res) => {
    const config = readConfig(store.workRoot);
    if (!config.passwordHash) {
      return res.redirect(302, '/admin/setup');
    }
    res.status(200).type('html').send(loginForm());
  };
}

export function makeLoginPostHandler(store) {
  return (req, res) => {
    if (!isFormOrJson(req)) {
      return res.status(400).json({ error: 'bad_request', detail: 'Unsupported Content-Type' });
    }
    const config = readConfig(store.workRoot);
    if (!config.passwordHash) {
      return res.redirect(302, '/admin/setup');
    }
    const password = readPassword(req);
    if (!verifyPassword(password, config.passwordHash)) {
      return res.status(401).type('html').send(loginForm('Incorrect password.'));
    }
    const session = createSession();
    res.setHeader('Set-Cookie', sessionCookieHeader(session.id, { secure: !!req.secure }));
    res.redirect(302, '/admin/home');
  };
}

export function makeLogoutHandler(store) {
  return (req, res) => {
    const session = readSessionFromRequest(req);
    if (session) destroySession(session.id);
    res.setHeader('Set-Cookie', clearCookieHeader({ secure: !!req.secure }));
    res.redirect(302, '/admin/login');
  };
}

export function makeAdminIndexHandler(store) {
  return (req, res) => {
    const config = readConfig(store.workRoot);
    if (!config.passwordHash) {
      return res.redirect(302, '/admin/setup');
    }
    const session = readSessionFromRequest(req);
    if (!session) {
      return res.redirect(302, '/admin/login');
    }
    res.redirect(302, '/admin/home');
  };
}