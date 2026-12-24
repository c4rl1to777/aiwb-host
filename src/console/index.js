import express from 'express';
import { sessionAuth } from './session.js';
import {
  makeAdminIndexHandler,
  makeLoginGetHandler,
  makeLoginPostHandler,
  makeLogoutHandler,
  makeSetupGetHandler,
  makeSetupPostHandler,
} from './handlers/auth.js';
import { makeHomeHandler } from './handlers/home.js';
import {
  makeWorkspaceDetailHandler,
  makeWorkspacesListHandler,
} from './handlers/workspaces.js';
import {
  makeTokensListHandler,
  makeTokensCreateHandler,
  makeTokensRevokeHandler,
} from './handlers/tokens.js';
import { makeAuditHandler } from './handlers/audit.js';
import {
  makeSettingsGetHandler,
  makeSettingsPostHandler,
} from './handlers/settings.js';
import {
  makePeersAcceptHandler,
  makePeersHandler,
  makePeersInviteHandler,
  makePeersRejectHandler,
  makePeersRevokeHandler,
} from './handlers/peers.js';

export function buildConsoleRouter(store, options = {}) {
  const router = express.Router();

  router.use(express.urlencoded({ extended: false }));
  router.use(sessionAuth());

  router.get('/admin', makeAdminIndexHandler(store));

  router.get('/admin/setup', makeSetupGetHandler(store));
  router.post('/admin/setup', makeSetupPostHandler(store));

  router.get('/admin/login', makeLoginGetHandler(store));
  router.post('/admin/login', makeLoginPostHandler(store));
  router.post('/admin/logout', makeLogoutHandler(store));

  router.get('/admin/home', makeHomeHandler(store, options));

  router.get('/admin/workspaces', makeWorkspacesListHandler(store));
  router.get('/admin/workspaces/:id', makeWorkspaceDetailHandler(store));

  router.get('/admin/tokens', makeTokensListHandler(store));
  router.post('/admin/tokens', makeTokensCreateHandler(store));
  router.post('/admin/tokens/:tokenId/revoke', makeTokensRevokeHandler(store));

  router.get('/admin/audit', makeAuditHandler(store));

  router.get('/admin/settings', makeSettingsGetHandler(store));
  router.post('/admin/settings', makeSettingsPostHandler(store));

  router.get('/admin/peers', makePeersHandler(store));
  router.post('/admin/peers/invite', makePeersInviteHandler(store));
  router.post('/admin/peers/:peerId/accept', makePeersAcceptHandler(store));
  router.post('/admin/peers/:peerId/reject', makePeersRejectHandler(store));
  router.post('/admin/peers/:peerId/revoke', makePeersRevokeHandler(store));

  return router;
}