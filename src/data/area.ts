import { haversine, NM_TO_M } from '../geo/geo';
import { MAX_RADIUS_NM } from './providers';

export interface Area {
  lat: number;
  lon: number;
  radiusNm: number;
}

/**
 * Radius (nm) that covers the whole view: the distance from the centre to the
 * farthest corner, rounded up. `limited` when it is over the 250 nm the APIs allow.
 */
export function viewArea(
  center: { lat: number; lon: number },
  corners: ReadonlyArray<{ lat: number; lon: number }>,
): { area: Area; fullNm: number; limited: boolean } {
  let maxM = 0;
  for (const c of corners) maxM = Math.max(maxM, haversine(center.lat, center.lon, c.lat, c.lon));
  const fullNm = Math.max(1, Math.ceil(maxM / NM_TO_M));
  const radiusNm = Math.min(MAX_RADIUS_NM, fullNm);
  return { area: { lat: center.lat, lon: center.lon, radiusNm }, fullNm, limited: fullNm > MAX_RADIUS_NM };
}

/** True when `next` lies inside the area fetched last (no new request needed yet). */
export function insideArea(prev: Area | null, next: Area): boolean {
  if (!prev) return false;
  const d = haversine(prev.lat, prev.lon, next.lat, next.lon) / NM_TO_M;
  return d + next.radiusNm <= prev.radiusNm + 0.5;
}
