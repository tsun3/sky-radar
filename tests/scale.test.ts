import { describe, expect, it } from 'vitest';
import { clampRange, MAX_RANGE_M, MIN_RANGE_M, next125, niceFloor125, RANGE_STEPS, ringStep, ringValues, scaleBar, snapRange, stepRange } from '../src/radar/scale';

describe('1-2-5 scale', () => {
  it('niceFloor125', () => {
    expect(niceFloor125(0.25)).toBeCloseTo(0.2);
    expect(niceFloor125(2.5)).toBe(2);
    expect(niceFloor125(12.5)).toBe(10);
    expect(niceFloor125(50)).toBe(50);
    expect(niceFloor125(7)).toBe(5);
  });

  it('next125', () => {
    expect(next125(1)).toBe(2);
    expect(next125(2)).toBe(5);
    expect(next125(5)).toBe(10);
    expect(next125(0.2)).toBeCloseTo(0.5);
  });

  it('ring values for the preset ranges', () => {
    expect(ringValues(20)).toEqual([5, 10, 15, 20]);
    expect(ringValues(1)).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
    expect(ringValues(200)).toEqual([50, 100, 150, 200]);
    expect(ringValues(50)).toEqual([10, 20, 30, 40, 50]);
    expect(ringValues(0.5)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
  });

  it('never draws too many rings for in-between ranges', () => {
    for (const r of [3, 7, 13, 30, 39, 77, 150]) {
      const n = r / ringStep(r);
      expect(n).toBeGreaterThanOrEqual(1.5);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('range stepping', () => {
    expect(stepRange(20, 1, 'km')).toBe(50);
    expect(stepRange(20, -1, 'km')).toBe(10);
    expect(stepRange(200, 1, 'km')).toBe(200);
    expect(stepRange(1, -1, 'km')).toBe(1);
    expect(stepRange(13, 1, 'km')).toBe(20);
    expect(stepRange(13, -1, 'km')).toBe(10);
    expect(stepRange(10, 1, 'nm')).toBe(20);
  });

  it('snapRange', () => {
    expect(snapRange(10.8, 'nm')).toBe(10);
    expect(snapRange(37, 'km')).toBe(50);
  });

  it('clamps any range to 1–200 km', () => {
    expect(clampRange(500)).toBe(MIN_RANGE_M);
    expect(clampRange(250_000)).toBe(MAX_RANGE_M);
    expect(clampRange(37_000)).toBe(37_000);
    expect(clampRange(Number.NaN)).toBe(20_000);
  });

  it('keeps every preset inside the limits', () => {
    for (const v of RANGE_STEPS.km) expect(clampRange(v * 1000)).toBe(v * 1000);
    for (const v of RANGE_STEPS.nm) expect(clampRange(v * 1852)).toBeCloseTo(v * 1852);
  });

  it('steps from a pinch-zoomed range to the neighbouring presets', () => {
    expect(stepRange(37, 1, 'km')).toBe(50);
    expect(stepRange(37, -1, 'km')).toBe(20);
    expect(stepRange(0.54, 1, 'nm')).toBe(1);
    expect(stepRange(108, -1, 'nm')).toBe(100);
  });

  it('ring values for free ranges stop inside the scope', () => {
    expect(ringValues(37)).toEqual([10, 20, 30]);
    expect(ringValues(4.6)).toEqual([1, 2, 3, 4]);
    expect(ringValues(1.1)).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
  });
});

describe('map scale bar', () => {
  it('shows the longest 1-2-5 distance that fits', () => {
    // 84 px = 13.7 km → 10 km.
    const b = scaleBar(84 / 13_700, 1000);
    expect(b.m).toBe(10_000);
    expect(b.px).toBeCloseTo(61.3, 1);
    // 84 px = 4.6 km → 2 km; 84 px = 600 m → 0.5 km.
    expect(scaleBar(84 / 4_600, 1000).m).toBe(2_000);
    expect(scaleBar(84 / 600, 1000).m).toBe(500);
  });

  it('uses round numbers of the display unit', () => {
    const nm = 1852;
    const b = scaleBar(84 / (60 * nm), nm);
    expect(b.m / nm).toBe(50);
    expect(scaleBar(84 / (0.33 * nm), nm).m / nm).toBeCloseTo(0.2, 10);
  });
});
