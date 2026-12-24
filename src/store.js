import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

export function defaultWorkRoot() {
  return process.env.AIWB_HOST_DIR || path.join(os.homedir(), '.aiwb-host');
}

export function sha256hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateTokenPlaintext() {
  return 'aiwb_' + crypto.randomBytes(24).toString('base64url');
}

export function generateTokenId() {
  return 'tok_' + crypto.randomBytes(8).toString('hex');
}

export function generateWorkspaceId() {
  return 'ws_' + crypto.randomBytes(6).toString('hex');
}

export function generateHostId() {
  return 'host_' + crypto.randomBytes(8).toString('hex');
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export class Store {
  constructor(workRoot) {
    this.workRoot = workRoot;
    this.tokensFile = path.join(workRoot, 'tokens.json');
    this.workspacesFile = path.join(workRoot, 'workspaces.json');
    this.hostFile = path.join(workRoot, 'host.json');
    this.workspacesDir = path.join(workRoot, 'workspaces');
    fs.mkdirSync(this.workspacesDir, { recursive: true });
  }

  // ── host identity ────────────────────────────────────────────────
  getHost() {
    let host = readJson(this.hostFile, null);
    if (!host) {
      host = {
        id: generateHostId(),
        name: os.hostname(),
        owner: { displayName: os.userInfo().username },
        capabilities: ['exec', 'fs:read', 'fs:write', 'fs:list', 'serve', 'peers'],
        createdAt: new Date().toISOString(),
      };
      writeJsonAtomic(this.hostFile, host);
    }
    return host;
  }

  // ── tokens ───────────────────────────────────────────────────────
  listTokens() {
    return readJson(this.tokensFile, []);
  }

  saveTokens(tokens) {
    writeJsonAtomic(this.tokensFile, tokens);
  }

  hasTokensFile() {
    return fs.existsSync(this.tokensFile);
  }

  createToken({ name, scopes }) {
    const plaintext = generateTokenPlaintext();
    const record = {
      id: generateTokenId(),
      name: name || null,
      hash: sha256hex(plaintext),
      scopes: Array.isArray(scopes) ? scopes.slice() : [],
      createdAt: new Date().toISOString(),
    };
    const tokens = this.listTokens();
    tokens.push(record);
    this.saveTokens(tokens);
    return { record, plaintext };
  }

  findTokenByPlaintext(plaintext) {
    const hash = sha256hex(plaintext);
    return this.listTokens().find((t) => t.hash === hash) || null;
  }

  findTokenById(id) {
    return this.listTokens().find((t) => t.id === id) || null;
  }

  revokeToken(id) {
    const tokens = this.listTokens();
    const idx = tokens.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    tokens.splice(idx, 1);
    this.saveTokens(tokens);
    return true;
  }

  // ── workspaces ───────────────────────────────────────────────────
  listWorkspaces() {
    return readJson(this.workspacesFile, []);
  }

  saveWorkspaces(list) {
    writeJsonAtomic(this.workspacesFile, list);
  }

  findWorkspace(id) {
    return this.listWorkspaces().find((w) => w.id === id) || null;
  }

  createWorkspace({ id, quota, labels }) {
    const wsId = id || generateWorkspaceId();
    const rootPath = path.join(this.workspacesDir, wsId, 'root');
    fs.mkdirSync(rootPath, { recursive: true });
    const record = {
      id: wsId,
      path: rootPath,
      createdAt: new Date().toISOString(),
      quota: {
        cpu: quota?.cpu ?? 1,
        memMb: quota?.memMb ?? 512,
        diskMb: quota?.diskMb ?? 1024,
      },
      labels: labels && typeof labels === 'object' ? labels : {},
    };
    const list = this.listWorkspaces();
    list.push(record);
    this.saveWorkspaces(list);
    return record;
  }

  deleteWorkspace(id) {
    const list = this.listWorkspaces();
    const idx = list.findIndex((w) => w.id === id);
    if (idx === -1) return false;
    const [removed] = list.splice(idx, 1);
    this.saveWorkspaces(list);
    try {
      fs.rmSync(path.join(this.workspacesDir, removed.id), { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
    return true;
  }
}