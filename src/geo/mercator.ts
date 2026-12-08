import { EARTH_R } from './geo';

/** World width in CSS px at zoom 0 (MapLibre uses 512 px tiles). */
const WORLD_PX = 512;

/** Length of the parallel at `latDeg` (m), on the sphere used for haversine distances. */
function parallelLength(latDeg: number): number {
  return 2 * Math.PI * EARTH_R * Math.cos((latDeg * Math.PI) / 180);
}

/**
 * Web Mercator zoom level at which one metre on the ground near `latDeg`
 * spans `pxPerM` CSS pixels, so that map distances agree with the radar's
 * haversine distances at the observer.
 */
export function zoomForScale(pxPerM: number, latDeg: number): number {
  return Math.log2((pxPerM * parallelLength(latDeg)) / WORLD_PX);
}

/** Inverse of {@link zoomForScale}: CSS pixels per metre at `zoom` near `latDeg`. */
export function scaleForZoom(zoom: number, latDeg: number): number {
  return (WORLD_PX * 2 ** zoom) / parallelLength(latDeg);
}
