import { afterEach, describe, expect, it, vi } from 'vitest';
import relay, { resolveRoute, type Env } from '../worker/src/index';
import { handleNode } from '../worker/src/node';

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

  it('maps lookups to adsb.fi v2 and adsb.lol, normalising the value', () => {
    expect(resolveRoute('/fi/hex/86E3EC')).toMatchObject({ provider: 'fi', url: 'https://opendata.adsb.fi/api/v2/hex/86e3ec' });
    expect(resolveRoute('/fi/callsign/jal8')).toMatchObject({ url: 'https://opendata.adsb.fi/api/v2/callsign/JAL8' });
    expect(resolveRoute('/fi/reg/ja861j')).toMatchObject({ url: 'https://opendata.adsb.fi/api/v2/registration/JA861J' });
    expect(resolveRoute('/lol/reg/B-LXA')).toMatchObject({ provider: 'lol', url: 'https://api.adsb.lol/v2/reg/B-LXA' });
    expect(resolveRoute('/lol/type/b789')).toMatchObject({ url: 'https://api.adsb.lol/v2/type/B789' });
    expect(resolveRoute('/fi/type/B789')).toBe(404); // adsb.fi has no search by type
    expect(resolveRoute('/fi/hex/86e3e')).toBe(400);
    expect(resolveRoute('/lol/callsign/JAL%20123456789')).toBe(400);
    expect(resolveRoute('/lol/reg/..%2F..')).toBe(400);
  });

  it('passes on an HTML block page as JSON with X-Relay-Error: blocked', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Attention Required! | Cloudflare</html>', { status: 403, headers: { 'Content-Type': 'text/html; charset=UTF-8' } }));
    const r = await relay.fetch(req('/fi/34.67/133.9/30', 'https://tsun3.github.io'), env, ctx);
    expect(r.status).toBe(403);
    expect(r.headers.get('X-Relay-Error')).toBe('blocked');
    expect(r.headers.get('X-Relay-Upstream-Status')).toBe('403');
    expect(r.headers.get('Access-Control-Expose-Headers')).toContain('X-Relay-Error');
    expect(await r.json()).toMatchObject({ upstream: 403 });
  });

  it('passes on quota answers with their rate-limit headers', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 429, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '46515' } }));
    const r = await relay.fetch(req('/lol/34.67/133.9/30', 'https://tsun3.github.io'), env, ctx);
    expect(r.status).toBe(429);
    expect(r.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(r.headers.get('X-RateLimit-Reset')).toBe('46515');
    expect(r.headers.get('X-Relay-Error')).toBeNull();
  });

  it('reports an upstream timeout', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    const r = await relay.fetch(req('/fi/34.67/133.9/30', 'https://tsun3.github.io'), env, ctx);
    expect(r.status).toBe(504);
    expect(r.headers.get('X-Relay-Error')).toBe('timeout');
  });

  it('runs under Node, restoring the path Vercel passes in ?path=', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      calls.push(u);
      return new Response('{"ac":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const res = { statusCode: 0, headers: {} as Record<string, string>, body: '' };
    await handleNode(
      { url: '/relay?path=fi/35/139/25', method: 'GET', headers: { origin: 'https://tsun3.github.io' } },
      {
        get statusCode() {
          return res.statusCode;
        },
        set statusCode(v: number) {
          res.statusCode = v;
        },
        setHeader: (k: string, v: string) => (res.headers[k.toLowerCase()] = v),
        end: (b?: Uint8Array | string) => (res.body = typeof b === 'string' ? b : new TextDecoder().decode(b)),
      },
      env,
    );
    expect(calls[0]).toBe('https://opendata.adsb.fi/api/v3/lat/35.000/lon/139.000/dist/25');
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://tsun3.github.io');
    expect(JSON.parse(res.body)).toEqual({ ac: [] });
  });
});
