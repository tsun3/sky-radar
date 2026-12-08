import * as geomagnetism from 'geomagnetism';

type ModelFn = (
  date?: Date,
  options?: { allowOutOfBoundsModel: boolean },
) => { point(p: number[]): { decl: number } };

let cache: { key: string; decl: number } | null = null;

/**
 * Magnetic declination (degrees, east positive) from the World Magnetic Model.
 * true heading = magnetic heading + declination
 */
export function declinationDeg(lat: number, lon: number, date: Date = new Date()): number {
  const key = `${lat.toFixed(1)},${lon.toFixed(1)},${date.getUTCFullYear()}-${date.getUTCMonth()}`;
  if (cache?.key === key) return cache.decl;
  let decl = 0;
  try {
    const mod = geomagnetism as unknown as { model?: ModelFn; default?: { model?: ModelFn } };
    const fn = mod.model ?? mod.default?.model;
    if (fn) decl = fn(date, { allowOutOfBoundsModel: true }).point([lat, lon]).decl;
  } catch {
    decl = 0;
  }
  if (!Number.isFinite(decl)) decl = 0;
  cache = { key, decl };
  return decl;
}
