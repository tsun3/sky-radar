import { detectLang, type Lang } from '../i18n';
import type { Units } from '../i18n/format';
import type { ColorMode } from '../map/colors';
import type { FilterId, LocationMode, SourceSetting } from '../types';

export type AppMode = 'radar' | 'map';

export interface Settings {
  lang: Lang;
  source: SourceSetting;
  intervalSec: number;
  /** Relay URL override; empty = built-in default. */
  relayUrl: string;
  locMode: LocationMode;
  presetId: string;
  manual: { lat: number; lon: number; altM: number };
  demo: boolean;
  /** Radar range (m). */
  rangeM: number;
  filter: FilterId;
  /** Convert magnetic compass headings to true north. */
  declination: boolean;
  /** Units chosen by the user; null = follow the language. */
  units: Units | null;
  /** Background map under the radar. */
  map: boolean;
  /** Airports, bases and heliports on the radar and the map. */
  airports: boolean;
  /** Mode shown at start: the last one used. */
  mode: AppMode;
  /** Aircraft colours on the map: by altitude or by type. */
  colorMode: ColorMode;
  /** Altitude range shown on the map (ft). 0 = from the ground up (aircraft on the ground included). */
  altMinFt: number;
  /** Upper end (ft); null = no upper limit. */
  altMaxFt: number | null;
}

const KEY = 'skyradar.settings.v1';
const KEY_ADSBX = 'skyradar.adsbxKey';

export const INTERVAL_CHOICES = [5, 10, 15, 30] as const;

export function defaultSettings(): Settings {
  return {
    lang: detectLang(),
    source: 'auto',
    intervalSec: 5,
    relayUrl: '',
    locMode: 'gps',
    presetId: 'tokyo',
    manual: { lat: 35.6812, lon: 139.7671, altM: 0 },
    demo: false,
    rangeM: 20_000,
    filter: 'all',
    declination: true,
    units: null,
    map: true,
    airports: true,
    mode: 'radar',
    colorMode: 'alt',
    altMinFt: 0,
    altMaxFt: null,
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object';
}

function pick<T>(v: unknown, ok: (x: unknown) => boolean, dflt: T): T {
  return ok(v) ? (v as T) : dflt;
}

const finite = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);

export function loadSettings(): Settings {
  const d = defaultSettings();
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    raw = null;
  }
  if (!isObj(raw)) return d;
  const m = isObj(raw.manual) ? raw.manual : {};
  return {
    lang: pick(raw.lang, (x) => x === 'ja' || x === 'en', d.lang),
    source: pick(raw.source, (x) => ['auto', 'adsbfi', 'adsblol', 'adsbx'].includes(x as string), d.source),
    intervalSec: pick(raw.intervalSec, (x) => INTERVAL_CHOICES.includes(x as 5), d.intervalSec),
    relayUrl: pick(raw.relayUrl, (x) => typeof x === 'string', d.relayUrl),
    locMode: pick(raw.locMode, (x) => ['gps', 'preset', 'manual'].includes(x as string), d.locMode),
    presetId: pick(raw.presetId, (x) => typeof x === 'string', d.presetId),
    manual: {
      lat: pick(m.lat, (x) => finite(x) && Math.abs(x as number) <= 90, d.manual.lat),
      lon: pick(m.lon, (x) => finite(x) && Math.abs(x as number) <= 180, d.manual.lon),
      altM: pick(m.altM, finite, d.manual.altM),
    },
    demo: pick(raw.demo, (x) => typeof x === 'boolean', d.demo),
    rangeM: pick(raw.rangeM, (x) => finite(x) && (x as number) > 0, d.rangeM),
    filter: pick(raw.filter, (x) => ['all', 'heli', 'mil', 'low', 'emg'].includes(x as string), d.filter),
    declination: pick(raw.declination, (x) => typeof x === 'boolean', d.declination),
    units: parseUnits(raw.units),
    map: pick(raw.map, (x) => typeof x === 'boolean', d.map),
    airports: pick(raw.airports, (x) => typeof x === 'boolean', d.airports),
    mode: pick(raw.mode, (x) => x === 'radar' || x === 'map', d.mode),
    colorMode: pick(raw.colorMode, (x) => x === 'alt' || x === 'type', d.colorMode),
    ...parseAltRange(raw.altMinFt, raw.altMaxFt),
  };
}

/** Highest altitude the range can be set to (ft). */
export const ALT_RANGE_MAX_FT = 60_000;

function parseAltRange(minV: unknown, maxV: unknown): { altMinFt: number; altMaxFt: number | null } {
  const min = finite(minV) && (minV as number) > 0 && (minV as number) < ALT_RANGE_MAX_FT ? (minV as number) : 0;
  const max = finite(maxV) && (maxV as number) > min && (maxV as number) <= ALT_RANGE_MAX_FT ? (maxV as number) : null;
  return { altMinFt: min, altMaxFt: max };
}

function parseUnits(v: unknown): Units | null {
  if (!isObj(v)) return null;
  const alt = v.alt === 'm' || v.alt === 'ft' ? v.alt : null;
  const speed = v.speed === 'kmh' || v.speed === 'kt' ? v.speed : null;
  const dist = v.dist === 'km' || v.dist === 'nm' ? v.dist : null;
  return alt && speed && dist ? { alt, speed, dist } : null;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or disabled */
  }
}

export function loadAdsbxKey(): string {
  try {
    return localStorage.getItem(KEY_ADSBX) ?? '';
  } catch {
    return '';
  }
}

export function saveAdsbxKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEY_ADSBX, key);
    else localStorage.removeItem(KEY_ADSBX);
  } catch {
    /* ignore */
  }
}

/** Relay URL baked in at build time; on localhost the Vite dev/preview server provides /relay. */
export function defaultRelayUrl(): string {
  const env = (import.meta.env.VITE_RELAY_URL as string | undefined) ?? '';
  if (env) return env;
  const host = typeof location !== 'undefined' ? location.hostname : '';
  if (host === 'localhost' || host === '127.0.0.1') return '/relay';
  return '';
}

/**
 * Tidy a relay URL as typed or pasted: spaces, trailing slashes and the
 * `/health` check page are dropped, and a bare host name gets https://.
 */
export function cleanRelayUrl(v: string): string {
  let u = v.trim().replace(/\/+$/, '');
  u = u.replace(/\/health$/i, '').replace(/\/+$/, '');
  if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && !u.startsWith('/') && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/|$)/i.test(u)) {
    u = `https://${u}`;
  }
  return u;
}

export function effectiveRelayUrl(s: Settings): string {
  return s.relayUrl.trim() || defaultRelayUrl();
}
