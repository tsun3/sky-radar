import { describe, expect, it } from 'vitest';
import { pinchFactor, wheelFactor } from '../src/radar/gestures';

describe('pinch and wheel zoom factors', () => {
  it('spreading the fingers zooms in, pinching them together zooms out', () => {
    expect(pinchFactor(100, 200)).toBeCloseTo(0.5);
    expect(pinchFactor(200, 100)).toBeCloseTo(2);
    expect(pinchFactor(150, 150)).toBe(1);
  });

  it('a whole pinch multiplies the range by the distance ratio', () => {
    let f = 1;
    let prev = 80;
    for (let d = 90; d <= 160; d += 10) {
      f *= pinchFactor(prev, d);
      prev = d;
    }
    expect(f).toBeCloseTo(0.5, 10);
  });

  it('ignores impossible distances and limits a single step', () => {
    expect(pinchFactor(0, 100)).toBe(1);
    expect(pinchFactor(100, 0)).toBe(1);
    expect(pinchFactor(Number.NaN, 100)).toBe(1);
    expect(pinchFactor(10, 1000)).toBe(0.5);
    expect(pinchFactor(1000, 10)).toBe(2);
  });

  it('wheel down / trackpad pinch-in zooms out', () => {
    expect(wheelFactor(100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(-100, 0, false)).toBeLessThan(1);
    expect(wheelFactor(0, 0, false)).toBe(1);
    // Trackpad pinches (ctrl+wheel) send small deltas, so they are more sensitive.
    expect(wheelFactor(10, 0, true)).toBeGreaterThan(wheelFactor(10, 0, false));
    // Line-mode deltas are converted to pixels.
    expect(wheelFactor(3, 1, false)).toBeCloseTo(wheelFactor(48, 0, false));
    expect(wheelFactor(10_000, 0, false)).toBe(2);
    expect(wheelFactor(-10_000, 0, false)).toBe(0.5);
  });
});
