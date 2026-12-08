import { describe, expect, it } from 'vitest';
import { computeCpa } from '../src/geo/cpa';
import { destination, elevationDeg, haversine, initialBearing, normDeg, signedDelta } from '../src/geo/geo';
import { declinationDeg } from '../src/geo/magnetic';

describe('haversine / bearing', () => {
  it('Tokyo Station → Osaka Station is about 403 km on bearing ~256°', () => {
    const d = haversine(35.6812, 139.7671, 34.7025, 135.4959);
    expect(d / 1000).toBeGreaterThan(401);
    expect(d / 1000).toBeLessThan(405);
    expect(initialBearing(35.6812, 139.7671, 34.7025, 135.4959)).toBeCloseTo(255.8, 0);
  });

  it('cardinal bearings', () => {
    expect(initialBearing(35, 139, 36, 139)).toBeCloseTo(0, 6);
    expect(initialBearing(35, 139, 34, 139)).toBeCloseTo(180, 6);
    expect(initialBearing(0, 0, 0, 1)).toBeCloseTo(90, 6);
    expect(initialBearing(0, 1, 0, 0)).toBeCloseTo(270, 6);
  });

  it('destination is the inverse of distance + bearing', () => {
    const p = destination(35.55, 139.78, 45, 10_000);
    expect(haversine(35.55, 139.78, p.lat, p.lon)).toBeCloseTo(10_000, 3);
    expect(initialBearing(35.55, 139.78, p.lat, p.lon)).toBeCloseTo(45, 6);
  });

  it('destination wraps longitude across the antimeridian', () => {
    const p = destination(0, 179.99, 90, 5_000);
    expect(p.lon).toBeLessThan(-179.9);
  });
});

describe('elevation angle', () => {
  it('45° for equal height and distance (curvature negligible)', () => {
    expect(elevationDeg(1000, 1000, 0)).toBeCloseTo(45, 2);
  });
  it('almost straight up when overhead', () => {
    expect(elevationDeg(1, 1000, 0)).toBeGreaterThan(89.9);
  });
  it('includes the Earth curvature drop d²/2R', () => {
    // 100 km away at 10,000 m: drop ≈ 785 m → atan2(9215, 100000) ≈ 5.27°
    expect(elevationDeg(100_000, 10_000, 0)).toBeCloseTo(5.265, 2);
  });
  it('observer altitude is subtracted', () => {
    expect(elevationDeg(1000, 1500, 500)).toBeCloseTo(45, 2);
  });
});

describe('angles', () => {
  it('normDeg', () => {
    expect(normDeg(-10)).toBe(350);
    expect(normDeg(370)).toBe(10);
  });
  it('signedDelta is positive clockwise', () => {
    expect(signedDelta(350, 10)).toBeCloseTo(20);
    expect(signedDelta(10, 350)).toBeCloseTo(-20);
    expect(signedDelta(90, 45)).toBeCloseTo(-45);
  });
});

describe('CPA', () => {
  it('head-on: passes overhead after r/v seconds', () => {
    // 10 km north, flying south at 360 kt (185.2 m/s)
    const c = computeCpa(10_000, 0, 360, 180)!;
    expect(c.receding).toBe(false);
    expect(c.tSec).toBeCloseTo(10_000 / 185.2, 1);
    expect(c.distM).toBeCloseTo(0, 3);
  });
  it('crossing: closest now when moving perpendicular', () => {
    const c = computeCpa(10_000, 0, 360, 90)!;
    expect(c.tSec).toBeCloseTo(0, 6);
    expect(c.distM).toBeCloseTo(10_000, 3);
  });
  it('offset pass', () => {
    // 10 km north, 3 km east, flying south
    const d = Math.hypot(10_000, 3_000);
    const brg = (Math.atan2(3_000, 10_000) * 180) / Math.PI;
    const c = computeCpa(d, brg, 360, 180)!;
    expect(c.distM).toBeCloseTo(3_000, 0);
    expect(c.tSec).toBeCloseTo(10_000 / 185.2, 1);
  });
  it('receding when t < 0', () => {
    const c = computeCpa(10_000, 0, 300, 0)!;
    expect(c.receding).toBe(true);
    expect(c.tSec).toBeLessThan(0);
  });
  it('no CPA without a usable velocity', () => {
    expect(computeCpa(10_000, 0, undefined, 0)).toBeNull();
    expect(computeCpa(10_000, 0, 0, 0)).toBeNull();
    expect(computeCpa(10_000, 0, 200, undefined)).toBeNull();
  });
});

describe('magnetic declination', () => {
  it('is westerly (about −7° to −9°) around Tokyo', () => {
    const d = declinationDeg(35.68, 139.77, new Date('2026-12-01T00:00:00Z'));
    expect(d).toBeLessThan(-6.5);
    expect(d).toBeGreaterThan(-9.5);
  });
});
