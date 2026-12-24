import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestApp, mintToken } from './helpers.js';
import { parseBearer, hasScope, visibleWorkspaceIds, canSeeWorkspace } from '../src/auth.js';

describe('auth helpers', () => {
  it('parseBearer extracts token', () => {
    expect(parseBearer('Bearer abc')).toBe('abc');
    expect(parseBearer('bearer abc')).toBe('abc');
    expect(parseBearer('Basic abc')).toBeNull();
    expect(parseBearer(undefined)).toBeNull();
  });

  it('hasScope checks membership', () => {
    const t = { scopes: ['exec', 'workspace:abc'] };
    expect(hasScope(t, 'exec')).toBe(true);
    expect(hasScope(t, 'admin')).toBe(false);
  });

  it('visibleWorkspaceIds returns null when no workspace scope', () => {
    expect(visibleWorkspaceIds({ scopes: ['exec'] })).toBeNull();
  });

  it('visibleWorkspaceIds narrows to listed ids', () => {
    const v = visibleWorkspaceIds({ scopes: ['exec', 'workspace:abc', 'workspace:def'] });
    expect(v).toBeInstanceOf(Set);
    expect(v.has('abc')).toBe(true);
    expect(v.has('def')).toBe(true);
    expect(v.has('xyz')).toBe(false);
  });

  it('canSeeWorkspace respects scope', () => {
    const t = { scopes: ['workspace:abc'] };
    expect(canSeeWorkspace(t, 'abc')).toBe(true);
    expect(canSeeWorkspace(t, 'xyz')).toBe(false);
  });

  it('invalid bearer returns 401 on authed route', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/v1/status').set('Authorization', 'Bearer aiwb_nope');
    expect(res.status).toBe(401);
  });

  it('valid bearer returns 200 on authed route', async () => {
    const { app, store } = makeTestApp();
    const { plaintext } = mintToken(store, ['admin']);
    const res = await request(app).get('/v1/status').set('Authorization', `Bearer ${plaintext}`);
    expect(res.status).toBe(200);
  });
});