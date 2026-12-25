import express from 'express';
import { requireAuth, requireScope } from './auth.js';
import { makeDiscoveryHandler } from './handlers/discovery.js';
import { makeHealthHandler, makeStatusHandler } from './handlers/health.js';
import {
  makeCreateTokenHandler,
  makeListTokensHandler,
  makeRevokeTokenHandler,
} from './handlers/tokens.js';
import {
  makeCreateWorkspaceHandler,
  makeDeleteWorkspaceHandler,
  makeGetWorkspaceHandler,
  makeListWorkspacesHandler,
} from './handlers/workspaces.js';
import { makeExecHandler } from './handlers/exec.js';
import {
  makeDeleteFileHandler,
  makeListFilesHandler,
  makeMkdirHandler,
  makeReadFileHandler,
  makeWriteFileHandler,
} from './handlers/files.js';
import { makeQueryAuditHandler } from './handlers/audit.js';
import {
  makeListServeHandler,
  makeStartServeHandler,
  makeStopAllServeHandler,
  makeStopServeHandler,
} from './handlers/serve.js';
import { makeProxyHandler } from './handlers/proxy.js';
import {
  makeAcceptPeerHandler,
  makeCreateInvitationHandler,
  makeListPeersHandler,
  makePollRegistrationHandler,
  makeRegisterPeerHandler,
  makeRejectPeerHandler,
  makeRevokePeerHandler,
} from './handlers/peers.js';
import { auditLog } from './audit.js';

export function buildRouter(store, registry, options = {}) {
  const router = express.Router();

  // ── public ───────────────────────────────────────────────────────
  router.get('/.well-known/workbench-host', makeDiscoveryHandler(store));
  router.get('/v1/health', makeHealthHandler());

  // ── request logging (opt-in via config.logLevel) ─────────────────
  // logLevel is re-read per request so `aiwb-host config set logLevel debug`
  // takes effect without a restart.
  const readLogLevel = () => {
    try {
      if (typeof store?.readConfig === 'function') {
        const cfg = store.readConfig() || {};
        if (typeof cfg.logLevel === 'string' && cfg.logLevel.length) return cfg.logLevel.toLowerCase();
      }
    } catch { /* ignore */ }
    return String(options?.config?.logLevel || options?.logLevel || 'info').toLowerCase();
  };
  router.use((req, res, next) => {
    const logLevel = readLogLevel();
    if (logLevel !== 'debug' && logLevel !== 'trace') return next();
    const started = Date.now();
    const bodyKeys = req.body && typeof req.body === 'object' ? Object.keys(req.body) : [];
    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] -> ${req.method} ${req.originalUrl} token=${req.token?.id || 'none'} bodyKeys=${JSON.stringify(bodyKeys)}`);
    res.on('finish', () => {
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] <- ${req.method} ${req.originalUrl} -> ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  });

  // ── always-on logging for serve + proxy routes ───────────────────
  router.use((req, res, next) => {
    if (!req.path.startsWith('/v1/workspaces/') && !req.path.startsWith('/proxy/')) return next();
    const isServe = req.path.includes('/serve') || req.path.startsWith('/proxy/');
    if (!isServe) return next();
    const started = Date.now();
    res.on('finish', () => {
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  });

  // ── peer registration (unauthed; invitation secret is the credential) ──
  router.post('/v1/peers/register', auditLog(store, () => 'peer.register'), makeRegisterPeerHandler(store));
  router.get('/v1/peer-registrations/:peerId', makePollRegistrationHandler(store));

  // ── authed ───────────────────────────────────────────────────────
  const auth = requireAuth(store);

  router.get('/v1/status', auth, makeStatusHandler(store));

  router.get('/v1/tokens', auth, requireScope('admin'), makeListTokensHandler(store));
  router.post('/v1/tokens', auth, requireScope('admin'), auditLog(store, () => 'tokens.create'), makeCreateTokenHandler(store));
  router.delete('/v1/tokens/:tokenId', auth, requireScope('admin'), auditLog(store, () => 'tokens.revoke'), makeRevokeTokenHandler(store));

  router.get('/v1/workspaces', auth, makeListWorkspacesHandler(store));
  router.post('/v1/workspaces', auth, auditLog(store, () => 'workspaces.create'), makeCreateWorkspaceHandler(store));
  router.get('/v1/workspaces/:id', auth, makeGetWorkspaceHandler(store));
  router.delete('/v1/workspaces/:id', auth, auditLog(store, () => 'workspaces.delete'), makeDeleteWorkspaceHandler(store, registry));

  // ── exec ─────────────────────────────────────────────────────────
  router.post('/v1/workspaces/:id/exec', auth, auditLog(store, () => 'exec'), makeExecHandler(store));

  // ── files ────────────────────────────────────────────────────────
  router.get('/v1/workspaces/:id/files', auth, auditLog(store, () => 'files.read'), makeReadFileHandler(store));
  router.post('/v1/workspaces/:id/files', auth, auditLog(store, () => 'files.write'), makeWriteFileHandler(store));
  router.delete('/v1/workspaces/:id/files', auth, auditLog(store, () => 'files.delete'), makeDeleteFileHandler(store));
  router.post('/v1/workspaces/:id/files/list', auth, auditLog(store, () => 'files.list'), makeListFilesHandler(store));
  router.post('/v1/workspaces/:id/files/mkdir', auth, auditLog(store, () => 'files.mkdir'), makeMkdirHandler(store));

  // ── serve ────────────────────────────────────────────────────────
  router.post('/v1/workspaces/:id/serve', auth, auditLog(store, () => 'serve.start'), makeStartServeHandler(store, registry, options));
  router.get('/v1/workspaces/:id/serve', auth, auditLog(store, () => 'serve.list'), makeListServeHandler(store, registry));
  router.delete('/v1/workspaces/:id/serve', auth, auditLog(store, () => 'serve.stop_all'), makeStopAllServeHandler(store, registry));
  router.delete('/v1/workspaces/:id/serve/:serveId', auth, auditLog(store, () => 'serve.stop'), makeStopServeHandler(store, registry));

  // ── proxy ────────────────────────────────────────────────────────
  // No audit middleware — proxy is passthrough, high volume.
  // The proxy handler answers CORS preflight itself (before auth), so
  // OPTIONS must reach it without the bearer-auth middleware.
  const proxyHandler = makeProxyHandler(store, registry, options);
  const proxyAuth = (req, res, next) => {
    if (req.method === 'OPTIONS') return next();
    return auth(req, res, next);
  };
  router.all('/proxy/:workspaceId/:serveId/*splat', proxyAuth, proxyHandler);
  router.all('/proxy/:workspaceId/:serveId', proxyAuth, proxyHandler);

  // ── peers (admin) ────────────────────────────────────────────────
  router.get('/v1/peers', auth, requireScope('admin'), makeListPeersHandler(store));
  router.post('/v1/peers/invitations', auth, requireScope('admin'), auditLog(store, () => 'peer.invite'), makeCreateInvitationHandler(store));
  router.post('/v1/peers/:peerId/accept', auth, requireScope('admin'), auditLog(store, () => 'peer.accept'), makeAcceptPeerHandler(store));
  router.post('/v1/peers/:peerId/reject', auth, requireScope('admin'), auditLog(store, () => 'peer.reject'), makeRejectPeerHandler(store));
  router.delete('/v1/peers/:peerId', auth, requireScope('admin'), auditLog(store, () => 'peer.revoke'), makeRevokePeerHandler(store));

  // ── audit ────────────────────────────────────────────────────────
  router.get('/v1/audit', auth, makeQueryAuditHandler(store));

  return router;
}