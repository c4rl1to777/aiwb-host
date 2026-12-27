import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  bind: '127.0.0.1',
  port: 7777,
  // bind may be any address the OS can listen on: '127.0.0.1' (loopback only),
  // '0.0.0.0' (all IPv4 interfaces), '::' (all IPv6 interfaces), or a specific
  // interface address. Binding to a non-loopback address exposes the host to
  // the network — protect it with a firewall and/or TLS.
  tls: { certPath: null, keyPath: null },
  passwordHash: null,
  quotaDefaults: { cpu: 1, memMb: 512, diskMb: 1024 },
  servePolicy: { requireConfirmation: false, bindHost: '127.0.0.1' },
  peerPolicy: { autoAccept: false, allowList: [] },
  allowOrigins: ['http://localhost:5173'],
  logLevel: 'info',
  auditDetail: true,
};

export function configPath(workRoot) {
  return path.join(workRoot, 'config.json');
}

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

export function readConfig(workRoot) {
  const file = configPath(workRoot);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return cloneDefaults();
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return cloneDefaults();
  }
  return { ...cloneDefaults(), ...parsed };
}

export function writeConfig(workRoot, config) {
  const file = configPath(workRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return config;
}

export function updateConfig(workRoot, patch) {
  const current = readConfig(workRoot);
  const next = { ...current, ...patch };
  writeConfig(workRoot, next);
  return next;
}