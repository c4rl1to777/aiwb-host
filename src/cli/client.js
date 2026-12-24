import http from 'node:http';
import path from 'node:path';
import os from 'node:os';

export function defaultSocketPath() {
  if (process.env.AIWB_HOST_SOCKET) return process.env.AIWB_HOST_SOCKET;
  const dir = process.env.AIWB_HOST_DIR || path.join(os.homedir(), '.aiwb-host');
  return path.join(dir, 'admin.sock');
}

/**
 * Issue a request over the local Unix socket. Resolves with the parsed JSON
 * body on 2xx; rejects with { status, ...body } on 4xx/5xx, or with a
 * helpful Error when the socket is missing.
 */
export function request(method, urlPath, body, options = {}) {
  const socketPath = options.socketPath || defaultSocketPath();
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    const req = http.request(
      { socketPath, method, path: urlPath, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          if (raw.length > 0) {
            try { parsed = JSON.parse(raw); } catch { parsed = { raw }; }
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const err = new Error(parsed?.detail || parsed?.error || `HTTP ${res.statusCode}`);
            err.status = res.statusCode;
            err.body = parsed;
            reject(err);
          }
        });
      },
    );
    req.on('error', (err) => {
      if (err && err.code === 'ENOENT') {
        const e = new Error(
          `aiwb-host daemon not running (socket not found at ${socketPath}).\n` +
          `Start with: aiwb-host start`,
        );
        e.code = 'ENOENT';
        return reject(e);
      }
      reject(err);
    });
    if (payload) req.write(payload);
    req.end();
  });
}