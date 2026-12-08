import { afterEach, describe, expect, it, vi } from 'vitest';
import relay, { type Env } from '../worker/src/index';

const env: Env = { ALLOWED_ORIGINS: 'https://tsun3.github.io,http://localhost:*', CACHE_TTL: '3' };
const ctx = { waitUntil() {} };

function req(path: string, origin?: string, method = 'GET'): Request {
  const headers = new Headers();
  if (origin) headers.set('Origin', origin);
  return new Request(`https://relay.example${path}`, { method, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('relay worker', () => {
  it('answers health checks', async () => {
    const r = await relay.fetch(req('/health'), env, ctx);
    expect(r.status).toBe(200);
  });

  it('rejects unknown origins', async () => {
    const r = await relay.fetch(req('/fi/35/139/25', 'https://evil.example'), env, ctx);
    expect(r.status).toBe(403);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('validates parameters and routes', async () => {
    const o = 'https://tsun3.github.io';
    expect((await relay.fetch(req('/fi/95/139/25', o), env, ctx)).status).toBe(400);
    expect((await relay.fetch(req('/fi/35/139/300', o), env, ctx)).status).toBe(400);
    expect((await relay.fetch(req('/fi/35/abc/25', o), env, ctx)).status).toBe(400);
    expect((await relay.fetch(req('/other/35/139/25', o), env, ctx)).status).toBe(404);
  });

  it('handles CORS preflight for allowed origins (any localhost port)', async () => {
    const r = await relay.fetch(req('/fi/35/139/25', 'http://localhost:5173', 'OPTIONS'), env, ctx);
    expect(r.status).toBe(204);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
  });

  it('forwards to adsb.fi v3 with normalised parameters and adds CORS', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      calls.push(u);
      return new Response('{"ac":[],"now":1}', {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'x-ratelimit-remaining': '42' },
      });
    });
    const r = await relay.fetch(req('/fi/35.55321/139.78123/24.2', 'https://tsun3.github.io'), env, ctx);
    expect(calls[0]).toBe('https://opendata.adsb.fi/api/v3/lat/35.553/lon/139.781/dist/25');
    expect(r.status).toBe(200);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://tsun3.github.io');
    expect(r.headers.get('X-RateLimit-Remaining')).toBe('42');
    expect(await r.json()).toEqual({ ac: [], now: 1 });
  });

  it('sends the adsb.lol key only to adsb.lol', async () => {
    const seen: Record<string, string | undefined> = {};
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
      seen[u] = (init.headers as Record<string, string>)['x-api-key'];
      return new Response('{"ac":[]}', { status: 200 });
    });
    const e2 = { ...env, ADSBLOL_API_KEY: 'secret-key' };
    await relay.fetch(req('/lol/35/139/25', 'https://tsun3.github.io'), e2, ctx);
    expect(seen['https://api.adsb.lol/v2/point/35.000/139.000/25']).toBe('secret-key');
  });
});
