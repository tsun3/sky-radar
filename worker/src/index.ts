/**
 * sky-radar relay — forwards a few read-only queries to ADS-B data providers
 * that send no CORS headers, adds CORS for the app's own origins and caches
 * responses for a few seconds. The same handler runs as a Cloudflare Worker,
 * as a Vercel function (Node.js, see vercel.ts) and inside the Vite dev server.
 *
 *   GET /fi/{lat}/{lon}/{nm}       → adsb.fi   /api/v3/lat/{lat}/lon/{lon}/dist/{nm}
 *   GET /lol/{lat}/{lon}/{nm}      → adsb.lol  /v2/point/{lat}/{lon}/{nm}
 *   GET /fi/hex/{hex}              → adsb.fi   /api/v2/hex/{hex}
 *   GET /fi/callsign/{callsign}    → adsb.fi   /api/v2/callsign/{callsign}
 *   GET /fi/reg/{registration}     → adsb.fi   /api/v2/registration/{registration}
 *   GET /lol/hex|callsign|reg|type/{value} → adsb.lol /v2/hex|callsign|reg|type/{value}
 *   GET /health
 *
 * Only these routes are forwarded (it is not an open proxy). The adsb.lol API
 * key, when configured, is kept in the secret ADSBLOL_API_KEY and is never
 * sent to the browser.
 *
 * adsb.fi turns away requests from Cloudflare Workers with a Cloudflare block
 * page, so for adsb.fi the relay has to run elsewhere (e.g. on Vercel). An HTML
 * page instead of an API answer is passed on as JSON with X-Relay-Error: blocked.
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

type Provider = 'fi' | 'lol';
type Lookup = 'hex' | 'callsign' | 'reg' | 'type';

/** Why the relay could not pass on an answer (header X-Relay-Error). */
export type RelayError = 'blocked' | 'unreachable' | 'timeout';

const FI = 'https://opendata.adsb.fi/api';
const LOL = 'https://api.adsb.lol/v2';

const AREA: Record<Provider, (lat: string, lon: string, nm: string) => string> = {
  fi: (lat, lon, nm) => `${FI}/v3/lat/${lat}/lon/${lon}/dist/${nm}`,
  lol: (lat, lon, nm) => `${LOL}/point/${lat}/${lon}/${nm}`,
};

/** Lookups by identifier. adsb.fi has no search by type. */
const LOOKUP: Record<Provider, Partial<Record<Lookup, (v: string) => string>>> = {
  fi: {
    hex: (v) => `${FI}/v2/hex/${v}`,
    callsign: (v) => `${FI}/v2/callsign/${v}`,
    reg: (v) => `${FI}/v2/registration/${v}`,
  },
  lol: {
    hex: (v) => `${LOL}/hex/${v}`,
    callsign: (v) => `${LOL}/callsign/${v}`,
    reg: (v) => `${LOL}/reg/${v}`,
    type: (v) => `${LOL}/type/${v}`,
  },
};

const LOOKUP_FORMAT: Record<Lookup, RegExp> = {
  hex: /^[0-9a-f]{6}$/,
  callsign: /^[A-Z0-9]{2,8}$/,
  reg: /^[A-Z0-9][A-Z0-9-]{1,9}$/,
  type: /^[A-Z0-9]{2,4}$/,
};

export const ROUTES = [
  '/fi/{lat}/{lon}/{nm}',
  '/lol/{lat}/{lon}/{nm}',
  '/fi/hex|callsign|reg/{value}',
  '/lol/hex|callsign|reg|type/{value}',
];

const EXPOSE = [
  'X-RateLimit-Limit',
  'X-RateLimit-Remaining',
  'X-RateLimit-Reset',
  'Retry-After',
  'X-Relay-Cache',
  'X-Relay-Upstream-Status',
  'X-Relay-Error',
].join(', ');

const PASS_HEADERS = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'];

/** Last upstream request time per provider within this instance (≤ 1 request/s per provider). */
const lastUpstreamAt: Record<Provider, number> = { fi: 0, lol: 0 };

interface Target {
  provider: Provider;
  url: string;
  /** Cache key (normalised, so that nearby requests share an entry). */
  key: string;
}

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

function json(body: unknown, status: number, cors: Record<string, string> | null, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cors ?? {}), ...extra },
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

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Map a request path to an upstream URL, or to an error status (400 bad value, 404 unknown route). */
export function resolveRoute(pathname: string): Target | 400 | 404 {
  const lookup = pathname.match(/^\/(fi|lol)\/(hex|callsign|reg|type)\/([^/]+)\/?$/);
  if (lookup) {
    const provider = lookup[1] as Provider;
    const kind = lookup[2] as Lookup;
    const build = LOOKUP[provider][kind];
    if (!build) return 404;
    const raw = decode(lookup[3]).trim();
    const value = kind === 'hex' ? raw.toLowerCase() : raw.toUpperCase();
    if (!LOOKUP_FORMAT[kind].test(value)) return 400;
    return { provider, url: build(value), key: `${provider}/${kind}/${value}` };
  }

  const area = pathname.match(/^\/(fi|lol)\/([^/]+)\/([^/]+)\/([^/]+)\/?$/);
  if (!area) return 404;
  const provider = area[1] as Provider;
  const lat = Number(area[2]);
  const lon = Number(area[3]);
  const nm = Number(area[4]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    !Number.isFinite(nm) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    nm <= 0 ||
    nm > 250
  ) {
    return 400;
  }
  // Normalise so that nearby requests share a cache entry (~100 m grid).
  const latS = lat.toFixed(3);
  const lonS = lon.toFixed(3);
  const nmS = String(Math.ceil(nm));
  return { provider, url: AREA[provider](latS, lonS, nmS), key: `${provider}/${latS}/${lonS}/${nmS}` };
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
      return json({ ok: true, routes: ROUTES }, 200, cors);
    }

    if (!cors) return json({ error: 'origin not allowed' }, 403, null);

    const target = resolveRoute(url.pathname);
    if (target === 404) return json({ error: 'not found' }, 404, cors);
    if (target === 400) return json({ error: 'bad parameters' }, 400, cors);

    const ttl = clampInt(env.CACHE_TTL, 1, 30, 3);
    const cacheKey = new Request(`https://sky-radar-relay.cache/${target.key}`);
    const cache = edgeCache();
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) return withCors(hit, cors, 'HIT');
    }

    const wait = lastUpstreamAt[target.provider] + 1000 - Date.now();
    if (wait > 0) await sleep(Math.min(wait, 1000));
    lastUpstreamAt[target.provider] = Date.now();

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': env.USER_AGENT || 'sky-radar-relay/1.0',
    };
    if (target.provider === 'lol' && env.ADSBLOL_API_KEY) headers['x-api-key'] = env.ADSBLOL_API_KEY;

    let upstream: Response;
    try {
      upstream = await fetch(target.url, { headers, signal: AbortSignal.timeout(8000) });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      const kind: RelayError = timeout ? 'timeout' : 'unreachable';
      return json({ error: timeout ? 'upstream timeout' : 'upstream unreachable' }, timeout ? 504 : 502, cors, { 'X-Relay-Error': kind });
    }

    const out = new Headers();
    for (const h of PASS_HEADERS) {
      const v = upstream.headers.get(h);
      if (v !== null) out.set(h, v);
    }
    out.set('X-Relay-Upstream-Status', String(upstream.status));

    // An HTML page instead of an API answer: a block or challenge page in front of the provider.
    const type = upstream.headers.get('Content-Type') ?? '';
    if (!upstream.ok && type.includes('text/html')) {
      await upstream.body?.cancel();
      out.set('Content-Type', 'application/json');
      out.set('Cache-Control', 'no-store');
      out.set('X-Relay-Error', 'blocked' satisfies RelayError);
      const body = JSON.stringify({ error: 'the data provider refused the relay', upstream: upstream.status });
      return withCors(new Response(body, { status: upstream.status, headers: out }), cors, 'MISS');
    }

    const body = await upstream.arrayBuffer();
    out.set('Content-Type', type || 'application/json');
    out.set('Cache-Control', upstream.ok ? `public, max-age=${ttl}` : 'no-store');

    const resp = new Response(body, { status: upstream.status, headers: out });
    if (upstream.ok && cache) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    return withCors(resp, cors, 'MISS');
  },
};
