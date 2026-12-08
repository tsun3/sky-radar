/**
 * sky-radar relay — a tiny Cloudflare Worker that forwards position-radius
 * queries to ADS-B data providers that do not send CORS headers, adds CORS
 * for the app's own origin and caches responses for a few seconds.
 *
 *   GET /fi/{lat}/{lon}/{nm}   → https://opendata.adsb.fi/api/v3/lat/{lat}/lon/{lon}/dist/{nm}
 *   GET /lol/{lat}/{lon}/{nm}  → https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}
 *   GET /health
 *
 * Only these routes are forwarded (it is not an open proxy). The adsb.lol API
 * key, when configured, is kept in the Worker secret ADSBLOL_API_KEY and is
 * never sent to the browser.
 */

export interface Env {
  /** Comma-separated origins, e.g. "https://user.github.io,http://localhost:*". "*" allows any. */
  ALLOWED_ORIGINS?: string;
  /** Optional adsb.lol API key (secret). */
  ADSBLOL_API_KEY?: string;
  /** Edge cache TTL in seconds (default 3). */
  CACHE_TTL?: string;
  /** Optional User-Agent for upstream requests. */
  USER_AGENT?: string;
}

/** Subset of the Workers ExecutionContext used here. */
export interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

type Route = 'fi' | 'lol';

const UPSTREAM: Record<Route, (lat: string, lon: string, nm: string) => string> = {
  fi: (lat, lon, nm) => `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${nm}`,
  lol: (lat, lon, nm) => `https://api.adsb.lol/v2/point/${lat}/${lon}/${nm}`,
};

const EXPOSE = [
  'X-RateLimit-Limit',
  'X-RateLimit-Remaining',
  'X-RateLimit-Reset',
  'Retry-After',
  'X-Relay-Cache',
  'X-Relay-Upstream-Status',
].join(', ');

const PASS_HEADERS = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'];

/** Last upstream request time per route within this isolate (≤ 1 request/s per provider). */
const lastUpstreamAt: Record<Route, number> = { fi: 0, lol: 0 };

function originAllowed(origin: string | null, env: Env): boolean {
  const list = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*')) return true;
  if (!origin) return false;
  return list.some((pattern) => {
    if (pattern.endsWith(':*')) {
      const base = pattern.slice(0, -2);
      return origin === base || origin.startsWith(`${base}:`);
    }
    return origin === pattern;
  });
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> | null {
  if (!originAllowed(origin, env)) return null;
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': EXPOSE,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, cors: Record<string, string> | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cors ?? {}) },
  });
}

function withCors(resp: Response, cors: Record<string, string> | null, cacheState: string): Response {
  const headers = new Headers(resp.headers);
  for (const [k, v] of Object.entries(cors ?? {})) headers.set(k, v);
  headers.set('X-Relay-Cache', cacheState);
  return new Response(resp.body, { status: resp.status, headers });
}

function edgeCache(): Cache | null {
  const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
  return c?.default ?? null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampInt(v: string | undefined, min: number, max: number, dflt: number): number {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    const cors = corsHeaders(origin, env);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
    }
    if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405, cors);

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({ ok: true, routes: ['/fi/{lat}/{lon}/{nm}', '/lol/{lat}/{lon}/{nm}'] }, 200, cors);
    }

    if (!cors) return json({ error: 'origin not allowed' }, 403, null);

    const m = url.pathname.match(/^\/(fi|lol)\/([^/]+)\/([^/]+)\/([^/]+)\/?$/);
    if (!m) return json({ error: 'not found' }, 404, cors);
    const route = m[1] as Route;
    const lat = Number(m[2]);
    const lon = Number(m[3]);
    const nm = Number(m[4]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(nm) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      nm <= 0 ||
      nm > 250
    ) {
      return json({ error: 'bad parameters' }, 400, cors);
    }

    // Normalise so that nearby requests share a cache entry (~100 m grid).
    const latS = lat.toFixed(3);
    const lonS = lon.toFixed(3);
    const nmS = String(Math.ceil(nm));
    const ttl = clampInt(env.CACHE_TTL, 1, 30, 3);
    const cacheKey = new Request(`https://sky-radar-relay.cache/${route}/${latS}/${lonS}/${nmS}`);
    const cache = edgeCache();
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) return withCors(hit, cors, 'HIT');
    }

    const wait = lastUpstreamAt[route] + 1000 - Date.now();
    if (wait > 0) await sleep(Math.min(wait, 1000));
    lastUpstreamAt[route] = Date.now();

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': env.USER_AGENT || 'sky-radar-relay/1.0',
    };
    if (route === 'lol' && env.ADSBLOL_API_KEY) headers['x-api-key'] = env.ADSBLOL_API_KEY;

    let upstream: Response;
    try {
      upstream = await fetch(UPSTREAM[route](latS, lonS, nmS), { headers, signal: AbortSignal.timeout(8000) });
    } catch {
      return json({ error: 'upstream unreachable' }, 502, cors);
    }

    const body = await upstream.arrayBuffer();
    const out = new Headers();
    out.set('Content-Type', upstream.headers.get('Content-Type') ?? 'application/json');
    for (const h of PASS_HEADERS) {
      const v = upstream.headers.get(h);
      if (v !== null) out.set(h, v);
    }
    out.set('X-Relay-Upstream-Status', String(upstream.status));
    out.set('Cache-Control', upstream.ok ? `public, max-age=${ttl}` : 'no-store');

    const resp = new Response(body, { status: upstream.status, headers: out });
    if (upstream.ok && cache) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    return withCors(resp, cors, 'MISS');
  },
};
