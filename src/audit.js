import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const AUDIT_MAX_SUMMARY = 200;
export const AUDIT_MAX_DETAIL = 4000;

export function generateAuditId() {
  return 'aud_' + crypto.randomBytes(8).toString('hex');
}

export function auditDir(workRoot) {
  return path.join(workRoot, 'audit');
}

export function auditFileForDate(workRoot, date) {
  const d = date instanceof Date ? date : new Date(date);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return path.join(auditDir(workRoot), `${yyyy}-${mm}-${dd}.jsonl`);
}

export function truncateSummary(value) {
  if (value === undefined || value === null) return '';
  const s = typeof value === 'string' ? value : String(value);
  if (s.length <= AUDIT_MAX_SUMMARY) return s;
  return s.slice(0, AUDIT_MAX_SUMMARY);
}

export function truncateDetail(value) {
  if (value === undefined || value === null) return '';
  const s = typeof value === 'string' ? value : String(value);
  if (s.length <= AUDIT_MAX_DETAIL) return s;
  return s.slice(0, AUDIT_MAX_DETAIL);
}

/**
 * Append one audit entry to the daily JSONL file.
 * Returns the entry that was written.
 */
export function writeAuditEntry(workRoot, entry) {
  const ts = entry.ts || new Date().toISOString();
  const record = {
    id: entry.id || generateAuditId(),
    ts,
    op: entry.op,
    workspaceId: entry.workspaceId ?? null,
    tokenId: entry.tokenId ?? null,
    source: entry.source ?? 'workbench',
    argsSummary: truncateSummary(entry.argsSummary),
    resultSummary: truncateSummary(entry.resultSummary),
    durationMs: Number.isFinite(entry.durationMs) ? entry.durationMs : 0,
    status: entry.status === 'error' ? 'error' : 'ok',
  };
  if (entry.detail !== undefined && entry.detail !== null && entry.detail !== '') {
    record.detail = truncateDetail(entry.detail);
  }
  if (entry.error !== undefined && entry.error !== null && entry.error !== '') {
    record.error = truncateSummary(entry.error);
  }
  const file = auditFileForDate(workRoot, ts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

function listAuditFiles(workRoot) {
  const dir = auditDir(workRoot);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw err;
  }
  return names
    .filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n))
    .sort()
    .map((n) => ({ name: n, date: n.slice(0, 10), abs: path.join(dir, n) }));
}

function dateKeyOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Query the audit log.
 * Filters: since, until (ISO), workspaceId, op, tokenId, source, limit.
 * Returns entries sorted descending by ts.
 */
export function queryAudit(workRoot, filters = {}) {
  const sinceMs = filters.since ? new Date(filters.since).getTime() : null;
  const untilMs = filters.until ? new Date(filters.until).getTime() : null;
  const sinceKey = filters.since ? dateKeyOf(filters.since) : null;
  const untilKey = filters.until ? dateKeyOf(filters.until) : null;

  let limit = Number.isFinite(filters.limit) ? Math.floor(filters.limit) : 100;
  if (limit <= 0) limit = 100;
  if (limit > 1000) limit = 1000;

  const files = listAuditFiles(workRoot).filter((f) => {
    if (sinceKey && f.date < sinceKey) return false;
    if (untilKey && f.date > untilKey) return false;
    return true;
  });

  const entries = [];
  for (const f of files) {
    let raw;
    try {
      raw = fs.readFileSync(f.abs, 'utf8');
    } catch {
      continue;
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (filters.workspaceId && e.workspaceId !== filters.workspaceId) continue;
      if (filters.op && e.op !== filters.op) continue;
      if (filters.tokenId && e.tokenId !== filters.tokenId) continue;
      if (filters.source && e.source !== filters.source) continue;
      if (filters.status && e.status !== filters.status) continue;
      const tsMs = new Date(e.ts).getTime();
      if (sinceMs !== null && !Number.isNaN(sinceMs) && tsMs < sinceMs) continue;
      if (untilMs !== null && !Number.isNaN(untilMs) && tsMs > untilMs) continue;
      entries.push(e);
    }
  }

  entries.sort((a, b) => {
    const ta = new Date(a.ts).getTime();
    const tb = new Date(b.ts).getTime();
    if (tb !== ta) return tb - ta;
    return String(b.id).localeCompare(String(a.id));
  });

  return entries.slice(0, limit);
}

/**
 * Express middleware factory.
 * Records an audit entry AFTER the response is sent, using
 * req.auditSummary = { argsSummary, resultSummary } set by the handler.
 * The op name is derived from req.auditOp (set by the route) or a fallback.
 */
export function auditLog(store, opResolver) {
  return (req, res, next) => {
    const started = Date.now();
    let recorded = false;

    const record = () => {
      if (recorded) return;
      recorded = true;
      const op = req.auditOp || (typeof opResolver === 'function' ? opResolver(req) : null);
      if (!op) return;
      const summary = req.auditSummary || {};
      const status = res.statusCode >= 400 ? 'error' : 'ok';
      let detail = summary.detail;
      if (detail === undefined && req.auditDetail !== undefined) detail = req.auditDetail;
      if (detail === undefined && req.auditError !== undefined) detail = req.auditError;
      try {
        writeAuditEntry(store.workRoot, {
          op,
          workspaceId: req.params?.id ?? req.auditWorkspaceId ?? null,
          tokenId: req.token?.id ?? null,
          source: req.auditSource || 'workbench',
          argsSummary: summary.argsSummary ?? '',
          resultSummary: summary.resultSummary ?? '',
          detail: detail === undefined ? undefined : (typeof detail === 'string' ? detail : JSON.stringify(detail)),
          error: req.auditError ?? summary.error,
          durationMs: Date.now() - started,
          status,
        });
      } catch {
        // never let audit failure break the response
      }
    };

    res.on('finish', record);
    res.on('close', record);
    next();
  };
}