import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolve `rel` inside `root` and verify the result stays inside `root`.
 *
 * Returns { ok: true, abs } | { ok: false, reason }.
 *
 * Steps:
 *   1) reject absolute paths (leading "/" or "\\")
 *   2) resolve(root, rel) → candidate
 *   3) realpath the candidate; if ENOENT, realpath the nearest existing
 *      ancestor and rejoin the remaining segments — this handles
 *      "write new file" and "mkdir missing dirs" without leaking the
 *      host path in the error.
 *   4) verify the resolved path has root+sep prefix (or equals root)
 *
 * `reason` is a short machine-readable code, never a host path.
 */
export function resolveInWorkspace(root, rel) {
  if (typeof root !== 'string' || root.length === 0) {
    return { ok: false, reason: 'invalid_root' };
  }
  if (rel === undefined || rel === null) rel = '';
  if (typeof rel !== 'string') {
    return { ok: false, reason: 'invalid_path' };
  }
  // Reject NUL bytes outright.
  if (rel.includes('\0')) {
    return { ok: false, reason: 'invalid_path' };
  }
  // Reject absolute paths (POSIX and Windows-style).
  if (rel.startsWith('/') || rel.startsWith('\\')) {
    return { ok: false, reason: 'absolute_path' };
  }
  // Reject Windows drive-letter style (e.g. "C:\...").
  if (/^[a-zA-Z]:[\\/]/.test(rel)) {
    return { ok: false, reason: 'absolute_path' };
  }

  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return { ok: false, reason: 'invalid_root' };
  }

  const candidate = path.resolve(realRoot, rel);

  // Resolve symlinks. If the target doesn't exist yet, walk up to the
  // nearest existing ancestor, realpath it, and rejoin the tail.
  let resolved;
  try {
    resolved = fs.realpathSync(candidate);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      return { ok: false, reason: 'invalid_path' };
    }
    resolved = realpathNearestAncestor(candidate);
    if (resolved === null) {
      return { ok: false, reason: 'invalid_path' };
    }
  }

  if (!isInside(realRoot, resolved)) {
    return { ok: false, reason: 'outside_workspace' };
  }
  return { ok: true, abs: resolved };
}

function realpathNearestAncestor(candidate) {
  let cur = candidate;
  const tail = [];
  // Walk up until we find something that exists.
  for (let i = 0; i < 64; i++) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch (err) {
      if (!err || err.code !== 'ENOENT') return null;
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
  return null;
}

function isInside(root, target) {
  if (target === root) return true;
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix);
}

/**
 * Convenience: resolve a workspace-relative path, returning the absolute
 * path or throwing a tagged error the handlers can translate to 403.
 */
export function resolveOrThrow(root, rel) {
  const r = resolveInWorkspace(root, rel);
  if (!r.ok) {
    const err = new Error('path rejected');
    err.code = 'PATH_REJECTED';
    err.reason = r.reason;
    throw err;
  }
  return r.abs;
}