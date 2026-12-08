/** Largest value of the form {1, 2, 5} × 10^k that is ≤ x. */
export function niceFloor125(x: number): number {
  if (!(x > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / p;
  const f = m >= 5 ? 5 : m >= 2 ? 2 : 1;
  return f * p;
}

/** Next value up in the 1-2-5 sequence. */
export function next125(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x) + 1e-9));
  const m = Math.round(x / p);
  if (m < 2) return 2 * p;
  if (m < 5) return 5 * p;
  return 10 * p;
}

/**
 * Ring spacing (in display units) for a radar range (in display units):
 * a 1-2-5 step giving roughly 4–5 rings.
 */
export function ringStep(range: number): number {
  let step = niceFloor125(range / 4);
  while (range / step > 6) step = next125(step);
  return step;
}

/** Ring radii (display units) up to and including the range. */
export function ringValues(range: number): number[] {
  const step = ringStep(range);
  const out: number[] = [];
  for (let v = step; v <= range * (1 + 1e-9); v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Radar range limits (m), whatever the display unit. */
export const MIN_RANGE_M = 1_000;
export const MAX_RANGE_M = 200_000;

/** Keep a range (m) within the supported limits. */
export function clampRange(m: number): number {
  if (!Number.isFinite(m)) return 20_000;
  return Math.min(MAX_RANGE_M, Math.max(MIN_RANGE_M, m));
}

/** Range presets for the +/- buttons, in display units (all within 1–200 km). */
export const RANGE_STEPS: Record<'km' | 'nm', number[]> = {
  km: [1, 2, 5, 10, 20, 50, 100, 200],
  nm: [1, 2, 5, 10, 20, 50, 100],
};

/** Step the range up (+1) or down (−1) through the presets. */
export function stepRange(currentUnits: number, dir: 1 | -1, unit: 'km' | 'nm'): number {
  const steps = RANGE_STEPS[unit];
  if (dir > 0) {
    for (const s of steps) if (s > currentUnits * 1.0001) return s;
    return steps[steps.length - 1];
  }
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < currentUnits * 0.9999) return steps[i];
  return steps[0];
}

/** Snap a range to the nearest preset (used when the unit changes). */
export function snapRange(currentUnits: number, unit: 'km' | 'nm'): number {
  const steps = RANGE_STEPS[unit];
  let best = steps[0];
  for (const s of steps) {
    if (Math.abs(Math.log(s / currentUnits)) < Math.abs(Math.log(best / currentUnits))) best = s;
  }
  return best;
}

/**
 * Scale bar: the longest 1-2-5 distance (in metres, a round number of the
 * display unit `unitM`) whose bar fits in `maxPx`, and the bar's length.
 */
export function scaleBar(pxPerM: number, unitM: number, maxPx = 84): { px: number; m: number } {
  const maxUnits = maxPx / pxPerM / unitM;
  const pow = 10 ** Math.floor(Math.log10(maxUnits));
  const f = maxUnits / pow;
  const n = f >= 5 ? 5 : f >= 2 ? 2 : 1;
  // Rounded so that 0.1 × 3 style errors do not show up in the label.
  const units = Number((n * pow).toPrecision(6));
  return { px: units * unitM * pxPerM, m: units * unitM };
}
