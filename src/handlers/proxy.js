
import http from 'node:http';
import { canSeeWorkspace, hasAnyScope, hasScope } from '../auth.js';
import { isProcessAlive } from '../serve-registry.js';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const MAX_BODY_BYTES = 50 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 30000;

function readAllowOrigins(options) {
  if (Array.isArray(options?.allowOrigins)) return options.allowOrigins;
  if (Array.isArray(options?.config?.allowOrigins)) return options.config.allowOrigins;
  if (Array.isArray(options?.options?.config?.allowOrigins)) return options.options.config.allowOrigins;
  return [];
}

function applyCors(req, res, options) {
  const origin = req.headers.origin;
  if (!origin) return false;
  const allow = readAllowOrigins(options);
  if (!allow.includes(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
  res.setHeader('Access-Control-Max-Age', '600');
  res.setHeader('Vary', 'Origin');
  return true;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error('payload too large');
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function buildUpstreamHeaders(req) {
  const out = {};
  for (const [k, v] of Object.entries(req.headers)) {
    const lower = k.toLowerCase();
    if (lower === 'authorization' || lower === 'cookie') continue;
    if (HOP_BY_HOP.has(lower)) continue;
    if (lower === 'host') continue;
    if (lower === 'content-length') continue;
    out[k] = v;
  }
  const clientIp = req.ip || req.socket?.remoteAddress || '';
  if (clientIp) out['X-Forwarded-For'] = clientIp;
  out['X-Forwarded-Proto'] = req.secure ? 'https' : 'http';
  if (req.headers.host) out['X-Forwarded-Host'] = req.headers.host;
  return out;
}

function forwardRequest({ port, method, path, headers, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers,
        timeout: UPSTREAM_TIMEOUT_MS,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 502,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy();
      const err = new Error('upstream timeout');
      err.code = 'UPSTREAM_TIMEOUT';
      reject(err);
    });
    req.on('error', (err) => reject(err));
    if (body && body.length > 0) req.write(body);
    req.end();
  });
}

export function makeProxyHandler(store, registry, options = {}) {
  return async (req, res) => {
    const { workspaceId, serveId } = req.params;
    const rest = req.params.splat ?? '';

    // ── CORS preflight (before auth) ────────────────────────────────
    // Browsers never send Authorization on a preflight OPTIONS, so the
    // preflight must be answered before the auth check or the browser
    // reports a CORS failure instead of the real 401.
    const origin = req.headers.origin;
    const acrm = req.headers['access-control-request-method'];
    if (req.method === 'OPTIONS' && origin && acrm) {
      applyCors(req, res, options);
      return res.status(204).end();
    }

    // ── auth ────────────────────────────────────────────────────────
    if (!req.token) {
      applyCors(req, res, options);
      return res.status(401).json({ error: 'unauthorized', detail: 'Missing or invalid bearer token' });
    }
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    const allowed = isGet
      ? hasAnyScope(req.token, ['serve', 'admin', 'fs:read'])
      : hasAnyScope(req.token, ['serve', 'admin']);
    if (!allowed) {
      applyCors(req, res, options);
      return res.status(403).json({
        error: 'forbidden',
        detail: isGet
          ? 'Token lacks required scope: serve, admin, or fs:read'
          : 'Token lacks required scope: serve or admin',
      });
    }
    if (!canSeeWorkspace(req.token, workspaceId)) {
      applyCors(req, res, options);
      return res.status(404).json({ error: 'serve_not_found', detail: 'Serve not found' });
    }

    // ── lookup ──────────────────────────────────────────────────────
    const record = registry.get(serveId);
    if (!record || record.workspaceId !== workspaceId) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] proxy serve_not_found ws=${workspaceId} serveId=${serveId}`);
      applyCors(req, res, options);
      return res.status(404).json({ error: 'serve_not_found', detail: `Serve not found: ${serveId}` });
    }
    if (!isProcessAlive(record.pid)) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] proxy upstream_down ws=${workspaceId} serveId=${serveId} pid=${record.pid}`);
      applyCors(req, res, options);
      return res.status(404).json({ error: 'upstream_down', detail: 'Serve process is not running' });
    }

    // ── body ────────────────────────────────────────────────────────
    let body = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      try {
        body = await readBody(req);
      } catch (err) {
        applyCors(req, res, options);
        if (err && err.code === 'PAYLOAD_TOO_LARGE') {
          return res.status(413).json({ error: 'payload_too_large', detail: 'Request body exceeds 50MB' });
        }
        return res.status(400).json({ error: 'bad_request', detail: err.message });
      }
    }

    // ── forward ─────────────────────────────────────────────────────
    const qsIndex = req.originalUrl.indexOf('?');
    const query = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
    const upstreamPath = '/' + rest + query;

    const headers = buildUpstreamHeaders(req);
    if (body && body.length > 0) headers['Content-Length'] = String(body.length);

    let upstream;
    try {
      upstream = await forwardRequest({
        port: record.port,
        method: req.method,
        path: upstreamPath,
        headers,
        body,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] proxy upstream error ws=${workspaceId} serveId=${serveId} port=${record.port} path=${upstreamPath}: ${err?.code || ''} ${err?.message || err}`);
      applyCors(req, res, options);
      if (err && err.code === 'UPSTREAM_TIMEOUT') {
        return res.status(504).json({ error: 'upstream_timeout', detail: 'Upstream did not respond in time' });
      }
      return res.status(502).json({ error: 'upstream_unavailable', detail: err?.message || 'Upstream unavailable' });
    }

    // ── response ────────────────────────────────────────────────────
    // Copy upstream headers first, then apply our CORS headers last so the
    // upstream cannot clobber (or omit) them.
    for (const [k, v] of Object.entries(upstream.headers)) {
      const lower = k.toLowerCase();
      if (HOP_BY_HOP.has(lower)) continue;
      if (lower === 'content-length') continue;
      if (lower.startsWith('access-control-')) continue;
      try {
        res.setHeader(k, v);
      } catch {
        // ignore invalid header values
      }
    }
    applyCors(req, res, options);
    res.status(upstream.status);
    res.end(upstream.body);
  };
}
