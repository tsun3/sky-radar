import { describe, expect, it } from 'vitest';
import { destination, haversine } from '../src/geo/geo';
import { scaleForZoom, zoomForScale } from '../src/geo/mercator';

/** Web Mercator pixel position (MapLibre: 512 px world at zoom 0). */
function mercator(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const world = 512 * 2 ** zoom;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * world, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world };
}

describe('map zoom for a radar scale', () => {
  it('zoomForScale and scaleForZoom are inverses', () => {
    for (const lat of [0, 35.55, 60]) {
      for (const z of [5.2, 8.49, 12.8]) expect(zoomForScale(scaleForZoom(z, lat), lat)).toBeCloseTo(z, 9);
    }
  });

  it('one zoom level doubles the scale', () => {
    expect(scaleForZoom(9, 35) / scaleForZoom(8, 35)).toBeCloseTo(2, 12);
  });

  it('map distances near the observer match haversine distances', () => {
    const lat0 = 35.5494;
    const lon0 = 139.7798;
    const rangeM = 20_000;
    const radiusPx = 170;
    const zoom = zoomForScale(radiusPx / rangeM, lat0);
    const c = mercator(lat0, lon0, zoom);
    for (const brg of [0, 90, 180, 270]) {
      const q = destination(lat0, lon0, brg, rangeM);
      const p = mercator(q.lat, q.lon, zoom);
      const px = Math.hypot(p.x - c.x, p.y - c.y);
      expect(haversine(lat0, lon0, q.lat, q.lon)).toBeCloseTo(rangeM, 0);
      // Mercator scale changes slightly with latitude: within 0.5 % at 20 km.
      expect(Math.abs(px - radiusPx) / radiusPx).toBeLessThan(0.005);
    }
  });
});
