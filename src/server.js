import express from 'express';
import { buildRouter } from './router.js';
import { buildConsoleRouter } from './console/index.js';
import { sessionAuth } from './console/session.js';
import { ServeRegistry } from './serve-registry.js';

function readAllowOrigins(store, options) {
  if (Array.isArray(options?.allowOrigins)) return options.allowOrigins;
  if (Array.isArray(options?.config?.allowOrigins)) return options.config.allowOrigins;
  try {
    if (typeof store?.readConfig === 'function') {
      const cfg = store.readConfig() || {};
      if (Array.isArray(cfg.allowOrigins)) return cfg.allowOrigins;
      if (Array.isArray(cfg?.options?.config?.allowOrigins)) return cfg.options.config.allowOrigins;
    } else if (typeof store?.config === 'function') {
      const cfg = store.config() || {};
      if (Array.isArray(cfg.allowOrigins)) return cfg.allowOrigins;
      if (Array.isArray(cfg?.options?.config?.allowOrigins)) return cfg.options.config.allowOrigins;
    }
  } catch { /* ignore */ }
  return [];
}

/**
 * App-level CORS for /.well-known and /v1/* (and everything except /proxy/*,
 * which has its own CORS handling in the proxy handler).
 * - Adds ACAO only for origins in allowOrigins.
 * - Handles OPTIONS preflight with 204 + ACAM/ACAH.
 * - Never sets credentials: true.
 */
function appCors(store, options) {
  return (req, res, next) => {
    if (req.path.startsWith('/proxy/')) return next();
    const origin = req.headers.origin;
    if (!origin) return next();

    const allow = readAllowOrigins(store, options);
    const allowed = allow.includes(origin);

    res.setHeader('Vary', 'Origin');

    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS' && req.headers['access-control-request-method']) {
      return res.status(204).end();
    }

    next();
  };
}

/**
 * The proxy handler reads allowOrigins from options.allowOrigins /
 * options.config.allowOrigins. The console settings page writes to
 * config.json, so re-read it per request to pick up changes without a
 * restart. Falls back to the boot-time options if the read fails.
 */
function liveAllowOrigins(store, options) {
  try {
    if (typeof store?.readConfig === 'function') {
      const cfg = store.readConfig() || {};
      if (Array.isArray(cfg.allowOrigins)) return cfg.allowOrigins;
    }
  } catch { /* ignore */ }
  return readAllowOrigins(store, options);
}

export function createApp(store, options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(appCors(store, options));
  const jsonParser = express.json({ limit: '50mb' });
  app.use((req, res, next) => {
      if (req.path.startsWith('/proxy/')) return next();
      jsonParser(req, res, next);
  });

  // Session-to-synthetic-admin-token bridge. Mounted before the bearer
  // auth middleware so console pages' fetch('/v1/...') works with the
  // session cookie. Explicit Authorization: Bearer ... always wins.
  app.use(sessionAuth());

  const registry = options.registry || new ServeRegistry();
  app.locals.serveRegistry = registry;

  app.use(buildConsoleRouter(store, options));
  app.use(buildRouter(store, registry, {
    ...options,
    get allowOrigins() { return liveAllowOrigins(store, options); },
  }));

  // 404 fallback
  app.use((req, res) => {
    res.status(404).json({ error: 'not_found', detail: `No route for ${req.method} ${req.path}` });
  });

  // error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] ${req.method} ${req.originalUrl} -> 400: malformed JSON body`);
      return res.status(400).json({ error: 'bad_request', detail: 'Malformed JSON body' });
    }
    const status = err && err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    const code = status === 400 ? 'bad_request' : status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : 'internal_error';
    if (status >= 500) {
      req.auditError = err?.stack || err?.message || 'Internal error';
      // eslint-disable-next-line no-console
      console.error(`[aiwb-host] ${req.method} ${req.originalUrl} -> ${status}:`, err?.stack || err);
    }
    res.status(status).json({ error: code, detail: err?.message || 'Internal error' });
  });

  return app;
}
