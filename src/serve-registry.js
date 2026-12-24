import crypto from 'node:crypto';

export function generateServeId() {
  return 'sv_' + crypto.randomBytes(12).toString('base64url');
}

/**
 * In-memory registry of running serves.
 * Map<serveId, {
 *   serveId, workspaceId, port, pid, startedAt,
 *   command, args, readinessPath, workspacePath
 * }>
 */
export class ServeRegistry {
  constructor() {
    this.map = new Map();
  }

  add(record) {
    this.map.set(record.serveId, record);
    return record;
  }

  get(serveId) {
    return this.map.get(serveId) || null;
  }

  delete(serveId) {
    return this.map.delete(serveId);
  }

  listByWorkspace(workspaceId) {
    const out = [];
    for (const rec of this.map.values()) {
      if (rec.workspaceId === workspaceId) out.push(rec);
    }
    return out;
  }

  listAll() {
    return Array.from(this.map.values());
  }

  size() {
    return this.map.size;
  }
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

export function killProcessGroup(pid, signal) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Stop a serve record: SIGTERM group, wait up to 2s, then SIGKILL.
 * Resolves when the process is gone (or after SIGKILL attempt).
 */
export async function stopServeRecord(record, { graceMs = 2000, pollMs = 50 } = {}) {
  const pid = record.pid;
  if (!isProcessAlive(pid)) return;

  killProcessGroup(pid, 'SIGTERM');

  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return;
    await new Promise((r) => setTimeout(r, pollMs));
  }

  if (isProcessAlive(pid)) {
    killProcessGroup(pid, 'SIGKILL');
    // Give the kernel a moment to reap.
    const killDeadline = Date.now() + 500;
    while (Date.now() < killDeadline) {
      if (!isProcessAlive(pid)) return;
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

/**
 * Stop every serve belonging to a workspace. Used by workspace delete.
 */
export async function stopAllServesForWorkspace(registry, workspaceId) {
  const records = registry.listByWorkspace(workspaceId);
  for (const rec of records) {
    await stopServeRecord(rec);
    registry.delete(rec.serveId);
  }
  return records.length;
}