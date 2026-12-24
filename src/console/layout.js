export function escapeHtml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLES = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.5; }
  header { display: flex; align-items: center; gap: 1.5rem; padding: 0.75rem 1.25rem; border-bottom: 1px solid #8884; }
  header .brand { font-weight: 600; }
  nav a { margin-right: 1rem; text-decoration: none; }
  nav a:hover { text-decoration: underline; }
  main { padding: 1.25rem; max-width: 1100px; }
  h1 { font-size: 1.4rem; margin-top: 0; }
  h2 { font-size: 1.1rem; margin-top: 1.75rem; }
  table { border-collapse: collapse; width: 100%; margin-top: 0.5rem; }
  th, td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid #8884; }
  th { font-weight: 600; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .muted { opacity: 0.7; }
  .card { border: 1px solid #8884; border-radius: 6px; padding: 1rem; margin-bottom: 1rem; }
  form { display: flex; flex-direction: column; gap: 0.75rem; max-width: 320px; }
  input[type=password] { padding: 0.5rem; font-size: 1rem; }
  button { padding: 0.5rem 0.9rem; font-size: 1rem; cursor: pointer; }
  .error { color: #c33; }
`;

export function renderPage({ title, body, nav = true, showLogout = false }) {
  const navHtml = nav
    ? `<nav>
        <a href="/admin/home">Home</a>
        <a href="/admin/workspaces">Workspaces</a>
        <a href="/admin/tokens">Tokens</a>
        <a href="/admin/audit">Audit</a>
        <a href="/admin/peers">Peers</a>
        <a href="/admin/settings">Settings</a>
      </nav>`
    : '';
  const logoutHtml = showLogout
    ? `<form method="post" action="/admin/logout" style="margin-left:auto">
        <button type="submit">Log out</button>
      </form>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — AI Workbench Host</title>
<style>${STYLES}</style>
</head>
<body>
<header>
  <span class="brand">AI Workbench Host</span>
  ${navHtml}
  ${logoutHtml}
</header>
<main>
${body}
</main>
</body>
</html>`;
}