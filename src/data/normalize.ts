import type { Aircraft, SourceKind } from '../types';

export interface FeedSnapshot {
  aircraft: Aircraft[];
  /** Server snapshot time (epoch ms) as reported, or the receive time. */
  serverNow: number;
  receivedAt: number;
}

/** Positions older than this are dropped (s). */
export const MAX_POSITION_AGE_S = 60;

type Rec = Record<string, unknown>;

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s === '' ? undefined : s;
}

/**
 * Callsign without the "@" padding of Mode S identification messages: some
 * transponders send "@@@@@@@@" (no callsign set), which means none.
 */
export function callsign(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/@/g, '').trim();
  return s === '' ? undefined : s;
}

export function sourceKind(type: unknown): SourceKind {
  if (typeof type !== 'string') return 'unknown';
  if (type === 'mlat') return 'mlat';
  if (type.startsWith('adsb')) return 'adsb';
  if (type.startsWith('adsr')) return 'adsr';
  if (type.startsWith('tisb')) return 'tisb';
  if (type === 'adsc') return 'adsc';
  if (type === 'mode_s') return 'modes';
  if (type === 'other') return 'other';
  return 'unknown';
}

/** `now` is seconds (adsb.fi v2) or milliseconds (adsb.fi v3, adsb.lol, ADSBx). */
export function toEpochMs(now: unknown): number | undefined {
  const n = num(now);
  if (n === undefined || n <= 0) return undefined;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

/**
 * Parse a readsb v2 style response ({ ac: [...] } or { aircraft: [...] }).
 * Position timestamps are anchored to the server snapshot time when the device
 * clock agrees with it (so cached responses are aged correctly), otherwise to
 * the receive time.
 */
export function parseFeed(json: unknown, receivedAt: number): FeedSnapshot {
  const root: Rec = json !== null && typeof json === 'object' ? (json as Rec) : {};
  const list = Array.isArray(root.ac) ? root.ac : Array.isArray(root.aircraft) ? root.aircraft : [];
  const serverNow = toEpochMs(root.now) ?? receivedAt;
  const base = Math.abs(receivedAt - serverNow) < 30_000 ? serverNow : receivedAt;

  const aircraft: Aircraft[] = [];
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;
    const a = parseAircraft(item as Rec, base);
    if (a) aircraft.push(a);
  }
  return { aircraft, serverNow, receivedAt };
}

export function parseAircraft(r: Rec, base: number): Aircraft | null {
  const hex = str(r.hex)?.toLowerCase();
  const lat = num(r.lat);
  const lon = num(r.lon);
  if (!hex || lat === undefined || lon === undefined) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const seenPos = num(r.seen_pos) ?? 0;
  if (seenPos > MAX_POSITION_AGE_S) return null;
  const seen = num(r.seen) ?? seenPos;

  const onGround = r.alt_baro === 'ground';
  const altBaroFt = num(r.alt_baro);
  const altGeomFt = num(r.alt_geom);
  const altFt = altGeomFt ?? altBaroFt;

  return {
    hex,
    flight: callsign(r.flight),
    reg: str(r.r),
    typeCode: str(r.t)?.toUpperCase(),
    desc: str(r.desc),
    ownOp: str(r.ownOp),
    year: str(r.year),
    category: str(r.category)?.toUpperCase(),
    dbFlags: num(r.dbFlags) ?? 0,
    lat,
    lon,
    posTime: base - seenPos * 1000,
    seenTime: base - seen * 1000,
    onGround,
    altBaroFt,
    altGeomFt,
    altFt,
    gsKt: num(r.gs),
    trackDeg: num(r.track),
    trueHeadingDeg: num(r.true_heading),
    vRateFpm: num(r.geom_rate) ?? num(r.baro_rate),
    squawk: str(r.squawk),
    emergency: str(r.emergency),
    source: sourceKind(r.type),
    rssi: num(r.rssi),
  };
}
