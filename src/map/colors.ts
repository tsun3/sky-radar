import { colorRole } from '../data/classify';
import { COLORS } from '../radar/palette';
import type { Aircraft } from '../types';

export type ColorMode = 'alt' | 'type';

/** Altitude colour stops (feet → hue, lightness): orange, yellow, green, cyan, blue, purple. */
const ALT_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 22, 56],
  [2_000, 30, 56],
  [6_000, 52, 54],
  [12_000, 115, 50],
  [20_000, 182, 52],
  [30_000, 220, 62],
  [40_000, 282, 66],
];
const SATURATION = 90;
export const GROUND_COLOR = '#8a9aa3';
export const UNKNOWN_ALT_COLOR = '#b4c2c9';

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number): number => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number): number => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number): string =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

const cache = new Map<number, string>();

/** Colour for an altitude in feet (100 ft steps), like ADS-B Exchange's scale. */
export function altColor(ft: number): string {
  const key = Math.max(0, Math.min(40_000, Math.round(ft / 100) * 100));
  let c = cache.get(key);
  if (c) return c;
  let i = 1;
  while (i < ALT_STOPS.length - 1 && key > ALT_STOPS[i][0]) i++;
  const [f0, h0, l0] = ALT_STOPS[i - 1];
  const [f1, h1, l1] = ALT_STOPS[i];
  const k = Math.max(0, Math.min(1, (key - f0) / (f1 - f0)));
  c = hslToHex(h0 + (h1 - h0) * k, SATURATION, l0 + (l1 - l0) * k);
  cache.set(key, c);
  return c;
}

/** Colour of an aircraft on the map: by altitude (grey on the ground) or by type (the radar's colours). */
export function aircraftColor(a: Aircraft, mode: ColorMode): string {
  if (mode === 'type') return COLORS[colorRole(a)];
  if (a.onGround) return GROUND_COLOR;
  return a.altFt === undefined ? UNKNOWN_ALT_COLOR : altColor(a.altFt);
}

/** CSS gradient of the altitude scale from the bottom (0) to the top (`topFt`). */
export function altGradientCss(topFt: number): string {
  const stops: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const ft = (topFt * i) / 10;
    stops.push(`${altColor(ft)} ${i * 10}%`);
  }
  return `linear-gradient(to top, ${stops.join(', ')})`;
}
