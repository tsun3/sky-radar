import type { Map as MapLibreMap } from 'maplibre-gl';
import { SHAPES, type ShapeKind } from '../data/classify';
import { drawSilhouette } from '../radar/symbols';

/** Texture pixels per CSS pixel of the aircraft icons. */
export const ICON_PIXEL_RATIO = 2;
/** Silhouette scale on the map (the radar draws them at 1, about 16 px across). */
export const ICON_SCALE = 1.3;
/** Icon size in texture pixels: room for the largest silhouette plus the distance field around it. */
const SIZE = 64;
/** Distance field reach (texture px) and the edge position MapLibre expects (192/255). */
const RADIUS = 8;
const CUTOFF = 0.25;
const INF = 1e20;

export function iconId(shape: ShapeKind): string {
  return `ac-${shape}`;
}

/**
 * Squared distance transform along one row or column (Felzenszwalb and
 * Huttenlocher's lower envelope of parabolas), in place.
 */
function edt1d(grid: Float64Array, offset: number, stride: number, n: number, f: Float64Array, v: Int32Array, z: Float64Array): void {
  for (let q = 0; q < n; q++) f[q] = grid[offset + q * stride];
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const d = q - v[k];
    grid[offset + q * stride] = d * d + f[v[k]];
  }
}

/** Squared Euclidean distance transform of a w × h grid, in place. */
function edt(grid: Float64Array, w: number, h: number): void {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) edt1d(grid, x, w, h, f, v, z);
  for (let y = 0; y < h; y++) edt1d(grid, y * w, 1, w, f, v, z);
}

/**
 * Signed distance field of a coverage mask (alpha 0–255, one byte per pixel),
 * encoded as MapLibre's SDF icons expect: the edge at 192, one texture pixel
 * per 32 steps. Partly covered pixels place the edge inside the pixel.
 */
export function sdfFromCoverage(alpha: ArrayLike<number>, w: number, h: number): Uint8ClampedArray {
  const outer = new Float64Array(w * h);
  const inner = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i] / 255;
    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = 0.5 - a;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }
  edt(outer, w, h);
  edt(inner, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const d = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    out[4 * i] = 255;
    out[4 * i + 1] = 255;
    out[4 * i + 2] = 255;
    out[4 * i + 3] = Math.round(255 - 255 * (d / RADIUS + CUTOFF));
  }
  return out;
}

/** One aircraft shape as an SDF image (tinted by icon-color, outlined by icon-halo). */
function renderIcon(shape: ShapeKind): { width: number; height: number; data: Uint8ClampedArray } {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.scale(ICON_SCALE * ICON_PIXEL_RATIO, ICON_SCALE * ICON_PIXEL_RATIO);
  ctx.fillStyle = '#fff';
  drawSilhouette(ctx, shape);
  const rgba = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const alpha = new Uint8ClampedArray(SIZE * SIZE);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4 * i + 3];
  return { width: SIZE, height: SIZE, data: sdfFromCoverage(alpha, SIZE, SIZE) };
}

/** Register the five aircraft shapes with the map (once per style). */
export function addAircraftIcons(map: MapLibreMap): void {
  for (const shape of SHAPES) {
    const id = iconId(shape);
    if (!map.hasImage(id)) map.addImage(id, renderIcon(shape), { sdf: true, pixelRatio: ICON_PIXEL_RATIO });
  }
}
