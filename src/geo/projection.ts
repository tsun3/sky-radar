import { haversine, initialBearing, toRad } from './geo';

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Maps geographic coordinates to screen pixels for the radar: an
 * observer-centred azimuthal equidistant projection (below), or, while the
 * background map is shown, the map's own map.project (map/BackgroundMap.ts).
 */
export interface Projection {
  /** Incremented whenever the mapping changes (for caches). */
  readonly version: number;
  readonly cx: number;
  readonly cy: number;
  /** Radar radius in CSS px; corresponds to `rangeM`. */
  readonly radiusPx: number;
  readonly rangeM: number;
  readonly pxPerM: number;
  /** Bearing that points to the top of the screen (0 = north up). */
  readonly rotationDeg: number;
  project(lat: number, lon: number): ScreenPoint;
  /** Screen point at `distM` metres on bearing `brgDeg` from the observer. */
  polar(distM: number, brgDeg: number): ScreenPoint;
}

export interface ProjectionParams {
  lat0: number;
  lon0: number;
  cx: number;
  cy: number;
  radiusPx: number;
  rangeM: number;
  rotationDeg: number;
}

export class AzimuthalProjection implements Projection {
  version = 0;
  cx = 0;
  cy = 0;
  radiusPx = 1;
  rangeM = 10_000;
  pxPerM = 1e-4;
  rotationDeg = 0;
  private lat0 = 0;
  private lon0 = 0;

  /** Returns true when anything changed. */
  update(p: ProjectionParams): boolean {
    if (
      p.lat0 === this.lat0 &&
      p.lon0 === this.lon0 &&
      p.cx === this.cx &&
      p.cy === this.cy &&
      p.radiusPx === this.radiusPx &&
      p.rangeM === this.rangeM &&
      p.rotationDeg === this.rotationDeg
    ) {
      return false;
    }
    this.lat0 = p.lat0;
    this.lon0 = p.lon0;
    this.cx = p.cx;
    this.cy = p.cy;
    this.radiusPx = p.radiusPx;
    this.rangeM = p.rangeM;
    this.rotationDeg = p.rotationDeg;
    this.pxPerM = p.radiusPx / p.rangeM;
    this.version++;
    return true;
  }

  project(lat: number, lon: number): ScreenPoint {
    const d = haversine(this.lat0, this.lon0, lat, lon);
    const b = initialBearing(this.lat0, this.lon0, lat, lon);
    return this.polar(d, b);
  }

  polar(distM: number, brgDeg: number): ScreenPoint {
    const a = toRad(brgDeg - this.rotationDeg);
    const r = distM * this.pxPerM;
    return { x: this.cx + r * Math.sin(a), y: this.cy - r * Math.cos(a) };
  }
}
