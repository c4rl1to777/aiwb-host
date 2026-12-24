import { Store } from './store.js';

export function parseBearer(header) {
  if (!header || typeof header !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return null;
  return m[1].trim();
}

export function hasScope(token, scope) {
  return Array.isArray(token.scopes) && token.scopes.includes(scope);
}

export function hasAnyScope(token, scopes) {
  return scopes.some((s) => hasScope(token, s));
}

export function isAdmin(token) {
  return hasScope(token, 'admin');
}

/**
 * Workspace visibility filter.
 * - Token with one or more `workspace:<id>` scopes sees ONLY those ids.
 * - Token with no `workspace:*` scope sees all.
 */
export function visibleWorkspaceIds(token) {
  const ids = (token.scopes || [])
    .filter((s) => typeof s === 'string' && s.startsWith('workspace:'))
    .map((s) => s.slice('workspace:'.length));
  if (ids.length === 0) return null; // null = all
  return new Set(ids);
}

export function canSeeWorkspace(token, workspaceId) {
  const visible = visibleWorkspaceIds(token);
  if (visible === null) return true;
  return visible.has(workspaceId);
}

export function authenticate(store, req) {
  const plaintext = parseBearer(req.headers.authorization);
  if (!plaintext) return null;
  const token = store.findTokenByPlaintext(plaintext);
  if (!token) return null;
  return token;
}

/**
 * Express middleware factory. Attaches req.token on success.
 */
export function requireAuth(store) {
  return (req, res, next) => {
    // If a synthetic token was already attached (e.g. by sessionAuth),
    // leave it in place. Explicit bearer tokens are resolved first by
    // sessionAuth's skip rule, so this only fires for session cookies.
    if (req.token) return next();
    const token = authenticate(store, req);
    if (!token) {
      return res.status(401).json({ error: 'unauthorized', detail: 'Missing or invalid bearer token' });
    }
    req.token = token;
    next();
  };
}

export function requireScope(scope) {
  return (req, res, next) => {
    if (!req.token) {
      return res.status(401).json({ error: 'unauthorized', detail: 'Missing or invalid bearer token' });
    }
    if (!hasScope(req.token, scope)) {
      return res.status(403).json({ error: 'forbidden', detail: `Token lacks required scope: ${scope}` });
    }
    next();
  };
}

export function requireAnyScope(scopes) {
  return (req, res, next) => {
    if (!req.token) {
      return res.status(401).json({ error: 'unauthorized', detail: 'Missing or invalid bearer token' });
    }
    if (!hasAnyScope(req.token, scopes)) {
      return res.status(403).json({
        error: 'forbidden',
        detail: `Token lacks required scope: one of ${scopes.join(', ')}`,
      });
    }
    next();
  };
}