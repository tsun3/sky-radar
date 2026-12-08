import type { ProviderId, SourceSetting } from '../types';
import type { DemoTraffic } from './demo';
import { parseFeed } from './normalize';
import { buildRequest, PROVIDERS, providerChain, type LiveProviderId } from './providers';
import type { TrackStore } from './tracks';

export type FeedState = 'idle' | 'loading' | 'ok' | 'error' | 'paused';

/** Why a provider's last request failed. */
export type ProviderProblem =
  /** The provider (or a firewall in front of it) refused the relay: an HTML block page. */
  | 'blocked'
  /** The daily quota is used up (HTTP 429 with no requests remaining). */
  | 'quota'
  /** Too many requests for now (HTTP 429). */
  | 'rate'
  /** The API key was refused (ADS-B Exchange). */
  | 'auth'
  /** Any other HTTP error. */
  | 'http'
  | 'timeout'
  /** No connection (offline, relay unreachable, CORS). */
  | 'network'
  /** The answer could not be read. */
  | 'data';

/** Outcome of the last request to one provider. */
export interface ProviderHealth {
  ok: boolean;
  /** Epoch ms of the last attempt. */
  lastTry: number;
  /** Epoch ms of the last success. */
  lastOk?: number;
  problem?: ProviderProblem;
  /** HTTP status of the failed request. */
  httpStatus?: number;
  /** Epoch ms before which the provider is not tried again. */
  retryAt?: number;
}

export interface FeedStatus {
  state: FeedState;
  provider?: ProviderId;
  /** Epoch ms of the last successful update. */
  lastOk?: number;
  error?: 'noRelay' | 'allFailed';
  /** Remaining requests reported by the provider (adsb.lol) or counted locally (ADS-B Exchange). */
  quota?: { provider: LiveProviderId; remaining: number; limit?: number };
  /** Provider that most recently answered 429. */
  rateLimited?: LiveProviderId;
  /** Last outcome per provider tried. */
  health: Partial<Record<LiveProviderId, ProviderHealth>>;
}

export interface FeedQuery {
  lat: number;
  lon: number;
  radiusNm: number;
}

export interface FeedSettings {
  source: SourceSetting;
  intervalSec: number;
  demo: boolean;
  relayUrl: string;
  adsbxKey: string;
}

export interface FeedOptions {
  tracks: TrackStore;
  demo: DemoTraffic;
  query: () => FeedQuery;
  /** Where the sample traffic flies: around the observer, wherever the map is. */
  demoAnchor: () => { lat: number; lon: number };
  settings: () => FeedSettings;
  onStatus: (s: FeedStatus) => void;
  onData: () => void;
}

const DEMO_INTERVAL_MS = 2000;
const RETRY_MS = 5000;
const TIMEOUT_MS = 10_000;
const ADSBX_USAGE_KEY = 'skyradar.adsbxUsage';
/** A provider that refuses the relay is asked again after this long. */
const BLOCKED_COOLDOWN_MS = 30 * 60_000;
/**
 * Longest wait after a rate limit. Quotas are counted per IP address, and the
 * relay's outgoing address changes from time to time, so a used-up daily quota
 * may be available again long before its reset: ask again every 10 minutes.
 */
const MAX_LIMIT_WAIT_MS = 10 * 60_000;
const ADSBX_MONTHLY_LIMIT = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * How long until a rate limit lifts: Retry-After (seconds or a date), else
 * X-RateLimit-Reset (seconds from now, or epoch seconds).
 */
export function rateLimitWaitMs(headers: Headers, now: number = Date.now()): number | undefined {
  const ra = headers.get('Retry-After');
  if (ra) {
    const s = Number(ra);
    if (Number.isFinite(s)) return Math.max(0, s * 1000);
    const d = Date.parse(ra);
    if (Number.isFinite(d)) return Math.max(0, d - now);
  }
  const reset = Number(headers.get('X-RateLimit-Reset') ?? NaN);
  if (Number.isFinite(reset) && reset > 0) return reset > 1e9 ? Math.max(0, reset * 1000 - now) : reset * 1000;
  return undefined;
}

/** What went wrong with a non-OK answer, and how long to leave the provider alone (undefined = back off). */
export function classifyFailure(
  id: LiveProviderId,
  status: number,
  headers: Headers,
  now: number = Date.now(),
): { problem: ProviderProblem; waitMs?: number } {
  const relayError = headers.get('X-Relay-Error');
  const html = (headers.get('Content-Type') ?? '').includes('text/html');
  if (relayError === 'blocked' || (status === 403 && html)) return { problem: 'blocked', waitMs: BLOCKED_COOLDOWN_MS };
  if (relayError === 'timeout') return { problem: 'timeout' };
  if (relayError === 'unreachable') return { problem: 'network' };
  if (status === 429) {
    const quota = headers.get('X-RateLimit-Remaining')?.trim() === '0';
    const wait = rateLimitWaitMs(headers, now) ?? (quota ? MAX_LIMIT_WAIT_MS : 120_000);
    return { problem: quota ? 'quota' : 'rate', waitMs: Math.min(MAX_LIMIT_WAIT_MS, Math.max(30_000, wait)) };
  }
  if (id === 'adsbx' && (status === 401 || status === 403)) return { problem: 'auth', waitMs: BLOCKED_COOLDOWN_MS };
  return { problem: 'http' };
}

/** ADS-B Exchange requests left this month, as counted on this device. */
export function adsbxRemaining(): number {
  const month = new Date().toISOString().slice(0, 7);
  try {
    const raw = JSON.parse(localStorage.getItem(ADSBX_USAGE_KEY) ?? 'null') as { month?: string; count?: number } | null;
    if (raw && raw.month === month && typeof raw.count === 'number') return ADSBX_MONTHLY_LIMIT - raw.count;
  } catch {
    /* ignore */
  }
  return ADSBX_MONTHLY_LIMIT;
}

/** Count ADS-B Exchange requests per calendar month (RapidAPI's quota headers are not readable via CORS). */
function countAdsbxRequest(): number {
  const month = new Date().toISOString().slice(0, 7);
  let used = 0;
  try {
    const raw = JSON.parse(localStorage.getItem(ADSBX_USAGE_KEY) ?? 'null') as { month?: string; count?: number } | null;
    if (raw && raw.month === month && typeof raw.count === 'number') used = raw.count;
    used++;
    localStorage.setItem(ADSBX_USAGE_KEY, JSON.stringify({ month, count: used }));
  } catch {
    used++;
  }
  return ADSBX_MONTHLY_LIMIT - used;
}

/**
 * Polls the data sources: tries providers in order, falls back to the next one
 * on failure (with exponential cool-down), never sends more than one request
 * per second to a provider, and pauses while the page is hidden.
 */
export class Feed {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | null = null;
  private running = false;
  /** Incremented per poll; stale polls stop when it changes. */
  private gen = 0;
  private lastRequestAt: Partial<Record<LiveProviderId, number>> = {};
  private cooldownUntil: Partial<Record<LiveProviderId, number>> = {};
  private failures: Partial<Record<LiveProviderId, number>> = {};
  private health: Partial<Record<LiveProviderId, ProviderHealth>> = {};
  private status: FeedStatus = { state: 'idle', health: {} };
  /** Query of the last successful update. */
  lastQuery: FeedQuery | null = null;

  constructor(private readonly o: FeedOptions) {
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  start(): void {
    this.running = true;
    this.schedule(0);
  }

  stop(): void {
    this.running = false;
    this.clearTimer();
    this.gen++;
    this.controller?.abort();
  }

  /**
   * Fetch again soon, e.g. after the range, the location or the map view
   * changed. ADS-B Exchange (10,000 requests a month) is still asked at most
   * once per its polling interval.
   */
  refresh(delayMs = 500): void {
    if (!this.running) return;
    this.schedule(Math.max(delayMs, this.adsbxWaitMs()));
  }

  /** Epoch ms of the latest request to any provider (0 = none yet). */
  lastRequestTime(): number {
    return Math.max(0, ...Object.values(this.lastRequestAt));
  }

  /**
   * Wait for a provider's turn and count the request, for lookups made outside
   * the regular polling (search, a selected aircraft far away): together with
   * the polls they stay within one request per `gapMs`.
   */
  async pace(id: LiveProviderId, signal?: AbortSignal): Promise<void> {
    for (;;) {
      const wait = (this.lastRequestAt[id] ?? 0) + PROVIDERS[id].gapMs - Date.now();
      if (wait <= 0) break;
      await sleep(wait);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    this.lastRequestAt[id] = Date.now();
  }

  /** Time left before ADS-B Exchange may be asked again, when it is the source in use. */
  private adsbxWaitMs(): number {
    const s = this.o.settings();
    if (s.demo || (s.source !== 'adsbx' && this.status.provider !== 'adsbx')) return 0;
    const last = this.lastRequestAt.adsbx;
    return last === undefined ? 0 : Math.max(0, last + PROVIDERS.adsbx.minPollSec * 1000 - Date.now());
  }

  /**
   * Forget failures (e.g. after the relay URL or key changed). With `fresh` the
   * last update is forgotten too (sample data switched on or off).
   */
  resetProviders(fresh = false): void {
    this.cooldownUntil = {};
    this.failures = {};
    this.health = {};
    const base: Omit<FeedStatus, 'health'> = fresh ? { state: 'loading' } : this.status;
    this.setStatus({ ...base, state: base.state === 'error' ? 'loading' : base.state, error: undefined, rateLimited: undefined });
  }

  getStatus(): FeedStatus {
    return this.status;
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      this.clearTimer();
      this.gen++;
      this.controller?.abort();
      this.setStatus({ ...this.status, state: 'paused' });
    } else if (this.running) {
      this.schedule(0);
    }
  };

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(ms: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => void this.poll(), ms);
  }

  private setStatus(s: Omit<FeedStatus, 'health'>): void {
    this.status = { ...s, health: { ...this.health } };
    this.o.onStatus(this.status);
  }

  /** Record a failure and leave the provider alone for a while (exponential back-off by default). */
  private fail(id: LiveProviderId, problem: ProviderProblem, httpStatus?: number, waitMs?: number): void {
    const n = (this.failures[id] ?? 0) + 1;
    this.failures[id] = n;
    const now = Date.now();
    const until = now + (waitMs ?? Math.min(300_000, 15_000 * 2 ** (n - 1)));
    this.cooldownUntil[id] = until;
    this.health[id] = { ok: false, lastTry: now, lastOk: this.health[id]?.lastOk, problem, httpStatus, retryAt: until };
  }

  private succeed(id: LiveProviderId, at: number): void {
    this.failures[id] = 0;
    this.cooldownUntil[id] = 0;
    this.health[id] = { ok: true, lastTry: at, lastOk: at };
  }

  private async poll(): Promise<void> {
    this.timer = undefined;
    if (!this.running || document.hidden) return;
    const gen = ++this.gen;
    this.controller?.abort();
    this.controller = null;

    const s = this.o.settings();
    const q = this.o.query();

    if (s.demo) {
      const now = Date.now();
      const anchor = this.o.demoAnchor();
      this.o.tracks.ingest(this.o.demo.snapshot(anchor.lat, anchor.lon, now), now);
      this.lastQuery = q;
      this.setStatus({ state: 'ok', provider: 'demo', lastOk: now });
      this.o.onData();
      this.schedule(DEMO_INTERVAL_MS);
      return;
    }

    const ctx = { relayUrl: s.relayUrl, adsbxKey: s.adsbxKey };
    const chain = providerChain(s.source, ctx);
    if (chain.length === 0) {
      this.setStatus({ state: 'error', error: 'noRelay' });
      this.schedule(10_000);
      return;
    }

    const now = Date.now();
    const ready = chain.filter((id) => (this.cooldownUntil[id] ?? 0) <= now);
    if (ready.length === 0) {
      const next = Math.min(...chain.map((id) => this.cooldownUntil[id] ?? now));
      this.setStatus({ ...this.status, state: 'error', error: 'allFailed' });
      this.schedule(Math.max(1000, next - now));
      return;
    }
    if (!this.status.lastOk && this.status.state !== 'error') this.setStatus({ ...this.status, state: 'loading' });

    let rateLimited: LiveProviderId | undefined;
    for (const id of ready) {
      const info = PROVIDERS[id];
      const wait = (this.lastRequestAt[id] ?? 0) + info.gapMs - Date.now();
      if (wait > 0) {
        await sleep(wait);
        if (gen !== this.gen) return;
      }
      const spec = buildRequest(id, q.lat, q.lon, q.radiusNm, ctx);
      if (!spec) continue;
      const controller = new AbortController();
      this.controller = controller;
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      this.lastRequestAt[id] = Date.now();
      try {
        const res = await fetch(spec.url, { ...spec.init, signal: controller.signal, cache: 'no-store' });
        if (gen !== this.gen) return;
        if (!res.ok) {
          const f = classifyFailure(id, res.status, res.headers);
          if (res.status === 429) rateLimited = id;
          this.fail(id, f.problem, res.status, f.waitMs);
          continue;
        }
        let json: unknown;
        try {
          json = await res.json();
        } catch {
          if (gen !== this.gen) return;
          this.fail(id, 'data', res.status);
          continue;
        }
        if (gen !== this.gen) return;
        const receivedAt = Date.now();
        this.o.tracks.ingest(parseFeed(json, receivedAt), receivedAt);
        this.succeed(id, receivedAt);
        this.lastQuery = q;

        let quota: FeedStatus['quota'];
        if (id === 'adsbx') {
          quota = { provider: id, remaining: countAdsbxRequest(), limit: ADSBX_MONTHLY_LIMIT };
        } else {
          const rem = Number(res.headers.get('X-RateLimit-Remaining') ?? NaN);
          if (Number.isFinite(rem)) quota = { provider: id, remaining: rem };
        }
        this.setStatus({ state: 'ok', provider: id, lastOk: receivedAt, quota, rateLimited });
        this.o.onData();
        this.schedule(Math.max(s.intervalSec, info.minPollSec) * 1000);
        return;
      } catch {
        if (gen !== this.gen) return;
        // Our own timeout aborts the request; anything else is a connection failure.
        this.fail(id, controller.signal.aborted ? 'timeout' : 'network');
      } finally {
        clearTimeout(timeout);
      }
    }

    this.setStatus({ ...this.status, state: 'error', error: 'allFailed', rateLimited });
    this.schedule(RETRY_MS);
  }
}
