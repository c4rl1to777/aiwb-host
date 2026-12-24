import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createSocketApp, mountSocket } from '../src/socket.js';

export function makeTempSocketRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aiwb-host-sock-'));
}

export async function makeTestSocketApp() {
  const workRoot = makeTempSocketRoot();
  const store = new Store(workRoot);
  const socketPath = path.join(workRoot, 'admin.sock');
  const app = createSocketApp(store);
  const server = mountSocket(app, socketPath);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  // mountSocket chmods in its listen callback; wait a tick to be safe.
  await new Promise((r) => setTimeout(r, 10));
  const cleanup = () => {
    try { server.close(); } catch { /* ignore */ }
    try { fs.rmSync(socketPath, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  };
  return { app, server, socketPath, socketDir: workRoot, store, workRoot, cleanup };
}