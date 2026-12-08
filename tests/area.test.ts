import { describe, expect, it } from 'vitest';
import { insideArea, viewArea } from '../src/data/area';
import { destination, NM_TO_M } from '../src/geo/geo';

const C = { lat: 35.55, lon: 139.78 };

/** Four corners at `nm` from the centre, on the diagonals. */
function corners(nm: number): Array<{ lat: number; lon: number }> {
  return [45, 135, 225, 315].map((b) => destination(C.lat, C.lon, b, nm * NM_TO_M));
}

describe('fetch area of the map view', () => {
  it('reaches the farthest corner, rounded up', () => {
    const v = viewArea(C, [...corners(10), destination(C.lat, C.lon, 80, 31.2 * NM_TO_M)]);
    expect(v.area).toEqual({ lat: C.lat, lon: C.lon, radiusNm: 32 });
    expect(v.fullNm).toBe(32);
    expect(v.limited).toBe(false);
  });

  it('is capped at 250 nm and says so', () => {
    const v = viewArea(C, corners(599.6));
    expect(v.area.radiusNm).toBe(250);
    expect(v.fullNm).toBe(600);
    expect(v.limited).toBe(true);
  });

  it('asks for at least 1 nm', () => {
    expect(viewArea(C, [C, C]).area.radiusNm).toBe(1);
  });
});

describe('refetch decision', () => {
  const prev = { lat: C.lat, lon: C.lon, radiusNm: 40 };

  it('fetches when nothing was fetched yet', () => {
    expect(insideArea(null, prev)).toBe(false);
  });

  it('does not fetch again for the same or a smaller area inside', () => {
    expect(insideArea(prev, prev)).toBe(true);
    expect(insideArea(prev, { ...prev, radiusNm: 20 })).toBe(true);
    const moved = destination(C.lat, C.lon, 90, 15 * NM_TO_M);
    expect(insideArea(prev, { lat: moved.lat, lon: moved.lon, radiusNm: 20 })).toBe(true);
  });

  it('fetches when the view leaves the fetched area or grows', () => {
    const moved = destination(C.lat, C.lon, 90, 25 * NM_TO_M);
    expect(insideArea(prev, { lat: moved.lat, lon: moved.lon, radiusNm: 20 })).toBe(false);
    expect(insideArea(prev, { ...prev, radiusNm: 41 })).toBe(false);
  });
});
