import { t, type MsgKey } from '../i18n';
import type { Aircraft } from '../types';
import { airlineName, airlineOf } from './airlines';
import { isMil } from './classify';
import { MIL_KINDS, operatorOf, type Operator } from './operators';
import { routeAirportCode, routeAirportName, type FlightRoute } from './routes';

/** What an aircraft calls itself on screen: callsign, else registration, else ICAO address. */
export function callsignOf(a: Aircraft): string {
  return a.flight ?? a.reg ?? a.hex.toUpperCase();
}

/** Operator as written on a badge: the body when known (警視庁, 東京消防庁…), else the operator. */
export function operatorLabel(op: Operator): string {
  return op.unit ? t(`opUnit.${op.unit}` as MsgKey) : t(`op.${op.kind}` as MsgKey);
}

/** Short operator tag for data tags on the radar and the map (海保, 空自…). */
export function operatorShort(op: Operator): string {
  if (op.unit === 'mpd') return t('opUnit.mpd');
  return t(`opShort.${op.kind}` as MsgKey);
}

/** First line of a data tag: callsign, with the operator's short tag after it. */
export function tagLine1(a: Aircraft): string {
  const op = operatorOf(a);
  const call = callsignOf(a);
  return op ? `${call} ${operatorShort(op)}` : call;
}

/** Airline name in the UI language, from the callsign. */
export function airlineLabel(a: Aircraft): string | undefined {
  const al = airlineOf(a);
  return al ? airlineName(al) : undefined;
}

/**
 * Operator badge: [badge class, text], e.g. ['pub', '海上保安庁'] or
 * ['mil', '航空自衛隊']; a military aircraft of unknown operator gets 軍用.
 */
export function operatorBadge(a: Aircraft): [string, string] | null {
  const op = operatorOf(a);
  if (op) return [MIL_KINDS.has(op.kind) ? 'mil' : 'pub', operatorLabel(op)];
  return isMil(a) ? ['mil', t('badge.mil')] : null;
}

/** Route in a few characters: names in Japanese (羽田 → 新千歳), codes in English (HND → CTS). */
export function routeShort(r: FlightRoute, lang: 'ja' | 'en'): string {
  const name = lang === 'ja' ? routeAirportName : routeAirportCode;
  return `${name(r.from)} → ${name(r.to)}`;
}

/** Route with names and codes (羽田 HND → 新千歳 CTS). */
export function routeLong(r: FlightRoute): string {
  const one = (x: FlightRoute['from']): string => `${routeAirportName(x)} ${routeAirportCode(x)}`;
  return `${one(r.from)} → ${one(r.to)}`;
}
