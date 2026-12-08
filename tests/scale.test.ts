import { describe, expect, it } from 'vitest';
import { clampRange, MAX_RANGE_M, MIN_RANGE_M, niceFloor125, next125, RANGE_STEPS, ringStep, ringValues, snapRange, stepRange } from '../src/radar/scale';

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
