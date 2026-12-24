import crypto from 'node:crypto';

export const SESSION_COOKIE = 'aiwb_session';
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** In-memory session store. Restart = sessions lost. */
export const sessions = new Map();

export function generateSessionId() {
  return 'ses_' + crypto.randomBytes(24).toString('base64url');
}

export function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (!name) continue;
    let value = part.slice(idx + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

export function createSession({ adminTokenId = 'console-session' } = {}) {
  const id = generateSessionId();
  const now = Date.now();
  const session = {
    id,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    adminTokenId,
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id) {
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  return session;
}

export function destroySession(id) {
  if (!id) return false;
  return sessions.delete(id);
}

export function clearAllSessions() {
  sessions.clear();
}

export function sessionCookieHeader(sessionId, { secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${sessionId}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookieHeader({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function readSessionFromRequest(req) {
  const cookies = parseCookies(req.headers?.cookie);
  const id = cookies[SESSION_COOKIE];
  if (!id) return null;
  return getSession(id);
}

/**
 * Express middleware: if a valid session cookie is present and no explicit
 * bearer token was supplied, attach a synthetic admin token to req.token.
 * Explicit Authorization: Bearer ... always wins.
 */
export function sessionAuth() {
  return (req, res, next) => {
    const authHeader = req.headers?.authorization;
    if (authHeader && /^Bearer\s+/i.test(authHeader.trim())) {
      return next();
    }
    const session = readSessionFromRequest(req);
    if (session) {
      req.token = {
        id: session.adminTokenId || 'console-session',
        scopes: ['admin'],
        _synthetic: true,
      };
      req.source = 'console';
      req.session = session;
    }
    next();
  };
}