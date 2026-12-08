import type { ProviderId, SourceSetting } from '../types';
import type { DemoTraffic } from './demo';
import { parseFeed } from './normalize';
import { buildRequest, PROVIDERS, providerChain, type LiveProviderId } from './providers';
import type { TrackStore } from './tracks';

export type FeedState = 'idle' | 'loading' | 'ok' | 'error' | 'paused';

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
  settings: () => FeedSettings;
  onStatus: (s: FeedStatus) => void;
  onData: () => void;
}

const DEMO_INTERVAL_MS = 2000;
const RETRY_MS = 5000;
const TIMEOUT_MS = 10_000;
const ADSBX_USAGE_KEY = 'skyradar.adsbxUsage';
const ADSBX_MONTHLY_LIMIT = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function retryAfterMs(res: Response): number | undefined {
  const v = res.headers.get('Retry-After');
  if (!v) return undefined;
  const s = Number(v);
  if (Number.isFinite(s)) return Math.min(3600, Math.max(5, s)) * 1000;
  const d = Date.parse(v);
  return Number.isFinite(d) ? Math.max(5000, d - Date.now()) : undefined;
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
  private status: FeedStatus = { state: 'idle' };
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

  /** Fetch again soon, e.g. after the range or location changed. */
  refresh(delayMs = 500): void {
    if (!this.running) return;
    this.schedule(delayMs);
  }

  /** Forget failures (e.g. after the relay URL or key changed). */
  resetProviders(): void {
    this.cooldownUntil = {};
    this.failures = {};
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

  private setStatus(s: FeedStatus): void {
    this.status = s;
    this.o.onStatus(s);
  }

  private penalize(id: LiveProviderId, ms?: number): void {
    const n = (this.failures[id] ?? 0) + 1;
    this.failures[id] = n;
    this.cooldownUntil[id] = Date.now() + (ms ?? Math.min(300_000, 15_000 * 2 ** (n - 1)));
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
      this.o.tracks.ingest(this.o.demo.snapshot(q.lat, q.lon, now), now);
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
    if (!this.status.lastOk) this.setStatus({ ...this.status, state: 'loading' });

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
        if (res.status === 429) {
          rateLimited = id;
          this.penalize(id, retryAfterMs(res) ?? 120_000);
          continue;
        }
        if (!res.ok) {
          this.penalize(id);
          continue;
        }
        const json: unknown = await res.json();
        if (gen !== this.gen) return;
        const receivedAt = Date.now();
        this.o.tracks.ingest(parseFeed(json, receivedAt), receivedAt);
        this.failures[id] = 0;
        this.cooldownUntil[id] = 0;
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
        this.penalize(id);
      } finally {
        clearTimeout(timeout);
      }
    }

    this.setStatus({ ...this.status, state: 'error', error: 'allFailed', rateLimited });
    this.schedule(RETRY_MS);
  }
}
