import { spawn } from 'node:child_process';
import { canSeeWorkspace, hasAnyScope } from '../auth.js';
import { resolveInWorkspace } from '../util/path.js';

const HOST_OVERRIDE_ENV = ['PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'NODE_OPTIONS'];

function hostBaseEnv() {
  const env = { ...process.env };
  // Strip anything the caller must not influence.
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

function buildEnv(callerEnv) {
  const merged = { ...hostBaseEnv() };
  if (callerEnv && typeof callerEnv === 'object') {
    for (const [k, v] of Object.entries(callerEnv)) {
      if (typeof v === 'string') merged[k] = v;
    }
  }
  // Host overrides AFTER merge — caller cannot win.
  Object.assign(merged, hostForcedEnv());
  return merged;
}

export function makeExecHandler(store) {
  return async (req, res) => {
    const { id } = req.params;
    if (!canSeeWorkspace(req.token, id)) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }
    if (!hasAnyScope(req.token, ['exec', 'admin'])) {
      return res.status(403).json({ error: 'forbidden', detail: 'Token lacks required scope: exec' });
    }
    const ws = store.findWorkspace(id);
    if (!ws) {
      return res.status(404).json({ error: 'not_found', detail: `Workspace not found: ${id}` });
    }

    const body = req.body || {};
    if (typeof body.command !== 'string' || body.command.length === 0) {
      return res.status(400).json({ error: 'bad_request', detail: 'command is required' });
    }
    const args = Array.isArray(body.args) ? body.args.map(String) : [];
    const timeoutMs = Number.isFinite(body.timeoutMs) && body.timeoutMs > 0 ? body.timeoutMs : 30000;

    // cwd validated through the SAME path helper.
    const cwdRel = body.cwd === undefined || body.cwd === null ? '.' : body.cwd;
    const cwdRes = resolveInWorkspace(ws.path, cwdRel);
    if (!cwdRes.ok) {
      return res.status(403).json({ error: 'forbidden', detail: 'cwd rejected' });
    }

    const env = buildEnv(body.env);
    const started = Date.now();

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const child = spawn(body.command, args, {
      cwd: cwdRes.abs,
      env,
      shell: false,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    if (body.stdin !== undefined && body.stdin !== null) {
      try {
        const buf = Buffer.from(String(body.stdin), 'base64');
        child.stdin.end(buf);
      } catch {
        child.stdin.end();
      }
    } else {
      child.stdin.end();
    }

    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        // Kill the whole process group — grandchildren survive child.kill().
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
    }, timeoutMs);

    const finish = (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      const finalExit = exitCode === null || exitCode === undefined ? (timedOut ? 137 : 1) : exitCode;
      const envKeys = body.env && typeof body.env === 'object' ? Object.keys(body.env) : [];
      req.auditSummary = {
        argsSummary: `cmd=${body.command} args=${args.length}${envKeys.length ? ' env=' + envKeys.join(',') : ''}`,
        resultSummary: `exit=${finalExit}${signal || timedOut ? ' signal=' + (signal || 'SIGKILL') : ''}`,
      };
      res.status(200).json({
        stdout,
        stderr,
        exitCode: finalExit,
        signal: signal || (timedOut ? 'SIGKILL' : null),
        durationMs,
      });
    };

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      res.status(400).json({ error: 'bad_request', detail: err.message });
    });

    child.on('exit', (code, signal) => {
      finish(code, signal);
    });
  };
}