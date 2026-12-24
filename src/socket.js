import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import { buildRouter } from './router.js';
import { ServeRegistry } from './serve-registry.js';

/**
 * Express app for the local CLI socket. The socket file's 0600 mode is the
 * credential — no bearer auth is required. Every request is treated as an
 * auto-admin CLI call.
 */
export const autoAdminMiddleware = (req, res, next) => {
  req.token = { id: 'cli-socket', name: 'cli-socket', scopes: ['admin'] };
  req.source = 'cli';
  next();
};

export function createSocketApp(store, options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50mb' }));

  app.use(autoAdminMiddleware);

  const registry = options.registry || new ServeRegistry();
  app.locals.serveRegistry = registry;
  app.use(buildRouter(store, registry, options));

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found', detail: `No route for ${req.method} ${req.path}` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'bad_request', detail: 'Malformed JSON body' });
    }
    const status = err && err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: 'internal_error', detail: err?.message || 'Internal error' });
  });

  return app;
}

/**
 * Listen on a Unix domain socket and lock the file down to 0600.
 * Returns the http.Server handle.
 */
export function mountSocket(app, socketPath) {
  const server = http.createServer(app);
  server.listen(socketPath, () => {
    try {
      fs.chmodSync(socketPath, 0o600);
    } catch (err) {
      console.warn(`Failed to chmod socket ${socketPath}: ${err?.message || err}`);
    }
  });
  return server;
}