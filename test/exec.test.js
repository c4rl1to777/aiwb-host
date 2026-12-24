import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { execSync } from 'node:child_process';
import { makeTestApp, mintToken } from './helpers.js';

async function setup() {
  const { app, store } = makeTestApp();
  const { plaintext: admin } = mintToken(store, ['admin']);
  await request(app).post('/v1/workspaces').set('Authorization', `Bearer ${admin}`).send({ id: 'ws-exec' });
  const { plaintext: exec } = mintToken(store, ['exec', 'workspace:ws-exec']);
  return { app, store, admin, exec };
}

describe('exec', () => {
  it('invariant 2: timeout kills process group with SIGKILL', async () => {
    const { app, exec } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-exec/exec')
      .set('Authorization', `Bearer ${exec}`)
      .send({ command: 'sh', args: ['-c', 'sleep 10 & wait'], timeoutMs: 500 });
    expect(res.status).toBe(200);
    expect(res.body.signal).toBe('SIGKILL');
    expect(res.body.exitCode).not.toBe(0);
    expect(res.body.durationMs).toBeLessThan(500 + 500);

    // Grandchild must actually be dead — not just reported as killed.
    await new Promise((r) => setTimeout(r, 100));
    const ps = execSync('ps aux | grep "sleep 10" | grep -v grep || true').toString();
    expect(ps.trim()).toBe('');
  });

  it('invariant 3: cwd=".." rejected with 403; cwd="." allowed', async () => {
    const { app, exec } = await setup();
    const bad = await request(app)
      .post('/v1/workspaces/ws-exec/exec')
      .set('Authorization', `Bearer ${exec}`)
      .send({ command: 'echo', args: ['hi'], cwd: '..' });
    expect(bad.status).toBe(403);

    const ok = await request(app)
      .post('/v1/workspaces/ws-exec/exec')
      .set('Authorization', `Bearer ${exec}`)
      .send({ command: 'echo', args: ['hi'], cwd: '.' });
    expect(ok.status).toBe(200);
    expect(ok.body.stdout.trim()).toBe('hi');
  });

  it('invariant 4: host overrides PATH even when caller passes env.PATH', async () => {
    const { app, exec } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-exec/exec')
      .set('Authorization', `Bearer ${exec}`)
      .send({ command: 'sh', args: ['-c', 'printf "%s" "$PATH"'], env: { PATH: '/evil' } });
    expect(res.status).toBe(200);
    expect(res.body.stdout).not.toBe('/evil');
    expect(res.body.stdout).toBe(process.env.PATH || '/usr/local/bin:/usr/bin:/bin');
  });

  it('invariant 5: no shell interpolation — args are literal', async () => {
    const { app, exec } = await setup();
    const res = await request(app)
      .post('/v1/workspaces/ws-exec/exec')
      .set('Authorization', `Bearer ${exec}`)
      .send({ command: 'echo', args: ['; rm -rf /'] });
    expect(res.status).toBe(200);
    expect(res.body.stdout.trim()).toBe('; rm -rf /');
  });
});