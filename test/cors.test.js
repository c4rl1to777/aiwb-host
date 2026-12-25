import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createApp } from '../src/server.js';

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aiwb-cors-'));
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function req(port, { method = 'GET', path: p = '/v1/health', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    r.end();
  });
}

test('readAllowOrigins: top-level options.allowOrigins', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { allowOrigins: ['http://a.example'] });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://a.example' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://a.example');
  } finally {
    server.close();
  }
});

test('readAllowOrigins: nested options.config.allowOrigins', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { config: { allowOrigins: ['http://b.example'] } });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://b.example' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://b.example');
  } finally {
    server.close();
  }
});

test('readAllowOrigins: deeply nested options.options.config.allowOrigins', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { options: { config: { allowOrigins: ['http://c.example'] } } });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://c.example' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://c.example');
  } finally {
    server.close();
  }
});

test('readAllowOrigins: store.readConfig() fallback', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  store.readConfig = () => ({ allowOrigins: ['http://d.example'] });
  const app = createApp(store, {});
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://d.example' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://d.example');
  } finally {
    server.close();
  }
});

test('readAllowOrigins: store.readConfig() nested options.config fallback', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  store.readConfig = () => ({ options: { config: { allowOrigins: ['http://e.example'] } } });
  const app = createApp(store, {});
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://e.example' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://e.example');
  } finally {
    server.close();
  }
});

test('CORS: disallowed origin gets no ACAO header', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { allowOrigins: ['http://allowed.example'] });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, { headers: { Origin: 'http://evil.example' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.headers['vary'], 'Origin');
  } finally {
    server.close();
  }
});

test('CORS: preflight OPTIONS returns 204 with allow headers', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { allowOrigins: ['http://allowed.example'] });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, {
      method: 'OPTIONS',
      path: '/v1/health',
      headers: {
        Origin: 'http://allowed.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers['access-control-allow-origin'], 'http://allowed.example');
    assert.match(res.headers['access-control-allow-methods'], /POST/);
    assert.match(res.headers['access-control-allow-headers'], /Authorization/);
  } finally {
    server.close();
  }
});

test('CORS: no Origin header means no CORS headers', async () => {
  const root = tmpRoot();
  const store = new Store(root);
  const app = createApp(store, { allowOrigins: ['http://allowed.example'] });
  const { server, port } = await listen(app);
  try {
    const res = await req(port, {});
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  } finally {
    server.close();
  }
});