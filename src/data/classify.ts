import { FT_TO_M } from '../geo/geo';
import type { Aircraft, FilterId } from '../types';
import { MIL_KINDS, operatorOf, PUBLIC_KINDS } from './operators';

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

/**
 * ICAO type designators of propeller aircraft (turboprops and pistons), in
 * addition to emitter category A1 (light aircraft).
 */
export const PROP_TYPES: ReadonlySet<string> = new Set([
  // Regional turboprops
  'AT43', 'AT44', 'AT45', 'AT46', 'AT72', 'AT73', 'AT75', 'AT76', 'DH8A', 'DH8B', 'DH8C', 'DH8D',
  'SF34', 'SB20', 'F27', 'F50', 'JS31', 'JS32', 'JS41', 'E110', 'E120', 'D228', 'D328', 'B190',
  'SW3', 'SW4', 'SH33', 'SH36', 'SC7', 'L410', 'Y12', 'MA60', 'AN24', 'AN26', 'AN28', 'AN30',
  'AN32', 'A140', 'I114', 'IL18', 'ATP', 'C212', 'CN35', 'C295', 'DHC6', 'DHC7', 'BN2P', 'TRIS',
  // Military and large turboprops
  'C130', 'C30J', 'C160', 'C27J', 'A400', 'P3', 'E2', 'US2', 'AN12', 'AN22', 'TU95', 'P8T',
  'PC7', 'PC9', 'PC21', 'TEX2', 'T34', 'T6', 'E314',
  // Business and utility turboprops
  'BE10', 'BE20', 'BE30', 'B350', 'BE9L', 'BE9T', 'BE99', 'C208', 'F406', 'C425', 'C441', 'PC12',
  'PC6T', 'TBM7', 'TBM8', 'TBM9', 'P180', 'MU2', 'PAY1', 'PAY2', 'PAY3', 'PAY4', 'KODI', 'AC90',
  'AC95', 'DHC2', 'DHC3', 'GA8', 'P68', 'EPIC', 'M600',
  // Piston singles and twins
  'C150', 'C152', 'C162', 'C170', 'C172', 'C175', 'C177', 'C180', 'C182', 'C185', 'C195', 'C206',
  'C207', 'C210', 'P210', 'C303', 'C310', 'C320', 'C340', 'C402', 'C404', 'C414', 'C421', 'PA18',
  'PA20', 'PA22', 'PA23', 'PA24', 'PA25', 'PA27', 'PA28', 'P28A', 'P28B', 'P28R', 'P28T', 'PA30',
  'PA31', 'PA32', 'P32R', 'P32T', 'PA34', 'PA38', 'PA44', 'PA46', 'AEST', 'BE23', 'BE24', 'BE33',
  'BE35', 'BE36', 'BE55', 'BE58', 'BE60', 'BE76', 'BE95', 'M20P', 'M20T', 'SR20', 'SR22', 'S22T',
  'DA20', 'DA40', 'DA42', 'DA50', 'DA62', 'DV20', 'G115', 'G120', 'TB10', 'TB20', 'TB21', 'TOBA',
  'DR40', 'AA1', 'AA5', 'RV4', 'RV6', 'RV7', 'RV8', 'RV9', 'RV10', 'RV12', 'E300', 'PTS1', 'PTS2',
  'YK52', 'Z42', 'AN2', 'DC3', 'P51', 'SPIT', 'J3', 'CH7A', 'C42', 'CRUZ',
]);

/** Light jets that report emitter category A1. */
const LIGHT_JETS: ReadonlySet<string> = new Set(['SF50', 'EA50', 'C510', 'HDJT', 'PRM1', 'E50P', 'C25M']);

const EMERGENCY_SQUAWKS: ReadonlySet<string> = new Set(['7500', '7600', '7700']);

/** Altitude below which an airborne aircraft is "low" (m). */
export const LOW_ALT_M = 1000;

export function isHeli(a: Aircraft): boolean {
  return a.category === 'A7' || (a.typeCode !== undefined && HELI_TYPES.has(a.typeCode));
}

/**
 * Military: Self-Defense Forces or US forces by operator, else the data
 * source's military flag (dbFlags bit 0). An aircraft known to belong to the
 * coast guard, police, fire or another public body is not military even when
 * a database flags it so.
 */
export function isMil(a: Aircraft): boolean {
  const op = operatorOf(a);
  if (op) return MIL_KINDS.has(op.kind);
  return (a.dbFlags & 1) !== 0;
}

/** Public service: 海上保安庁, police, fire departments, doctor helicopters and other government bodies. */
export function isPublic(a: Aircraft): boolean {
  const op = operatorOf(a);
  return op !== null && PUBLIC_KINDS.has(op.kind);
}

/** The 「官・軍」 filter: military or public service. */
export function isGovMil(a: Aircraft): boolean {
  return isMil(a) || isPublic(a);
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
      return isGovMil(a);
    case 'low':
      return isLow(a);
    case 'emg':
      return isEmergency(a);
  }
}

/** Colour role: emergency > military > public service > helicopter > ground > normal. */
export type ColorRole = 'emg' | 'mil' | 'pub' | 'heli' | 'normal' | 'ground';

export function colorRole(a: Aircraft): ColorRole {
  if (isEmergency(a)) return 'emg';
  if (isMil(a)) return 'mil';
  if (isPublic(a)) return 'pub';
  if (isHeli(a)) return 'heli';
  if (a.onGround) return 'ground';
  return 'normal';
}

/** Propeller aircraft: known prop type, or a light aircraft / glider / ultralight category. */
export function isProp(a: Aircraft): boolean {
  if (a.typeCode !== undefined) {
    if (PROP_TYPES.has(a.typeCode)) return true;
    if (LIGHT_JETS.has(a.typeCode)) return false;
  }
  return a.category === 'A1' || a.category === 'B1' || a.category === 'B4';
}

export type ShapeKind = 'jet' | 'prop' | 'heli' | 'mil' | 'unknown';

export const SHAPES: readonly ShapeKind[] = ['jet', 'prop', 'heli', 'mil', 'unknown'];

/**
 * Symbol shape: helicopter > military > propeller > unknown > jet. "Unknown" is an
 * aircraft with neither type nor category, or without any direction to point in.
 */
export function shapeKind(a: Aircraft): ShapeKind {
  if (isHeli(a)) return 'heli';
  if (isMil(a)) return 'mil';
  if (a.trackDeg === undefined && a.trueHeadingDeg === undefined) return 'unknown';
  if (isProp(a)) return 'prop';
  if (a.typeCode === undefined && a.category === undefined) return 'unknown';
  return 'jet';
}

/**
 * Inside the map's altitude range. minFt 0 = from the ground up (aircraft on
 * the ground included); maxFt null = no upper limit. While the range is
 * narrowed, aircraft without an altitude are left out.
 */
export function inAltRange(a: Aircraft, minFt: number, maxFt: number | null): boolean {
  if (minFt <= 0 && maxFt === null) return true;
  if (a.onGround) return minFt <= 0;
  if (a.altFt === undefined) return false;
  return a.altFt >= minFt && (maxFt === null || a.altFt <= maxFt);
}

/** Counts per filter for the filter bar. */
export function countByFilter(list: readonly Aircraft[]): Record<FilterId, number> {
  const c: Record<FilterId, number> = { all: 0, heli: 0, mil: 0, low: 0, emg: 0 };
  for (const a of list) {
    c.all++;
    if (isHeli(a)) c.heli++;
    if (isGovMil(a)) c.mil++;
    if (isLow(a)) c.low++;
    if (isEmergency(a)) c.emg++;
  }
  return c;
}
