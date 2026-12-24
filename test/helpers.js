import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createApp } from '../src/server.js';

export function makeTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aiwb-host-test-'));
}

export function makeTestApp() {
  const workRoot = makeTempRoot();
  const store = new Store(workRoot);
  const app = createApp(store);
  return { app, store, workRoot };
}

export function mintToken(store, scopes, name = 'test') {
  const { record, plaintext } = store.createToken({ name, scopes });
  return { record, plaintext };
}