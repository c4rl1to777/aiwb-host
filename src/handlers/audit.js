import { isAdmin } from '../auth.js';
import { queryAudit } from '../audit.js';

export function makeQueryAuditHandler(store) {
  return (req, res) => {
    if (!isAdmin(req.token)) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: admin' });
    }
    const q = req.query || {};
    const filters = {};
    if (typeof q.since === 'string' && q.since.length) filters.since = q.since;
    if (typeof q.until === 'string' && q.until.length) filters.until = q.until;
    if (typeof q.workspaceId === 'string' && q.workspaceId.length) filters.workspaceId = q.workspaceId;
    if (typeof q.op === 'string' && q.op.length) filters.op = q.op;
    if (typeof q.tokenId === 'string' && q.tokenId.length) filters.tokenId = q.tokenId;
    if (typeof q.source === 'string' && q.source.length) filters.source = q.source;
    if (typeof q.status === 'string' && q.status.length) filters.status = q.status;
    if (q.limit !== undefined) {
      const n = Number(q.limit);
      if (Number.isFinite(n)) filters.limit = n;
    }
    const entries = queryAudit(store.workRoot, filters);
    res.status(200).json({ entries });
  };
}