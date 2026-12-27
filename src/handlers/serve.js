import net from 'node:net';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { canSeeWorkspace, hasAnyScope } from '../auth.js';
import { resolveInWorkspace } from '../util/path.js';
import {
  generateServeId,
  isProcessAlive,
  killProcessGroup,
  stopServeRecord,
} from '../serve-registry.js';

const HOST_OVERRIDE_ENV = ['PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'NODE_OPTIONS'];

function hostBaseEnv() {
  const env = { ...process.env };
  for (const k of HOST_OVERRIDE_ENV) delete env[k];
  return env;
}

function hostForcedEnv() {
  return {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    LD_PRELOAD: '',
    LD_LIBRARY_PATH: '',
    NODE_OPTIONS: '',
  };
}

function buildEnv(callerEnv, port) {
  const merged = { ...hostBaseEnv() };
  if (callerEnv && typeof callerEnv === 'object') {
    for (const [k, v] of Object.entries(callerEnv)) {
      if (typeof v === 'string') merged[k] = v;
    }
  }
  Object.assign(merged, hostForcedEnv());
  merged.PORT = String(port);
  return merged;
}

/**
 * Best-effort scan of argv for a bare port number (e.g. `http.server 9091`,
 * `--port 9091`, `-p 9091`). Returns the first plausible port found, or null.
 * Used only to emit a diagnostic warning — never to override the host port.
 */
function findHardcodedPort(args) {
  if (!Array.isArray(args)) return null;
  const isPort = (s) => /^\d{2,5}$/.test(s) && Number(s) >= 1 && Number(s) <= 65535;
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (isPort(a)) return Number(a);
    const m = /^(?:--port|-p)=(\d{2,5})$/.exec(a);
    if (m) return Number(m[1]);
    if ((a === '--port' || a === '-p') && i + 1 < args.length && isPort(String(args[i + 1]))) {
      return Number(args[i + 1]);
    }
  }
  return null;
}

function pickFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : null;
      srv.close(() => {
        if (port) resolve(port);
        else reject(new Error('could not determine free port'));
      });
    });
  });
}

function probeOnce(port, readinessPath, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: readinessPath || '/',
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve({ ok: res.statusCode !== undefined && res.statusCode < 500, status: res.statusCode });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, reason: 'timeout' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, reason: err.code || 'error', message: err.message });
    });
    req.end();
  });
}

/**
 * Best-effort diagnostic: is anything listening on 127.0.0.1:port at all?
 * Distinguishes "child never bound" from "child bound but readiness path 5xx".
 */
function probeTcp(port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch { /* ignore */ }
      resolve(result);
    };
    sock.setTimeout(timeoutMs, () => finish({ open: false, reason: 'timeout' }));
    sock.on('connect', () => finish({ open: true }));
    sock.on('error', (err) => finish({ open: false, reason: err.code || 'error', message: err.message }));
  });
}

async function waitForReadiness(port, readinessPath, deadlineMs, isAlive, onAttempt) {
  const deadline = Date.now() + deadlineMs;
  let attempts = 0;
  let lastReason = null;
  let lastMessage = null;
  while (Date.now() < deadline) {
    if (!isAlive()) {
      return { ok: false, reason: 'process_exited', attempts, lastReason, lastMessage };
    }
    attempts += 1;
    const r = await probeOnce(port, readinessPath, 1000);
    if (r.ok) return { ok: true, status: r.status, attempts };
    lastReason = r.reason || null;
    lastMessage = r.message || null;
    if (typeof onAttempt === 'function') {
      try { onAttempt({ attempts, reason: lastReason, message: lastMessage }); } catch { /* ignore */ }
    }
    await new Promise((res) => setTimeout(res, 100));
  }
  return { ok: false, reason: 'timeout', attempts, lastReason, lastMessage };
}

/**
 * Linux-only bind-address check via `ss -tlnp`.
 * Returns:
 *   { checked: true, loopbackOnly: boolean, raw: string }
 *   { checked: false, reason: string }
 */
function checkBindAddress(port) {
  if (process.platform !== 'linux') {
    return { checked: false, reason: 'non_linux' };
  }
  let raw;
  try {
    raw = execFileSync('ss', ['-tlnp'], { encoding: 'utf8', timeout: 2000 });
  } catch (err) {
    return { checked: false, reason: 'ss_unavailable' };
  }
  const needle = `:${port} `;
  const lines = raw.split('\n').filter((l) => l.includes(needle));
  if (lines.length === 0) {
    return { checked: false, reason: 'no_match' };
  }
  let sawLoopback = false;
  let sawWildcard = false;
  for (const line of lines) {
    // ss output columns: State Recv-Q Send-Q Local:Port Peer:Port Process
    const parts = line.trim().split(/\s+/);
    const local = parts[3] || '';
    if (local.startsWith('127.0.0.1:') || local.startsWith('[::1]:')) {
      sawLoopback = true;
    } else if (local.startsWith('0.0.0.0:') || local.startsWith('*:') || local.startsWith('[::]:')) {
      sawWildcard = true;
    }
  }
  if (sawWildcard && !sawLoopback) {
    return { checked: true, loopbackOnly: false, raw: lines.join('\n') };
  }
  return { checked: true, loopbackOnly: true, raw: lines.join('\n') };
}

function enforceLoopbackEnabled(options) {
  const policy = options?.servePolicy || {};
  if (typeof policy.enforceLoopback === 'boolean') return policy.enforceLoopback;
  return process.platform === 'linux';
}

/**
 * The host's own listen address. When the host is bound to a non-loopback
 * address (e.g. inside a container where the host must be reachable from
 * outside), a served process binding to 0.0.0.0 is not a leak — it is the
 * only way the proxy can reach it from another network namespace. In that
 * case we skip the loopback-only bind check.
 */
function hostBoundToLoopback(options) {
  const bind = options?.bind ?? options?.config?.bind ?? process.env.BIND ?? '127.0.0.1';
  return bind === '127.0.0.1' || bind === '::1' || bind === 'localhost';
}

export function makeStartServeHandler(store, registry, options = {}) {
  return async (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (!hasAnyScope(req.token, ['serve', 'admin'])) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: serve' });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }

    const body = req.body || {};
    if (typeof body.command !== 'string' || body.command.length === 0) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start rejected: command is required (ws=${id}) body=${JSON.stringify(body)}`);
      return res.status(400).json({ error: 'bad_request', detail: 'command is required' });
    }
    const args = Array.isArray(body.args) ? body.args.map(String) : [];
    const readinessPath = typeof body.readinessPath === 'string' && body.readinessPath.length
      ? body.readinessPath
      : '/';
    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.start request ws=${id} body=${JSON.stringify({ command: body.command, args, port: body.port, cwd: body.cwd, readinessPath, readinessTimeoutMs: body.readinessTimeoutMs })}`);
    const readinessTimeoutMs = Number.isFinite(body.readinessTimeoutMs) && body.readinessTimeoutMs > 0
      ? body.readinessTimeoutMs
      : 15000;

    const cwdRel = body.cwd === undefined || body.cwd === null ? '.' : body.cwd;
    const cwdRes = resolveInWorkspace(ws.path, cwdRel);
    if (!cwdRes.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start cwd rejected ws=${id} cwd=${JSON.stringify(cwdRel)}`);
      return res.status(403).json({ error: 'forbidden', detail: 'cwd rejected' });
    }

    // The host ALWAYS assigns the port. A caller-supplied `port` is ignored
    // (and logged) because the readiness probe and the proxy both target the
    // host-assigned port — a server that hardcodes its own port will bind
    // somewhere the host never looks, and readiness will time out.
    let port;
    try {
      port = await pickFreePort();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[aiwb-host] serve.start pickFreePort failed ws=${id}:`, err?.stack || err);
      return res.status(500).json({ error: 'internal_error', detail: err.message });
    }
    if (body.port !== undefined && body.port !== null) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start ignoring caller-supplied port=${JSON.stringify(body.port)} ws=${id}; host assigned port=${port}. The server must bind $PORT (or ${port}).`);
    }

    const env = buildEnv(body.env, port);
    // When the host is bound to a non-loopback address (e.g. inside a
    // container), tell the served process to bind all interfaces so the
    // proxy can reach it. Otherwise keep it on loopback.
    if (!hostBoundToLoopback(options)) {
      env.HOST = '0.0.0.0';
    }

    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.start ws=${id} cmd=${body.command} args=${JSON.stringify(args)} cwd=${cwdRes.abs} port=${port} readinessPath=${readinessPath} timeoutMs=${readinessTimeoutMs} envKeys=${JSON.stringify(Object.keys(body.env || {}))} PATH=${env.PATH}`);

    // Warn early if the command line appears to hardcode a port that differs
    // from the host-assigned one. This is the #1 cause of readiness timeouts:
    // the child binds 9091 while the host probes 45471.
    const hardcodedPort = findHardcodedPort(args);
    if (hardcodedPort !== null && hardcodedPort !== port) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start WARNING ws=${id}: args appear to hardcode port ${hardcodedPort} but the host assigned ${port}. The server will bind ${hardcodedPort} and readiness will fail. Use $PORT (e.g. sh -c 'exec <cmd> --port "$PORT"') instead.`);
    }

    let child;
    try {
      child = spawn(body.command, args, {
        cwd: cwdRes.abs,
        env,
        shell: false,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[aiwb-host] serve.start spawn threw ws=${id} cmd=${body.command}:`, err?.stack || err);
      return res.status(400).json({ error: 'bad_request', detail: err.message });
    }

    let exited = false;
    let exitCode = null;
    let exitSignal = null;
    let spawnError = null;

    child.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error(`[aiwb-host] serve.start child error ws=${id} cmd=${body.command} code=${err?.code || ''} errno=${err?.errno ?? ''} syscall=${err?.syscall || ''}:`, err?.message || err);
      spawnError = err;
      exited = true;
    });
    child.on('exit', (code, signal) => {
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start child exit ws=${id} cmd=${body.command} code=${code} signal=${signal}`);
      exited = true;
      exitCode = code;
      exitSignal = signal;
    });

    // Drain pipes so the child doesn't block on a full buffer, and keep a
    // bounded tail of output for diagnostics when readiness fails.
    const OUTPUT_TAIL_BYTES = 4096;
    let stdoutTail = '';
    let stderrTail = '';
    const appendTail = (cur, chunk) => {
      const next = cur + chunk;
      return next.length > OUTPUT_TAIL_BYTES ? next.slice(next.length - OUTPUT_TAIL_BYTES) : next;
    };
    child.stdout?.on('data', (d) => {
      const s = d.toString('utf8');
      stdoutTail = appendTail(stdoutTail, s);
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start stdout ws=${id} port=${port}: ${s.trimEnd()}`);
    });
    child.stderr?.on('data', (d) => {
      const s = d.toString('utf8');
      stderrTail = appendTail(stderrTail, s);
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start stderr ws=${id} port=${port}: ${s.trimEnd()}`);
    });
    // Surface spawn-level failures (ENOENT, EACCES) with the command that failed.
    child.on('spawn', () => {
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start spawned ws=${id} cmd=${body.command} pid=${child.pid}`);
    });

    const isAlive = () => !exited && isProcessAlive(child.pid);

    // Log the first few probe failures so a timeout is diagnosable without
    // turning on debug logging. (e.g. ECONNREFUSED = child never bound.)
    const MAX_LOGGED_ATTEMPTS = 5;
    const ready = await waitForReadiness(port, readinessPath, readinessTimeoutMs, isAlive, ({ attempts, reason, message }) => {
      if (attempts > MAX_LOGGED_ATTEMPTS) return;
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start probe ws=${id} port=${port} attempt=${attempts} ok=false reason=${reason || 'unknown'}${message ? ' message=' + message : ''}`);
    });

    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.start readiness ws=${id} port=${port} ok=${ready.ok}${ready.ok ? ' status=' + ready.status : ' reason=' + (ready.reason || 'unknown')} attempts=${ready.attempts ?? 0} pid=${child.pid ?? 'null'} exited=${exited} exitCode=${exitCode} exitSignal=${exitSignal}`);

    if (!ready.ok) {
      // Was anything listening on the port at all? Tells us whether the child
      // failed to bind (ECONNREFUSED) or bound but never answered readiness.
      const tcp = await probeTcp(port);
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.start failed ws=${id} port=${port} reason=${ready.reason || 'unknown'} attempts=${ready.attempts ?? 0} lastReason=${ready.lastReason || 'none'} lastMessage=${JSON.stringify(ready.lastMessage || '')} tcpOpen=${tcp.open}${tcp.open ? '' : ' tcpReason=' + (tcp.reason || 'unknown')} stdoutTail=${JSON.stringify(stdoutTail.slice(-512))} stderrTail=${JSON.stringify(stderrTail.slice(-512))}`);
      // Kill the group and do not register.
      if (child.pid) killProcessGroup(child.pid, 'SIGKILL');
      const diagnostics = {
        port,
        readinessPath,
        readinessTimeoutMs,
        pid: child.pid ?? null,
        exitCode,
        exitSignal,
        attempts: ready.attempts ?? null,
        lastReason: ready.lastReason ?? null,
        lastMessage: ready.lastMessage ?? null,
        tcpOpen: tcp.open,
        tcpReason: tcp.reason ?? null,
        stdoutTail: stdoutTail.slice(-OUTPUT_TAIL_BYTES),
        stderrTail: stderrTail.slice(-OUTPUT_TAIL_BYTES),
      };
      req.auditSummary = {
        argsSummary: `cmd=${body.command} args=${args.length} ws=${id} port=${port}`,
        resultSummary: `failed reason=${ready.reason || 'unknown'}${exitCode !== null ? ' exit=' + exitCode : ''}${exitSignal ? ' signal=' + exitSignal : ''}`,
      };
      if (ready.reason === 'process_exited' || spawnError) {
        return res.status(400).json({
          error: 'serve_failed',
          detail: spawnError ? spawnError.message : `process exited before ready (code=${exitCode} signal=${exitSignal})`,
          diagnostics,
        });
      }
      const lastHint = ready.lastReason ? ` (last probe: ${ready.lastReason}${ready.lastMessage ? ' — ' + ready.lastMessage : ''})` : '';
      const tcpHint = tcp.open
        ? ' — port is listening but readiness path did not return <500'
        : ` — nothing is listening on 127.0.0.1:${port}${tcp.reason ? ' (' + tcp.reason + ')' : ''}`;
      const hardcoded = findHardcodedPort(args);
      const portHint = hardcoded !== null && hardcoded !== port
        ? ` — args hardcode port ${hardcoded} but the host assigned ${port}; the server must bind $PORT`
        : '';
      return res.status(504).json({
        error: 'readiness_timeout',
        detail: `Server did not respond on 127.0.0.1:${port}${readinessPath} within ${readinessTimeoutMs}ms${lastHint}${tcpHint}${portHint}`,
        diagnostics: { ...diagnostics, hardcodedPort: hardcoded },
      });
    }

    // Bind-address enforcement (Linux only, best-effort). Skipped when the
    // host itself is bound to a non-loopback address (e.g. in a container),
    // because then a wildcard bind by the served process is expected.
    if (enforceLoopbackEnabled(options) && hostBoundToLoopback(options)) {
      const check = checkBindAddress(port);
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start bind-check ws=${id} port=${port} checked=${check.checked}${check.checked ? ' loopbackOnly=' + check.loopbackOnly : ' reason=' + (check.reason || 'unknown')}`);
      if (check.checked && !check.loopbackOnly) {
        if (child.pid) killProcessGroup(child.pid, 'SIGKILL');
        req.auditSummary = {
          argsSummary: `cmd=${body.command} args=${args.length} ws=${id} port=${port}`,
          resultSummary: 'failed reason=bind_not_loopback',
        };
        return res.status(400).json({
          error: 'bind_not_loopback',
          detail: `Server bound to a non-loopback address on port ${port}`,
          diagnostics: { port, raw: check.raw },
        });
      }
    } else if (enforceLoopbackEnabled(options)) {
      // eslint-disable-next-line no-console
      console.log(`[aiwb-host] serve.start bind-check skipped ws=${id} port=${port}: host is bound to a non-loopback address`);
    }

    const serveId = generateServeId();
    const record = {
      serveId,
      workspaceId: id,
      port,
      pid: child.pid,
      startedAt: new Date().toISOString(),
      command: body.command,
      args,
      readinessPath,
      workspacePath: ws.path,
    };
    registry.add(record);

    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.start ok ws=${id} serveId=${serveId} port=${port} pid=${child.pid}`);

    req.auditSummary = {
      argsSummary: `cmd=${body.command} args=${args.length} ws=${id} port=${port}`,
      resultSummary: `serveId=${serveId} port=${port} pid=${child.pid}`,
    };

    res.status(201).json({
      serveId,
      port,
      proxyUrl: `/proxy/${encodeURIComponent(id)}/${encodeURIComponent(serveId)}/`,
      pid: child.pid,
      startedAt: record.startedAt,
      // The host always assigns the port; the server must bind $PORT.
      // Callers that passed `port` had it ignored.
      portAssignedByHost: true,
    });
  };
}

export function makeListServeHandler(store, registry) {
  return (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (!hasAnyScope(req.token, ['serve', 'admin'])) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: serve' });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    const records = registry.listByWorkspace(id);
    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.list ws=${id} count=${records.length}`);
    const services = records.map((r) => ({
      serveId: r.serveId,
      port: r.port,
      proxyUrl: `/proxy/${encodeURIComponent(r.workspaceId)}/${encodeURIComponent(r.serveId)}/`,
      pid: r.pid,
      startedAt: r.startedAt,
      alive: isProcessAlive(r.pid),
    }));
    req.auditSummary = {
      argsSummary: `ws=${id}`,
      resultSummary: `count=${services.length}`,
    };
    res.status(200).json({ services });
  };
}

export function makeStopServeHandler(store, registry) {
  return async (req, res) => {
    const { id, serveId } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (!hasAnyScope(req.token, ['serve', 'admin'])) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: serve' });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    const record = registry.get(serveId);
    if (!record || record.workspaceId !== id) {
      // eslint-disable-next-line no-console
      console.warn(`[aiwb-host] serve.stop not found ws=${id} serveId=${serveId}`);
      return res.status(404).json({ error: 'not_found', detail: `Serve not found: ${serveId}` });
    }
    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.stop ws=${id} serveId=${serveId} pid=${record.pid} port=${record.port}`);
    await stopServeRecord(record);
    registry.delete(serveId);
    req.auditSummary = {
      argsSummary: `serveId=${serveId}`,
      resultSummary: 'stopped',
    };
    res.status(200).json({ ok: true });
  };
}

export function makeStopAllServeHandler(store, registry) {
  return async (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (!hasAnyScope(req.token, ['serve', 'admin'])) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: serve' });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    const records = registry.listByWorkspace(id);
    // eslint-disable-next-line no-console
    console.log(`[aiwb-host] serve.stop_all ws=${id} count=${records.length}`);
    for (const rec of records) {
      await stopServeRecord(rec);
      registry.delete(rec.serveId);
    }
    req.auditSummary = {
      argsSummary: `ws=${id} count=${records.length}`,
      resultSummary: 'stopped',
    };
    res.status(200).json({ ok: true });
  };
}