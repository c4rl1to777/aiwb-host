import http from 'node:http';
import { WebSocketServer } from 'ws';

const HOP_BY_HOP = new Set([
  'connection',
  'upgrade',
  'transfer-encoding',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
]);

const BINARY_CONTENT_TYPE_RE = /^(application\/octet-stream|image\/|video\/|audio\/|application\/pdf|application\/zip|application\/gzip)/i;

function isBinaryContentType(ct) {
  if (!ct || typeof ct !== 'string') return false;
  return BINARY_CONTENT_TYPE_RE.test(ct.trim());
}

function sendError(ws, id, status, detail) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify({
    id: id ?? null,
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ error: status === 400 ? 'bad_request' : 'internal_error', detail }),
  }));
}

function parseSubprotocols(header) {
  if (!header || typeof header !== 'string') return [];
  return header.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Forward one frame through the loopback HTTP server.
 * Returns { status, headers, body, bodyEncoding }.
 */
function forward(frame, token, port) {
  return new Promise((resolve, reject) => {
    const method = String(frame.method || 'GET').toUpperCase();
    const reqPath = typeof frame.path === 'string' && frame.path.length ? frame.path : '/';

    const headers = {};
    if (frame.headers && typeof frame.headers === 'object') {
      for (const [k, v] of Object.entries(frame.headers)) {
        if (v === undefined || v === null) continue;
        if (HOP_BY_HOP.has(k.toLowerCase())) continue;
        headers[k] = String(v);
      }
    }

    const hasAuth = Object.keys(headers).some((k) => k.toLowerCase() === 'authorization');
    if (!hasAuth) headers['authorization'] = `Bearer ${token}`;

    const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
    const body = typeof frame.body === 'string' ? frame.body : undefined;
    if (body !== undefined && !hasContentType) headers['content-type'] = 'application/json';

    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: reqPath,
      headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const ct = res.headers['content-type'];
        const binary = isBinaryContentType(ct);
        const outHeaders = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === undefined) continue;
          outHeaders[k] = Array.isArray(v) ? v.join(', ') : String(v);
        }
        resolve({
          status: res.statusCode || 500,
          headers: outHeaders,
          body: binary ? buf.toString('base64') : buf.toString('utf8'),
          bodyEncoding: binary ? 'base64' : 'utf8',
        });
      });
    });

    req.on('error', (err) => reject(err));

    if (body !== undefined) req.write(body);
    req.end();
  });
}

/**
 * Attach a WebSocket transport to an existing http.Server.
 *
 * This is a thin transport wrapper around the existing HTTP API — NOT a
 * pub/sub relay. Each WS frame is an HTTP request; the response frame is
 * the HTTP response. Auth is presented at open time via the
 * `Sec-WebSocket-Protocol: bearer, <token>` subprotocol and forwarded to
 * the router as a normal Authorization header, so all existing scope
 * checks apply unchanged.
 *
 * TODO(v2): streaming responses ({ id, chunk, final }) for long-running
 * handlers. v1 is unary only.
 */
export function createWss(httpServer, { store, port } = {}) {
  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => {
      // Echo back 'bearer' so the client's `new WebSocket(url, ['bearer', token])`
      // handshake succeeds. The token itself is not echoed.
      for (const p of protocols) {
        if (p === 'bearer') return 'bearer';
      }
      return false;
    },
  });

  httpServer.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch {
      return;
    }
    if (url.pathname !== '/ws') return; // don't intercept other upgrades
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    const protos = parseSubprotocols(req.headers['sec-websocket-protocol']);
    if (protos[0] !== 'bearer' || !protos[1]) {
      ws.close(4401, 'missing bearer subprotocol');
      return;
    }
    const tokenPlaintext = protos[1];
    const record = store ? store.findTokenByPlaintext(tokenPlaintext) : null;
    if (!record) {
      ws.close(4401, 'invalid token');
      return;
    }

    const listenPort = port ?? (httpServer.address() && httpServer.address().port);

    ws.on('message', async (data) => {
      let frame;
      try {
        frame = JSON.parse(data.toString());
      } catch {
        return sendError(ws, null, 400, 'invalid json');
      }
      if (!frame || typeof frame !== 'object' || typeof frame.method !== 'string' || typeof frame.path !== 'string') {
        return sendError(ws, frame?.id ?? null, 400, 'frame must have string method and path');
      }
      try {
        const result = await forward(frame, tokenPlaintext, listenPort);
        if (ws.readyState !== ws.OPEN) return;
        const out = {
          id: frame.id,
          status: result.status,
          headers: result.headers,
          body: result.body,
        };
        if (result.bodyEncoding === 'base64') out.bodyEncoding = 'base64';
        ws.send(JSON.stringify(out));
      } catch (err) {
        sendError(ws, frame.id ?? null, 500, err?.message || 'forward failed');
      }
    });
  });

  return wss;
}

export function closeWss(wss) {
  if (!wss) return;
  for (const client of wss.clients) {
    try { client.close(1001, 'shutdown'); } catch { /* ignore */ }
  }
  try { wss.close(); } catch { /* ignore */ }
}