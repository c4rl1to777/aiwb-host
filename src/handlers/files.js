import fs from 'node:fs';
import path from 'node:path';
import { canSeeWorkspace, hasAnyScope } from '../auth.js';
import { resolveInWorkspace } from '../util/path.js';

function workspaceOr404(store, req, res) {
  const { id } = req.params;
  if (!canSeeWorkspace(req.token, id)) {
    res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    return null;
  }
  const ws = store.findWorkspace(id);
  if (!ws) {
    res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    return null;
  }
  return ws;
}

function requireScopeOr403(req, res, scope) {
  if (!hasAnyScope(req.token, [scope, 'admin'])) {
    res.status(403).json({ error: 'forbidden', detail: `Token lacks required scope: ${scope}` });
    return false;
  }
  return true;
}

function dirSizeBytes(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(cur, e.name);
      try {
        if (e.isDirectory()) {
          stack.push(p);
        } else if (e.isFile()) {
          total += fs.statSync(p).size;
        }
      } catch {
        // ignore
      }
    }
  }
  return total;
}

export function makeReadFileHandler(store) {
  return (req, res) => {
    const ws = workspaceOr404(store, req, res);
    if (!ws) return;
    if (!requireScopeOr403(req, res, 'fs:read')) return;

    const rel = req.query.path;
    if (typeof rel !== 'string' || rel.length === 0) {
      return res.status(400).json({ error: 'bad_request', detail: 'path is required' });
    }
    const r = resolveInWorkspace(ws.path, rel);
    if (!r.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'path rejected' });
    }
    let data;
    try {
      data = fs.readFileSync(r.abs);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({ error: 'not_found', detail: 'file not found' });
      }
      return res.status(400).json({ error: 'bad_request', detail: 'cannot read file' });
    }
    const encoding = req.query.encoding === 'utf8' ? 'utf8' : 'base64';
    req.auditSummary = {
      argsSummary: `path=${rel} encoding=${encoding}`,
      resultSummary: `bytes=${data.length}`,
    };
    if (encoding === 'utf8') {
      res.status(200).type('text/plain; charset=utf-8').send(data.toString('utf8'));
    } else {
      res.status(200).json({ content: data.toString('base64'), encoding: 'base64' });
    }
  };
}

export function makeWriteFileHandler(store) {
  return (req, res) => {
    const ws = workspaceOr404(store, req, res);
    if (!ws) return;
    if (!requireScopeOr403(req, res, 'fs:write')) return;

    const body = req.body || {};
    if (typeof body.path !== 'string' || body.path.length === 0) {
      return res.status(400).json({ error: 'bad_request', detail: 'path is required' });
    }
    if (typeof body.content !== 'string') {
      return res.status(400).json({ error: 'bad_request', detail: 'content is required' });
    }
    const encoding = body.encoding === 'base64' ? 'base64' : 'utf8';
    const parents = body.parents === undefined ? true : Boolean(body.parents);

    const r = resolveInWorkspace(ws.path, body.path);
    if (!r.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'path rejected' });
    }

    const buf = Buffer.from(body.content, encoding);

    // Quota (soft enforcement): post-write diskMb must not exceed quota.diskMb.
    const quotaMb = ws.quota && Number.isFinite(ws.quota.diskMb) ? ws.quota.diskMb : null;
    if (quotaMb !== null) {
      const currentBytes = dirSizeBytes(ws.path);
      const postBytes = currentBytes + buf.length;
      const postMb = postBytes / (1024 * 1024);
      if (postMb > quotaMb) {
        return res.status(400).json({ error: 'quota_exceeded', detail: 'workspace disk quota exceeded' });
      }
    }

    const parentDir = path.dirname(r.abs);
    if (!fs.existsSync(parentDir)) {
      if (!parents) {
        return res.status(404).json({ error: 'not_found', detail: 'parent directory does not exist' });
      }
      try {
        fs.mkdirSync(parentDir, { recursive: true });
      } catch {
        return res.status(400).json({ error: 'bad_request', detail: 'cannot create parent directory' });
      }
    }

    try {
      fs.writeFileSync(r.abs, buf);
    } catch {
      return res.status(400).json({ error: 'bad_request', detail: 'cannot write file' });
    }
    req.auditSummary = {
      argsSummary: `path=${body.path} bytes=${buf.length}`,
      resultSummary: `size=${buf.length}`,
    };
    res.status(200).json({ ok: true, size: buf.length });
  };
}

export function makeDeleteFileHandler(store) {
  return (req, res) => {
    const ws = workspaceOr404(store, req, res);
    if (!ws) return;
    if (!requireScopeOr403(req, res, 'fs:write')) return;

    const rel = req.query.path;
    if (typeof rel !== 'string' || rel.length === 0) {
      return res.status(400).json({ error: 'bad_request', detail: 'path is required' });
    }
    const recursive = req.query.recursive === 'true' || req.query.recursive === true;

    const r = resolveInWorkspace(ws.path, rel);
    if (!r.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'path rejected' });
    }
    let st;
    try {
      st = fs.lstatSync(r.abs);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({ error: 'not_found', detail: 'path not found' });
      }
      return res.status(400).json({ error: 'bad_request', detail: 'cannot stat path' });
    }
    if (st.isDirectory()) {
      let entries = [];
      try { entries = fs.readdirSync(r.abs); } catch { /* ignore */ }
      if (entries.length > 0 && !recursive) {
        return res.status(400).json({ error: 'bad_request', detail: 'directory not empty; pass recursive=true' });
      }
      try {
        fs.rmSync(r.abs, { recursive: true, force: true });
      } catch {
        return res.status(400).json({ error: 'bad_request', detail: 'cannot delete directory' });
      }
    } else {
      try {
        fs.unlinkSync(r.abs);
      } catch {
        return res.status(400).json({ error: 'bad_request', detail: 'cannot delete file' });
      }
    }
    req.auditSummary = {
      argsSummary: `path=${rel} recursive=${recursive}`,
      resultSummary: 'deleted',
    };
    res.status(200).json({ ok: true });
  };
}

export function makeListFilesHandler(store) {
  return (req, res) => {
    const ws = workspaceOr404(store, req, res);
    if (!ws) return;
    if (!requireScopeOr403(req, res, 'fs:list')) return;

    const body = req.body || {};
    const rel = body.path === undefined || body.path === null ? '' : body.path;
    const recursive = Boolean(body.recursive);

    const r = resolveInWorkspace(ws.path, rel);
    if (!r.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'path rejected' });
    }
    let st;
    try {
      st = fs.statSync(r.abs);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({ error: 'not_found', detail: 'path not found' });
      }
      return res.status(400).json({ error: 'bad_request', detail: 'cannot stat path' });
    }
    if (!st.isDirectory()) {
      return res.status(400).json({ error: 'bad_request', detail: 'path is not a directory' });
    }

    const entries = [];
    const walk = (dir, prefix) => {
      let list;
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        const relName = prefix ? `${prefix}/${e.name}` : e.name;
        let size = 0;
        let mtime = null;
        let kind = 'file';
        try {
          const s = fs.lstatSync(full);
          size = s.size;
          mtime = s.mtime.toISOString();
          if (s.isDirectory()) kind = 'dir';
          else if (s.isSymbolicLink()) kind = 'symlink';
        } catch { /* ignore */ }
        entries.push({ name: relName, kind, size, mtime });
        if (recursive && kind === 'dir') walk(full, relName);
      }
    };
    walk(r.abs, '');
    req.auditSummary = {
      argsSummary: `path=${rel || '.'} recursive=${recursive}`,
      resultSummary: `entries=${entries.length}`,
    };
    res.status(200).json({ entries });
  };
}

export function makeMkdirHandler(store) {
  return (req, res) => {
    const ws = workspaceOr404(store, req, res);
    if (!ws) return;
    if (!requireScopeOr403(req, res, 'fs:write')) return;

    const body = req.body || {};
    if (typeof body.path !== 'string' || body.path.length === 0) {
      return res.status(400).json({ error: 'bad_request', detail: 'path is required' });
    }
    const parents = body.parents === undefined ? true : Boolean(body.parents);

    const r = resolveInWorkspace(ws.path, body.path);
    if (!r.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'path rejected' });
    }
    try {
      fs.mkdirSync(r.abs, { recursive: parents });
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({ error: 'not_found', detail: 'parent directory does not exist' });
      }
      if (err && err.code === 'EEXIST') {
        req.auditSummary = { argsSummary: `path=${body.path}`, resultSummary: 'exists' };
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'bad_request', detail: 'cannot create directory' });
    }
    req.auditSummary = { argsSummary: `path=${body.path}`, resultSummary: 'created' };
    res.status(200).json({ ok: true });
  };
}