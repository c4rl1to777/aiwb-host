import { renderPage, escapeHtml } from '../layout.js';
import { readConfig } from '../config-io.js';

function formatUptime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function makeHomeHandler(store, { version = '1.0.0', startedAt = Date.now() } = {}) {
  return (req, res) => {
    const config = readConfig(store.workRoot);
    const workspaces = store.listWorkspaces();
    const uptimeMs = Date.now() - startedAt;

    const wsRows = workspaces.length
      ? workspaces
          .map((w) => `<tr>
            <td><a href="/admin/workspaces/${encodeURIComponent(w.id)}"><code>${escapeHtml(w.id)}</code></a></td>
            <td>${escapeHtml(w.quota?.cpu ?? '')} cpu / ${escapeHtml(w.quota?.memMb ?? '')} MB / ${escapeHtml(w.quota?.diskMb ?? '')} MB</td>
            <td class="muted">${escapeHtml(w.createdAt)}</td>
          </tr>`)
          .join('\n')
      : '<tr><td colspan="3" class="muted">No workspaces yet.</td></tr>';

    const body = `<h1>Host overview</h1>
<div class="card">
  <div>Version: <code>${escapeHtml(version)}</code></div>
  <div>Uptime: <code>${escapeHtml(formatUptime(uptimeMs))}</code></div>
  <div>Workspaces: <code>${workspaces.length}</code></div>
  <div>Processes: <code>0</code></div>
  <div>Bind: <code>${escapeHtml(config.bind)}:${escapeHtml(config.port)}</code></div>
</div>

<h2>Workspaces</h2>
<table>
  <thead><tr><th>ID</th><th>Quota</th><th>Created</th></tr></thead>
  <tbody>
${wsRows}
  </tbody>
</table>

<h2>Processes</h2>
<p class="muted">No running processes.</p>`;

    res.status(200).type('html').send(renderPage({
      title: 'Home',
      body,
      showLogout: true,
    }));
  };
}
