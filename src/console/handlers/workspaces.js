import { renderPage, escapeHtml } from '../layout.js';

export function makeWorkspacesListHandler(store) {
  return (req, res) => {
    const workspaces = store.listWorkspaces();
    const rows = workspaces.length
      ? workspaces
          .map((w) => `<tr>
            <td><a href="/admin/workspaces/${encodeURIComponent(w.id)}"><code>${escapeHtml(w.id)}</code></a></td>
            <td>${escapeHtml(w.quota?.cpu ?? '')} cpu / ${escapeHtml(w.quota?.memMb ?? '')} MB / ${escapeHtml(w.quota?.diskMb ?? '')} MB</td>
            <td class="muted">${escapeHtml(w.createdAt)}</td>
          </tr>`)
          .join('\n')
      : '<tr><td colspan="3" class="muted">No workspaces yet.</td></tr>';

    const body = `<h1>Workspaces</h1>
<table>
  <thead><tr><th>ID</th><th>Quota</th><th>Created</th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>`;

    res.status(200).type('html').send(renderPage({
      title: 'Workspaces',
      body,
      showLogout: true,
    }));
  };
}

export function makeWorkspaceDetailHandler(store) {
  return (req, res) => {
    const { id } = req.params;
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).type('html').send(renderPage({
        title: 'Not found',
        body: `<h1>Workspace not found</h1><p class="muted">No workspace with id <code>${escapeHtml(id)}</code>.</p>`,
        showLogout: true,
      }));
    }

    const labels = ws.labels && Object.keys(ws.labels).length
      ? Object.entries(ws.labels)
          .map(([k, v]) => `<li><code>${escapeHtml(k)}</code>: ${escapeHtml(v)}</li>`)
          .join('\n')
      : '<li class="muted">none</li>';

    const body = `<h1>Workspace <code>${escapeHtml(ws.id)}</code></h1>
<div class="card">
  <div>Path: <code>${escapeHtml(ws.path)}</code></div>
  <div>Created: <code>${escapeHtml(ws.createdAt)}</code></div>
  <div>Quota: <code>${escapeHtml(ws.quota?.cpu ?? '')} cpu / ${escapeHtml(ws.quota?.memMb ?? '')} MB / ${escapeHtml(ws.quota?.diskMb ?? '')} MB</code></div>
</div>

<h2>Labels</h2>
<ul>
${labels}
</ul>

<h2>Actions</h2>
<button onclick="fetch('/v1/workspaces/${encodeURIComponent(ws.id)}', {method:'DELETE'}).then(()=>location.href='/admin/workspaces')">Delete workspace</button>`;

    res.status(200).type('html').send(renderPage({
      title: `Workspace ${ws.id}`,
      body,
      showLogout: true,
    }));
  };
}