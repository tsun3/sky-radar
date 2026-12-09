import { haversine } from '../geo/geo';
import type { Aircraft } from '../types';
import { airlinesMatching, callsignFromIata, splitCallsign } from './airlines';
import { parseFeed } from './normalize';
import type { Track } from './tracks';
import { typeName } from './typeNames';

/** What a worldwide lookup searches by (relay routes /fi|lol/{kind}/{value}). */
export type LookupKind = 'hex' | 'callsign' | 'reg' | 'type';

/** Callsign of a flight number written with an IATA code (NH208 → ANA208); not for type designators (B789 is not UIA789). */
function iataFlight(q: string): string | null {
  return typeName(q) ? null : callsignFromIata(q);
}

/** Upper case without spaces and hyphens, full-width letters folded, for matching ("ja-861j" → "JA861J"). */
export function squash(s: string): string {
  return s.normalize('NFKC').toUpperCase().replace(/[\s-]+/g, '');
}

/**
 * Loaded aircraft matching a query by callsign, registration, hex or type,
 * ignoring case and hyphens: exact matches first, then prefixes and airlines
 * by name (「ピーチ」, "jetstar"), then (callsign and registration) substrings;
 * nearest to `center` first within each group. A flight number with the
 * airline's IATA code (NH208) finds its callsign (ANA208).
 */
export function matchLocal(
  tracks: readonly Track[],
  query: string,
  center?: { lat: number; lon: number },
  max = 30,
): Track[] {
  const q = squash(query);
  if (q.length < 2) return [];
  const hexQ = q.toLowerCase();
  const airlines = new Set(airlinesMatching(query).map((al) => al.icao));
  const iataCall = iataFlight(q);
  const scored: Array<{ tr: Track; score: number; d: number }> = [];
  for (const tr of tracks) {
    const a = tr.ac;
    const flight = a.flight ? squash(a.flight) : '';
    const reg = a.reg ? squash(a.reg) : '';
    const type = a.typeCode ?? '';
    let score = Infinity;
    if (flight === q || reg === q || a.hex === hexQ || type === q || (iataCall !== null && flight === iataCall)) score = 0;
    else if (flight.startsWith(q) || reg.startsWith(q) || a.hex.startsWith(hexQ) || (q.length >= 2 && type.startsWith(q))) score = 1;
    else if (airlines.size > 0 && airlines.has(splitCallsign(a.flight)?.code ?? '')) score = 1;
    else if (q.length >= 3 && (flight.includes(q) || reg.includes(q))) score = 2;
    if (score === Infinity) continue;
    const d = center ? haversine(center.lat, center.lon, a.lat, a.lon) : 0;
    scored.push({ tr, score, d });
  }
  scored.sort((x, y) => x.score - y.score || x.d - y.d);
  return scored.slice(0, max).map((s) => s.tr);
}

/** Worldwide lookups worth trying for a query, most likely first. */
export function lookupPlan(query: string): Array<{ kind: LookupKind; value: string }> {
  const raw = query.trim().toUpperCase().replace(/\s+/g, '');
  const flat = raw.replace(/-/g, '');
  const plan: Array<{ kind: LookupKind; value: string }> = [];
  // A flight number with the airline's IATA code: its callsign first (NH208 → ANA208).
  const iataCall = iataFlight(flat);
  if (iataCall) plan.push({ kind: 'callsign', value: iataCall });
  const isType = /^[A-Z][A-Z0-9]{1,3}$/.test(flat);
  // A known type designator ("B789") is far more likely meant as a type.
  if (isType && typeName(flat)) plan.push({ kind: 'type', value: flat });
  if (/^[0-9A-F]{6}$/.test(flat)) plan.push({ kind: 'hex', value: flat.toLowerCase() });
  if (/^[A-Z0-9]{2,8}$/.test(flat)) plan.push({ kind: 'callsign', value: flat });
  if (/^[A-Z0-9][A-Z0-9-]{1,9}$/.test(raw)) plan.push({ kind: 'reg', value: raw });
  if (isType && !typeName(flat)) plan.push({ kind: 'type', value: flat });
  return plan;
}

export interface LookupContext {
  relayUrl: string;
  /** adsb.fi refuses this relay: ask adsb.lol only. */
  skipFi: boolean;
  signal?: AbortSignal;
  /** Waits for the provider's turn (rate limit shared with the regular polling). */
  pace?: (provider: 'fi' | 'lol', signal?: AbortSignal) => Promise<void>;
}

export interface LookupResult {
  aircraft: Aircraft[];
  kind?: LookupKind;
  /** Every request failed (no answer, as opposed to no aircraft found). */
  failed: boolean;
}

function base(relayUrl: string): string {
  return relayUrl.trim().replace(/\/+$/, '');
}

/** One lookup on one provider: the aircraft found, or null when the request failed. */
async function ask(
  relay: string,
  provider: 'fi' | 'lol',
  kind: LookupKind,
  value: string,
  ctx: LookupContext,
): Promise<Aircraft[] | null> {
  const signal = ctx.signal;
  try {
    await ctx.pace?.(provider, signal);
    const res = await fetch(`${relay}/${provider}/${kind}/${encodeURIComponent(value)}`, { signal, cache: 'no-store' });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    return parseFeed(json, Date.now()).aircraft;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/** Ask adsb.fi (unless skipped), then adsb.lol if adsb.fi did not answer; adsb.fi has no search by type. */
async function askBoth(relay: string, kind: LookupKind, value: string, ctx: LookupContext): Promise<Aircraft[] | null> {
  if (kind !== 'type' && !ctx.skipFi) {
    const fi = await ask(relay, 'fi', kind, value, ctx);
    if (fi) return fi;
  }
  return ask(relay, 'lol', kind, value, ctx);
}

/**
 * Search every aircraft in the air: tries the lookups of `lookupPlan` in turn
 * and stops at the first that finds something.
 */
export async function lookupWorld(query: string, ctx: LookupContext): Promise<LookupResult> {
  const relay = base(ctx.relayUrl);
  if (!relay) return { aircraft: [], failed: true };
  let answered = false;
  for (const step of lookupPlan(query)) {
    const found = await askBoth(relay, step.kind, step.value, ctx);
    if (found === null) continue;
    answered = true;
    if (found.length > 0) return { aircraft: found, kind: step.kind, failed: false };
  }
  return { aircraft: [], failed: !answered };
}

/** The latest report of one aircraft by its ICAO address, or null. */
export async function fetchHex(hex: string, ctx: LookupContext): Promise<Aircraft | null> {
  const relay = base(ctx.relayUrl);
  if (!relay || !/^[0-9a-f]{6}$/.test(hex)) return null;
  const found = await askBoth(relay, 'hex', hex, ctx);
  return found?.find((a) => a.hex === hex) ?? null;
}
