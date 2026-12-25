import { renderPage, escapeHtml } from '../layout.js';
import { readSessionFromRequest } from '../session.js';
import { queryAudit } from '../../audit.js';

function requireSession(req, res) {
  const session = readSessionFromRequest(req);
  if (!session) {
    res.redirect(302, '/admin/login');
    return null;
  }
  return session;
}

export function makeAuditHandler(store) {
  return (req, res) => {
    if (!requireSession(req, res)) return;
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

    const rows = entries.length
      ? entries
          .map((e) => `<tr>
            <td class="muted">${escapeHtml(e.ts)}</td>
            <td><code>${escapeHtml(e.op)}</code></td>
            <td>${escapeHtml(e.workspaceId || '')}</td>
            <td>${escapeHtml(e.tokenId || '')}</td>
            <td>${escapeHtml(e.source || '')}</td>
            <td>${escapeHtml(e.status || '')}</td>
            <td class="muted">${escapeHtml(e.argsSummary || '')}</td>
            <td class="muted">${escapeHtml(e.resultSummary || '')}</td>
            <td class="muted">${escapeHtml(e.detail || e.error || '')}</td>
          </tr>`)
          .join('\n')
      : '<tr><td colspan="9" class="muted">No audit entries.</td></tr>';

    const body = `<h1>Audit log</h1>
<form method="get" action="/admin/audit" class="card" style="max-width:none;flex-direction:row;flex-wrap:wrap;gap:0.75rem;align-items:flex-end">
  <label>Op <input type="text" name="op" value="${escapeHtml(q.op || '')}"></label>
  <label>Workspace <input type="text" name="workspaceId" value="${escapeHtml(q.workspaceId || '')}"></label>
  <label>Token <input type="text" name="tokenId" value="${escapeHtml(q.tokenId || '')}"></label>
  <label>Source <input type="text" name="source" value="${escapeHtml(q.source || '')}"></label>
  <label>Status <input type="text" name="status" value="${escapeHtml(q.status || '')}" placeholder="ok|error"></label>
  <label>Limit <input type="number" name="limit" value="${escapeHtml(q.limit || '')}" min="1" max="1000"></label>
  <button type="submit">Filter</button>
</form>

<table>
  <thead><tr><th>Time</th><th>Op</th><th>Workspace</th><th>Token</th><th>Source</th><th>Status</th><th>Args</th><th>Result</th><th>Detail</th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>`;

    res.status(200).type('html').send(renderPage({
      title: 'Audit',
      body,
      showLogout: true,
    }));
  };
}