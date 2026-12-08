import { describe, expect, it } from 'vitest';
import { aircraftColor, altColor, altGradientCss, GROUND_COLOR, UNKNOWN_ALT_COLOR } from '../src/map/colors';
import { COLORS } from '../src/radar/palette';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return { hex: 'abc123', dbFlags: 0, lat: 35, lon: 139, posTime: 0, seenTime: 0, onGround: false, source: 'adsb', ...p };
}

/** Hue (0–360) of a #rrggbb colour. */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

describe('altitude colours', () => {
  it('run orange → yellow → green → cyan → blue → purple', () => {
    const h = [0, 6_000, 12_000, 20_000, 30_000, 40_000].map((ft) => hue(altColor(ft)));
    expect(h[0]).toBeGreaterThan(10);
    expect(h[0]).toBeLessThan(35); // orange
    expect(h[1]).toBeGreaterThan(40);
    expect(h[1]).toBeLessThan(65); // yellow
    expect(h[2]).toBeGreaterThan(95);
    expect(h[2]).toBeLessThan(135); // green
    expect(h[3]).toBeGreaterThan(170);
    expect(h[3]).toBeLessThan(195); // cyan
    expect(h[4]).toBeGreaterThan(205);
    expect(h[4]).toBeLessThan(235); // blue
    expect(h[5]).toBeGreaterThan(265);
    expect(h[5]).toBeLessThan(300); // purple
  });

  it('change steadily with altitude', () => {
    let last = -1;
    for (let ft = 0; ft <= 40_000; ft += 500) {
      const h = hue(altColor(ft));
      expect(h).toBeGreaterThanOrEqual(last - 0.5);
      last = h;
    }
  });

  it('clamp outside 0–40,000 ft and are valid hex', () => {
    expect(altColor(-500)).toBe(altColor(0));
    expect(altColor(55_000)).toBe(altColor(40_000));
    expect(altColor(12_345)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('grey on the ground, neutral without altitude, the radar colours by type', () => {
    expect(aircraftColor(ac({ onGround: true, altFt: 0 }), 'alt')).toBe(GROUND_COLOR);
    expect(aircraftColor(ac({}), 'alt')).toBe(UNKNOWN_ALT_COLOR);
    expect(aircraftColor(ac({ altFt: 30_000 }), 'alt')).toBe(altColor(30_000));
    expect(aircraftColor(ac({ altFt: 30_000 }), 'type')).toBe(COLORS.normal);
    expect(aircraftColor(ac({ altFt: 3_000, category: 'A7' }), 'type')).toBe(COLORS.heli);
    expect(aircraftColor(ac({ altFt: 3_000, squawk: '7700' }), 'type')).toBe(COLORS.emg);
  });

  it('gradient for the slider has eleven stops from the bottom', () => {
    const css = altGradientCss(40_000);
    expect(css.startsWith('linear-gradient(to top, ')).toBe(true);
    expect(css.match(/#[0-9a-f]{6} \d+%/g)).toHaveLength(11);
  });
});
