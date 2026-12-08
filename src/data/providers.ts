import type { SourceSetting } from '../types';

export type LiveProviderId = 'adsbfi' | 'adsblol' | 'adsbx';

export interface ProviderInfo {
  id: LiveProviderId;
  label: string;
  homepage: string;
  /** Minimum polling interval for this provider (s). */
  minPollSec: number;
  /** Minimum gap between two requests to this provider (ms) — at most 1 request/s. */
  gapMs: number;
}

export const PROVIDERS: Record<LiveProviderId, ProviderInfo> = {
  adsbfi: { id: 'adsbfi', label: 'adsb.fi', homepage: 'https://adsb.fi/', minPollSec: 5, gapMs: 1100 },
  adsblol: { id: 'adsblol', label: 'adsb.lol', homepage: 'https://adsb.lol/', minPollSec: 5, gapMs: 1100 },
  adsbx: {
    id: 'adsbx',
    label: 'ADS-B Exchange',
    homepage: 'https://www.adsbexchange.com/',
    minPollSec: 15,
    gapMs: 1100,
  },
};

export const ADSBX_HOST = 'adsbexchange-com1.p.rapidapi.com';
export const MAX_RADIUS_NM = 250;

export interface RequestContext {
  /** Relay base URL (Cloudflare Worker), e.g. https://sky-radar-relay.example.workers.dev */
  relayUrl: string;
  /** RapidAPI key for ADS-B Exchange (kept in localStorage only). */
  adsbxKey: string;
}

export interface RequestSpec {
  url: string;
  init: RequestInit;
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

export function clampRadiusNm(nm: number): number {
  return Math.max(1, Math.min(MAX_RADIUS_NM, Math.ceil(nm)));
}

/** Build the HTTP request for a provider, or null when it is not configured. */
export function buildRequest(
  id: LiveProviderId,
  lat: number,
  lon: number,
  radiusNm: number,
  ctx: RequestContext,
): RequestSpec | null {
  const la = lat.toFixed(4);
  const lo = lon.toFixed(4);
  const d = clampRadiusNm(radiusNm);
  const relay = trimSlash(ctx.relayUrl.trim());
  switch (id) {
    case 'adsbfi':
      return relay ? { url: `${relay}/fi/${la}/${lo}/${d}`, init: {} } : null;
    case 'adsblol':
      return relay ? { url: `${relay}/lol/${la}/${lo}/${d}`, init: {} } : null;
    case 'adsbx': {
      const key = ctx.adsbxKey.trim();
      if (!key) return null;
      return {
        url: `https://${ADSBX_HOST}/v2/lat/${la}/lon/${lo}/dist/${d}/`,
        init: { headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': ADSBX_HOST } },
      };
    }
  }
}

/** Providers to try, in order. "auto" = adsb.fi → adsb.lol → ADS-B Exchange (if a key is set). */
export function providerChain(setting: SourceSetting, ctx: RequestContext): LiveProviderId[] {
  const ids: LiveProviderId[] = setting === 'auto' ? ['adsbfi', 'adsblol', 'adsbx'] : [setting];
  return ids.filter((id) => buildRequest(id, 0, 0, 1, ctx) !== null);
}
