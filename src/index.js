import fs from 'node:fs';
import path from 'node:path';
import { Store, defaultWorkRoot } from './store.js';
import { createApp } from './server.js';
import { createSocketApp, mountSocket } from './socket.js';
import { createWss, closeWss } from './ws.js';
import { readConfig } from './console/config-io.js';

export function bootstrap(workRoot = defaultWorkRoot()) {
  const store = new Store(workRoot);

  if (!store.hasTokensFile()) {
    const { plaintext } = store.createToken({ name: 'admin', scopes: ['admin'] });
    console.log(`ADMIN TOKEN (shown once — store it): ${plaintext}`);
  }

  const config = readConfig(workRoot);
  const app = createApp(store, { config, allowOrigins: config.allowOrigins });
  return { app, store, config };
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;

export function startDaemon({ port, bind, workRoot } = {}) {
  const root = workRoot ?? process.env.AIWB_HOST_ROOT ?? defaultWorkRoot();
  const { app, store, config } = bootstrap(root);
  const p = Number(port ?? process.env.PORT ?? config?.port ?? 7777);
  const b = bind ?? process.env.BIND ?? config?.bind ?? '127.0.0.1';
  if (b === '0.0.0.0' || b === '::') {
    console.warn(`[aiwb-host] WARNING: binding to ${b} exposes the host on all interfaces. Ensure a firewall or TLS proxy protects port ${p}.`);
  }

  const server = app.listen(p, b, () => {
    console.log(`aiwb-host listening on http://${b}:${p}`);
    console.log(`WebSocket: ws://${b}:${p}/ws`);
  });
  server.on('error', (err) => {
    console.error(`aiwb-host failed to bind ${b}:${p}: ${err?.code || ''} ${err?.message || err}`);
  });

  const wss = createWss(server, { store, port: p });

  let socketPath = null;
  let socketServer = null;
  if (process.platform !== 'win32') {
    socketPath = path.join(root, 'admin.sock');
    try {
      fs.rmSync(socketPath, { force: true });
      const socketApp = createSocketApp(store);
      socketServer = mountSocket(socketApp, socketPath);
      console.log(`CLI socket: ${socketPath}`);
    } catch (err) {
      console.warn(`CLI socket unavailable (${err?.message || err}); continuing with HTTP only`);
      socketPath = null;
      socketServer = null;
    }
  }

  const cleanup = () => {
    closeWss(wss);
    if (socketPath) {
      try { fs.rmSync(socketPath, { force: true }); } catch { /* ignore */ }
    }
    if (socketServer) {
      try { socketServer.close(); } catch { /* ignore */ }
    }
    try { server.close(); } catch { /* ignore */ }
  };

  process.once('SIGINT', () => { cleanup(); process.exit(0); });
  process.once('SIGTERM', () => { cleanup(); process.exit(0); });

  return { server, wss, socketServer, socketPath, store, app, cleanup };
}

if (isMain) {
  startDaemon();
}