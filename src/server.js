import express from 'express';
import { buildRouter } from './router.js';
import { buildConsoleRouter } from './console/index.js';
import { sessionAuth } from './console/session.js';
import { ServeRegistry } from './serve-registry.js';

export function createApp(store, options = {}) {
  const app = express();
  app.disable('x-powered-by');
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
  app.use(buildRouter(store, registry, options));

  // 404 fallback
  app.use((req, res) => {
    res.status(404).json({ error: 'not_found', detail: `No route for ${req.method} ${req.path}` });
  });

  // error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'bad_request', detail: 'Malformed JSON body' });
    }
    const status = err && err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    const code = status === 400 ? 'bad_request' : status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : 'internal_error';
    res.status(status).json({ error: code, detail: err?.message || 'Internal error' });
  });

  return app;
}
