import { computeCpa, type CpaResult } from '../geo/cpa';
import { elevationDeg, FT_TO_M, haversine, initialBearing } from '../geo/geo';
import type { Track } from '../data/tracks';
import type { Observer } from '../types';

export interface SceneItem {
  tr: Track;
  /** Display (interpolated) position. */
  lat: number;
  lon: number;
  distM: number;
  brgDeg: number;
}

export interface PositionSource {
  positionAt(tr: Track, t: number): { lat: number; lon: number };
}

/** Interpolated positions of active tracks within `limitM` of the observer, nearest first. */
export function buildScene(
  tracks: readonly Track[],
  store: PositionSource,
  obs: Observer,
  now: number,
  limitM: number,
): SceneItem[] {
  const out: SceneItem[] = [];
  for (const tr of tracks) {
    const p = store.positionAt(tr, now);
    const distM = haversine(obs.lat, obs.lon, p.lat, p.lon);
    if (distM > limitM) continue;
    out.push({ tr, lat: p.lat, lon: p.lon, distM, brgDeg: initialBearing(obs.lat, obs.lon, p.lat, p.lon) });
  }
  out.sort((a, b) => a.distM - b.distM);
  return out;
}

export interface TargetInfo {
  distM: number;
  brgDeg: number;
  /** Elevation angle (deg); undefined without altitude. */
  elevDeg?: number;
  /** Slant range (m). */
  slantM?: number;
  cpa: CpaResult | null;
}

export function targetInfo(item: SceneItem, obs: Observer): TargetInfo {
  const a = item.tr.ac;
  let elevDeg: number | undefined;
  let slantM: number | undefined;
  if (a.altFt !== undefined && !a.onGround) {
    const altM = a.altFt * FT_TO_M;
    elevDeg = elevationDeg(item.distM, altM, obs.altM);
    slantM = Math.hypot(item.distM, altM - obs.altM);
  } else if (a.onGround) {
    elevDeg = elevationDeg(item.distM, obs.altM, obs.altM);
  }
  return { distM: item.distM, brgDeg: item.brgDeg, elevDeg, slantM, cpa: computeCpa(item.distM, item.brgDeg, a.gsKt, a.trackDeg) };
}
