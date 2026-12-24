import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function hostDir() {
  return process.env.AIWB_HOST_DIR || path.join(os.homedir(), '.aiwb-host');
}

function configPath() {
  return path.join(hostDir(), 'config.json');
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') return {};
    throw err;
  }
}

function writeConfig(cfg) {
  const file = configPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function getPath(obj, key) {
  const parts = key.split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

function setPath(obj, key, value) {
  const parts = key.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] === null || cur[p] === undefined || typeof cur[p] !== 'object') {
      cur[p] = {};
    }
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function coerce(key, raw) {
  if (key === 'allowOrigins') {
    return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (key === 'port' || key.endsWith('.cpu') || key.endsWith('.memMb') || key.endsWith('.diskMb')) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  return raw;
}

export async function run(argv) {
  const sub = argv[0];
  if (sub === 'get') return get(argv.slice(1));
  if (sub === 'set') return set(argv.slice(1));
  process.stderr.write('Usage: aiwb-host config <get|set>\n');
  return 1;
}

async function get(argv) {
  const key = argv[0];
  const cfg = readConfig();
  if (!key) {
    process.stdout.write(JSON.stringify(cfg, null, 2) + '\n');
    return 0;
  }
  const value = getPath(cfg, key);
  if (value === undefined) {
    process.stderr.write(`config key not set: ${key}\n`);
    return 1;
  }
  if (typeof value === 'object' && value !== null) {
    process.stdout.write(JSON.stringify(value, null, 2) + '\n');
  } else {
    process.stdout.write(String(value) + '\n');
  }
  return 0;
}

async function set(argv) {
  const key = argv[0];
  const raw = argv[1];
  if (!key || raw === undefined) {
    process.stderr.write('Usage: aiwb-host config set <key> <value>\n');
    return 1;
  }
  const cfg = readConfig();
  setPath(cfg, key, coerce(key, raw));
  writeConfig(cfg);
  process.stdout.write(`${key} = ${JSON.stringify(getPath(cfg, key))}\n`);
  return 0;
}