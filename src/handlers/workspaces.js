import { WORKSPACE_ID_RE } from '../store.js';
import { canSeeWorkspace, hasAnyScope, isAdmin, visibleWorkspaceIds } from '../auth.js';
import { stopAllServesForWorkspace } from '../serve-registry.js';

function publicWorkspace(w) {
  return {
    id: w.id,
    path: w.path,
    createdAt: w.createdAt,
    quota: w.quota,
    labels: w.labels,
  };
}

export function makeListWorkspacesHandler(store) {
  return (req, res) => {
    const visible = visibleWorkspaceIds(req.token);
    const all = store.listWorkspaces();
    const filtered = visible === null ? all : all.filter((w) => visible.has(w.id));
    res.status(200).json({ workspaces: filtered.map(publicWorkspace) });
  };
}

export function makeGetWorkspaceHandler(store) {
  return (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    res.status(200).json(publicWorkspace(ws));
  };
}

export function makeCreateWorkspaceHandler(store) {
  return (req, res) => {
    if (!hasAnyScope(req.token, ['workspace-create', 'admin'])) {
      return res.status(403).json({
        error: 'forbidden',
        detail: 'Token lacks required scope: workspace-create or admin',
      });
    }
    const body = req.body || {};
    if (body.id !== undefined) {
      if (typeof body.id !== 'string' || !WORKSPACE_ID_RE.test(body.id)) {
        return res.status(400).json({
          error: 'bad_request',
          detail: 'id must match ^[a-zA-Z0-9_-]{3,64}$',
        });
      }
      if (store.findWorkspace(body.id)) {
        return res.status(409).json({ error: 'conflict', detail: `Workspace already exists: ${body.id}` });
      }
    }
    const ws = store.createWorkspace({
      id: body.id,
      quota: body.quota,
      labels: body.labels,
    });
    req.auditSummary = {
      argsSummary: `id=${ws.id}`,
      resultSummary: 'created',
    };
    res.status(201).json(publicWorkspace(ws));
  };
}

export function makeDeleteWorkspaceHandler(store, registry) {
  return async (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (registry) {
      await stopAllServesForWorkspace(registry, id);
    }
    const ok = store.deleteWorkspace(id);
    if (!ok) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    req.auditSummary = {
      argsSummary: `id=${id}`,
      resultSummary: 'deleted',
    };
    res.status(200).json({ ok: true });
  };
}