/** Mean Earth radius (m). */
export const EARTH_R = 6371008.8;
export const FT_TO_M = 0.3048;
export const KT_TO_MS = 1852 / 3600;
export const NM_TO_M = 1852;

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export interface LatLon {
  lat: number;
  lon: number;
}

/** Great-circle distance (m) by the haversine formula. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * D2R;
  const p2 = lat2 * D2R;
  const dp = (lat2 - lat1) * D2R;
  const dl = (lon2 - lon1) * D2R;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing (forward azimuth) from point 1 to point 2, degrees 0..360. */
export function initialBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * D2R;
  const p2 = lat2 * D2R;
  const dl = (lon2 - lon1) * D2R;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return normDeg(Math.atan2(y, x) * R2D);
}

/** Point reached from (lat, lon) going `distM` metres on initial bearing `brgDeg`. */
export function destination(lat: number, lon: number, brgDeg: number, distM: number): LatLon {
  const d = distM / EARTH_R;
  const t = brgDeg * D2R;
  const p1 = lat * D2R;
  const l1 = lon * D2R;
  const sinP2 = Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t);
  const p2 = Math.asin(Math.max(-1, Math.min(1, sinP2)));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * sinP2);
  return { lat: p2 * R2D, lon: ((((l2 * R2D + 540) % 360) + 360) % 360) - 180 };
}

/**
 * Elevation (look-up) angle in degrees:
 *   atan2(targetAlt − observerAlt − d²/2R, d)
 * The d²/2R term accounts for the curvature of the Earth.
 */
export function elevationDeg(groundDistM: number, targetAltM: number, observerAltM: number): number {
  const drop = (groundDistM * groundDistM) / (2 * EARTH_R);
  return Math.atan2(targetAltM - observerAltM - drop, groundDistM) * R2D;
}

/** Normalize to 0..360. */
export function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed smallest difference to − from, in −180..180 (positive = clockwise / to the right). */
export function signedDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

export function toRad(deg: number): number {
  return deg * D2R;
}

export function toDeg(rad: number): number {
  return rad * R2D;
}
