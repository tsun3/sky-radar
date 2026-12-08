import { FT_TO_M } from '../geo/geo';
import type { Aircraft, FilterId } from '../types';

/** ICAO type designators of helicopters (in addition to emitter category A7). */
export const HELI_TYPES: ReadonlySet<string> = new Set([
  // Airbus / Eurocopter / Aerospatiale / MBB
  'EC20', 'EC25', 'EC30', 'EC35', 'EC45', 'EC55', 'EC75', 'H160', 'AS32', 'AS3B', 'AS50', 'AS55',
  'AS65', 'PUMA', 'GAZL', 'ALO2', 'ALO3', 'BK17', 'B105', 'NH90', 'TIGR', 'FREL',
  // Leonardo / Agusta / Westland
  'A109', 'A119', 'A129', 'A139', 'A149', 'A169', 'A189', 'EH10', 'LYNX',
  // Bell
  'B06', 'B06T', 'B205', 'B212', 'B214', 'B222', 'B230', 'B407', 'B412', 'B427', 'B429', 'B430',
  'B47G', 'B47J', 'B505', 'B525', 'UH1', 'UH1Y', 'AH1',
  // Boeing / McDonnell Douglas / Hughes
  'H46', 'H47', 'H64', 'H500', 'H269', 'MD52', 'MD60', 'EXPL',
  // Sikorsky
  'H60', 'H53', 'H53S', 'S61', 'S64', 'S76', 'S92', 'H3',
  // Robinson, Enstrom, Schweizer, Guimbal
  'R22', 'R44', 'R66', 'EN28', 'EN48', 'S330', 'G2CA',
  // Kawasaki, Mil, Kamov
  'OH1', 'MI2', 'MI8', 'MI24', 'MI26', 'MI28', 'KA26', 'KA27', 'KA32', 'KA50', 'KA52',
]);

const EMERGENCY_SQUAWKS: ReadonlySet<string> = new Set(['7500', '7600', '7700']);

/** Altitude below which an airborne aircraft is "low" (m). */
export const LOW_ALT_M = 1000;

export function isHeli(a: Aircraft): boolean {
  return a.category === 'A7' || (a.typeCode !== undefined && HELI_TYPES.has(a.typeCode));
}

export function isMil(a: Aircraft): boolean {
  return (a.dbFlags & 1) !== 0;
}

export function isEmergency(a: Aircraft): boolean {
  if (a.squawk !== undefined && EMERGENCY_SQUAWKS.has(a.squawk)) return true;
  return a.emergency !== undefined && a.emergency !== '' && a.emergency !== 'none';
}

/** Airborne and below 1000 m. Aircraft on the ground are not counted as low. */
export function isLow(a: Aircraft): boolean {
  return !a.onGround && a.altFt !== undefined && a.altFt * FT_TO_M < LOW_ALT_M;
}

/** Surface vehicles and obstacles (category C*), which are not aircraft. */
export function isSurfaceObject(a: Aircraft): boolean {
  if (a.category !== undefined && a.category.startsWith('C')) return true;
  return a.typeCode === 'GND' || a.typeCode === 'TWR' || a.typeCode === 'SERV';
}

export function matchesFilter(a: Aircraft, f: FilterId): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'heli':
      return isHeli(a);
    case 'mil':
      return isMil(a);
    case 'low':
      return isLow(a);
    case 'emg':
      return isEmergency(a);
  }
}

/** Colour role: emergency > military > helicopter > normal. */
export type ColorRole = 'emg' | 'mil' | 'heli' | 'normal' | 'ground';

export function colorRole(a: Aircraft): ColorRole {
  if (isEmergency(a)) return 'emg';
  if (isMil(a)) return 'mil';
  if (isHeli(a)) return 'heli';
  if (a.onGround) return 'ground';
  return 'normal';
}

export type ShapeKind = 'jet' | 'heli' | 'mil' | 'unknown';

export function shapeKind(a: Aircraft): ShapeKind {
  if (isHeli(a)) return 'heli';
  if (isMil(a)) return 'mil';
  if (a.trackDeg === undefined && a.trueHeadingDeg === undefined) return 'unknown';
  return 'jet';
}

/** Counts per filter for the filter bar. */
export function countByFilter(list: readonly Aircraft[]): Record<FilterId, number> {
  const c: Record<FilterId, number> = { all: 0, heli: 0, mil: 0, low: 0, emg: 0 };
  for (const a of list) {
    c.all++;
    if (isHeli(a)) c.heli++;
    if (isMil(a)) c.mil++;
    if (isLow(a)) c.low++;
    if (isEmergency(a)) c.emg++;
  }
  return c;
}
