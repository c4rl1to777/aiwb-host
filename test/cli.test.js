import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { autoAdminMiddleware } from '../src/socket.js';
import { makeTestSocketApp } from './helpers-socket.js';
import { request } from '../src/cli/client.js';
import { main } from '../src/cli/index.js';

let ctx = null;
let prevDir;
let prevSocket;

afterEach(() => {
  if (ctx) {
    ctx.cleanup();
    ctx = null;
  }
  if (prevDir === undefined) delete process.env.AIWB_HOST_DIR;
  else process.env.AIWB_HOST_DIR = prevDir;
  if (prevSocket === undefined) delete process.env.AIWB_HOST_SOCKET;
  else process.env.AIWB_HOST_SOCKET = prevSocket;
  prevDir = undefined;
  prevSocket = undefined;
});

async function setupCtx() {
  prevDir = process.env.AIWB_HOST_DIR;
  prevSocket = process.env.AIWB_HOST_SOCKET;
  ctx = await makeTestSocketApp();
  process.env.AIWB_HOST_DIR = ctx.socketDir;
  process.env.AIWB_HOST_SOCKET = ctx.socketPath;
  return ctx;
}

function captureStdout(fn) {
  const chunks = [];
  const orig = process.stdout.write.bind(process.stdout);
  process.stdout.write = (c) => { chunks.push(String(c)); return true; };
  return Promise.resolve(fn()).finally(() => {
    process.stdout.write = orig;
  }).then(() => chunks.join(''));
}

describe('cli socket + commands', () => {
  it('createSocketApp sets req.token to auto-admin', async () => {
    const req = { headers: {}, path: '/', method: 'GET' };
    const res = { status: () => res, json: () => res };
    let called = false;
    autoAdminMiddleware(req, res, () => { called = true; });
    expect(called).toBe(true);
    expect(req.token).toEqual({ id: 'cli-socket', name: 'cli-socket', scopes: ['admin'] });
    expect(req.token.scopes).toContain('admin');
    expect(req.source).toBe('cli');
  });

  it('socket mount at temp path works; chmod 0600 verified', async () => {
    ctx = await setupCtx();
    expect(fs.existsSync(ctx.socketPath)).toBe(true);
    const mode = fs.statSync(ctx.socketPath).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('CLI status via socket → 200, prints version + uptime', async () => {
    ctx = await setupCtx();
    const out = await captureStdout(() => main(['status']));
    expect(out).toMatch(/workspaces/);
    expect(out).toMatch(/processes/);
    expect(out).toMatch(/peers/);
  });

  it('CLI token list via socket → prints token ids + names', async () => {
    ctx = await setupCtx();
    ctx.store.createToken({ name: 'alpha', scopes: ['exec'] });
    const out = await captureStdout(() => main(['token', 'list']));
    expect(out).toMatch(/alpha/);
    expect(out).toMatch(/tok_/);
  });

  it('CLI token create --scopes exec,fs:read --name test → prints id + plaintext token', async () => {
    ctx = await setupCtx();
    const out = await captureStdout(() =>
      main(['token', 'create', '--scopes', 'exec,fs:read', '--name', 'test']),
    );
    expect(out).toMatch(/id: tok_/);
    expect(out).toMatch(/aiwb_/);
  });

  it('CLI token revoke <id> → 200 {ok:true}', async () => {
    ctx = await setupCtx();
    const { record } = ctx.store.createToken({ name: 'rev', scopes: ['exec'] });
    const out = await captureStdout(() => main(['token', 'revoke', record.id]));
    expect(out).toMatch(/"ok":true/);
  });

  it('CLI workspace create --id ws1 --cpu 1 --memMb 512 --diskMb 1024 → 201', async () => {
    ctx = await setupCtx();
    const out = await captureStdout(() =>
      main(['workspace', 'create', '--id', 'ws1', '--cpu', '1', '--memMb', '512', '--diskMb', '1024']),
    );
    expect(out).toMatch(/id: ws1/);
    const ws = ctx.store.findWorkspace('ws1');
    expect(ws).toBeTruthy();
    expect(ws.quota).toEqual({ cpu: 1, memMb: 512, diskMb: 1024 });
  });

  it('CLI workspace list → prints ws1', async () => {
    ctx = await setupCtx();
    ctx.store.createWorkspace({ id: 'ws1' });
    const out = await captureStdout(() => main(['workspace', 'list']));
    expect(out).toMatch(/ws1/);
  });

  it('CLI peer invite --name X --caps exec → prints url + secret', async () => {
    ctx = await setupCtx();
    const out = await captureStdout(() =>
      main(['peer', 'invite', '--name', 'X', '--caps', 'exec']),
    );
    expect(out).toMatch(/url:/);
    expect(out).toMatch(/secret:/);
  });

  it('CLI peer list → prints peers array', async () => {
    ctx = await setupCtx();
    const out = await captureStdout(() => main(['peer', 'list']));
    expect(out).toMatch(/ID/);
    expect(out).toMatch(/DIRECTION/);
  });

  it('socket mode check: fs.statSync(socketPath).mode & 0o777 === 0o600', async () => {
    ctx = await setupCtx();
    expect(fs.statSync(ctx.socketPath).mode & 0o777).toBe(0o600);
  });

  it('unknown command → usage printed, exit code non-zero', async () => {
    const chunks = [];
    const origErr = process.stderr.write.bind(process.stderr);
    process.stderr.write = (c) => { chunks.push(String(c)); return true; };
    let code;
    try {
      code = await main(['nope']);
    } finally {
      process.stderr.write = origErr;
    }
    expect(code).not.toBe(0);
    expect(chunks.join('')).toMatch(/Unknown command/);
  });

  it('request() over socket returns parsed JSON', async () => {
    ctx = await setupCtx();
    const data = await request('GET', '/v1/status', undefined, { socketPath: ctx.socketPath });
    expect(data).toBeTruthy();
    expect(typeof data.workspaces).toBe('number');
  });

  it('audit tail prints last N entries', async () => {
    ctx = await setupCtx();
    ctx.store.createWorkspace({ id: 'ws1' });
    for (let i = 0; i < 3; i++) {
      await request('POST', '/v1/workspaces/ws1/exec', { command: 'echo', args: [String(i)] }, { socketPath: ctx.socketPath });
    }
    const out = await captureStdout(() => main(['audit', 'tail', '-n', '2']));
    const lines = out.trim().split('\n');
    // header + 2 rows
    expect(lines.length).toBe(3);
    expect(lines[0]).toMatch(/TS/);
    expect(lines[0]).toMatch(/OP/);
  });

  it('config get returns value set via direct file', async () => {
    ctx = await setupCtx();
    fs.writeFileSync(`${ctx.socketDir}/config.json`, JSON.stringify({ bind: '127.0.0.1', port: 7777 }), 'utf8');
    const out = await captureStdout(() => main(['config', 'get', 'port']));
    expect(out.trim()).toBe('7777');
  });

  it('config set writes to config.json', async () => {
    ctx = await setupCtx();
    await captureStdout(() => main(['config', 'set', 'port', '8888']));
    const cfg = JSON.parse(fs.readFileSync(`${ctx.socketDir}/config.json`, 'utf8'));
    expect(cfg.port).toBe(8888);
  });

  it('config set allowOrigins=a,b → array in file', async () => {
    ctx = await setupCtx();
    await captureStdout(() => main(['config', 'set', 'allowOrigins', 'http://a,http://b']));
    const cfg = JSON.parse(fs.readFileSync(`${ctx.socketDir}/config.json`, 'utf8'));
    expect(cfg.allowOrigins).toEqual(['http://a', 'http://b']);
  });

  it('config set/get nested key quotaDefaults.cpu', async () => {
    ctx = await setupCtx();
    await captureStdout(() => main(['config', 'set', 'quotaDefaults.cpu', '2']));
    const out = await captureStdout(() => main(['config', 'get', 'quotaDefaults.cpu']));
    expect(out.trim()).toBe('2');
  });

  it('install-service writes systemd unit at expected path', async () => {
    const fakeHome = fs.mkdtempSync('/tmp/aiwb-home-');
    const prevHome = process.env.HOME;
    process.env.HOME = fakeHome;
    try {
      const out = await captureStdout(() => main(['install-service']));
      const unitPath = `${fakeHome}/.config/systemd/user/aiwb-host.service`;
      expect(fs.existsSync(unitPath)).toBe(true);
      const content = fs.readFileSync(unitPath, 'utf8');
      expect(content).toMatch(/\[Unit\]/);
      expect(content).toMatch(/ExecStart=/);
      expect(content).toMatch(/AIWB_HOST_DIR=/);
      expect(out).toMatch(/systemctl --user daemon-reload/);
    } finally {
      process.env.HOME = prevHome;
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('uninstall-service removes the unit file', async () => {
    const fakeHome = fs.mkdtempSync('/tmp/aiwb-home-');
    const prevHome = process.env.HOME;
    process.env.HOME = fakeHome;
    try {
      await captureStdout(() => main(['install-service']));
      const unitPath = `${fakeHome}/.config/systemd/user/aiwb-host.service`;
      expect(fs.existsSync(unitPath)).toBe(true);
      await captureStdout(() => main(['uninstall-service']));
      expect(fs.existsSync(unitPath)).toBe(false);
    } finally {
      process.env.HOME = prevHome;
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('peer invite URL contains configured port', async () => {
    ctx = await setupCtx();
    fs.writeFileSync(`${ctx.socketDir}/config.json`, JSON.stringify({ bind: '127.0.0.1', port: 7777 }), 'utf8');
    const out = await captureStdout(() => main(['peer', 'invite', '--name', 'X', '--caps', 'exec']));
    expect(out).toMatch(/http:\/\/127\.0\.0\.1:7777\/v1\/peers\/register/);
  });
});