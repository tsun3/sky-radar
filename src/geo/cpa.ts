import { KT_TO_MS, toRad } from './geo';

export interface CpaResult {
  /** Seconds until the closest point of approach (negative = already passed). */
  tSec: number;
  /** Horizontal distance at the CPA (m). For a receding target this is the current distance. */
  distM: number;
  receding: boolean;
}

/**
 * Closest point of approach between a stationary observer and an aircraft in
 * uniform straight-line motion (local flat-Earth approximation).
 *   r = aircraft position relative to the observer, v = aircraft ground velocity
 *   t = −(r·v)/|v|²,  d = |r + v·t|
 */
export function computeCpa(
  distM: number,
  bearingDeg: number,
  gsKt: number | undefined,
  trackDeg: number | undefined,
): CpaResult | null {
  if (gsKt === undefined || trackDeg === undefined || !(gsKt >= 1)) return null;
  const b = toRad(bearingDeg);
  const rx = distM * Math.sin(b);
  const ry = distM * Math.cos(b);
  const v = gsKt * KT_TO_MS;
  const t = toRad(trackDeg);
  const vx = v * Math.sin(t);
  const vy = v * Math.cos(t);
  const vv = vx * vx + vy * vy;
  const tc = -(rx * vx + ry * vy) / vv;
  if (tc < 0) return { tSec: tc, distM, receding: true };
  return { tSec: tc, distM: Math.hypot(rx + vx * tc, ry + vy * tc), receding: false };
}
