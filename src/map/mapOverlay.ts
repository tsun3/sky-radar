import type { Map as MapLibreMap } from 'maplibre-gl';
import { shapeKind } from '../data/classify';
import type { TrackPoint } from '../data/tracks';
import { scaleForZoom } from '../geo/mercator';
import { drawSilhouette } from '../radar/symbols';
import type { Aircraft } from '../types';
import { altColor, GROUND_COLOR, UNKNOWN_ALT_COLOR } from './colors';
import { altLabel, callsignLabel, iconSizeAt, symbolScale } from './aircraftLayer';
import { ICON_SCALE } from './icons';

const FONT = '"Chakra Petch", "Noto Sans JP", system-ui, sans-serif';

export interface OverlaySelected {
  ac: Aircraft;
  /** Display (dead-reckoned) position. */
  lat: number;
  lon: number;
  color: string;
  /** Last reported position: the trail runs from there to the aircraft. */
  last?: TrackPoint;
}

export interface OverlayState {
  observer: { lat: number; lon: number; accuracyM?: number };
  selected: OverlaySelected | null;
  reduced: boolean;
  now: number;
}

/**
 * Canvas above the map for what moves every frame: the selected aircraft
 * (with the radar's corner brackets, ripple and tag), the end of its trail
 * and the observer. Everything is placed with map.project, so it is redrawn
 * whenever the map renders as well as on the app's own frames.
 */
export class MapOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private last: OverlayState | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly map: MapLibreMap,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    host.append(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  private resize(): void {
    const r = this.host.getBoundingClientRect();
    this.w = Math.round(r.width);
    this.h = Math.round(r.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * this.dpr));
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    if (this.last) this.draw(this.last);
  }

  clear(): void {
    this.last = null;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Draw again with the current camera (after the map rendered). */
  redraw(): void {
    if (this.last) this.draw(this.last);
  }

  draw(st: OverlayState): void {
    this.last = st;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this.drawObserver(st);
    if (st.selected) this.drawSelected(st.selected, st);
  }

  private drawObserver(st: OverlayState): void {
    const ctx = this.ctx;
    const o = st.observer;
    const p = this.map.project([o.lon, o.lat]);
    if (p.x < -60 || p.y < -60 || p.x > this.w + 60 || p.y > this.h + 60) return;
    if (o.accuracyM !== undefined) {
      const r = o.accuracyM * scaleForZoom(this.map.getZoom(), o.lat);
      if (r > 8) {
        ctx.fillStyle = 'rgba(54,226,255,0.08)';
        ctx.strokeStyle = 'rgba(54,226,255,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.min(r, 4000), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(216,246,255,0.95)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      ctx.moveTo(p.x + dx * 5, p.y + dy * 5);
      ctx.lineTo(p.x + dx * 10, p.y + dy * 10);
    }
    ctx.stroke();
    ctx.fillStyle = '#36e2ff';
    ctx.strokeStyle = '#05080b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  }

  private drawSelected(sel: OverlaySelected, st: OverlayState): void {
    const ctx = this.ctx;
    const a = sel.ac;
    const p = this.map.project([sel.lon, sel.lat]);

    // Trail from the last report to the dead-reckoned position.
    if (sel.last) {
      const q = this.map.project([sel.last.lon, sel.last.lat]);
      const ft = sel.last.altFt;
      ctx.strokeStyle = ft === undefined ? UNKNOWN_ALT_COLOR : ft <= 0 ? GROUND_COLOR : altColor(ft);
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    if (p.x < -80 || p.y < -80 || p.x > this.w + 80 || p.y > this.h + 80) return;

    // Ripple (a steady ring with reduced motion).
    ctx.strokeStyle = sel.color;
    if (st.reduced) {
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      for (const offset of [0, 0.5]) {
        const phase = (((st.now / 1700 + offset) % 1) + 1) % 1;
        ctx.globalAlpha = 0.7 * (1 - phase);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 11 + phase * 26, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Symbol, as the map's icons draw it, with a dark glow for contrast.
    const zoom = this.map.getZoom();
    const scale = ICON_SCALE * symbolScale(a) * iconSizeAt(zoom);
    const rot = ((a.trackDeg ?? a.trueHeadingDeg ?? 0) - this.map.getBearing()) * (Math.PI / 180);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(0,0,0,0.95)';
    ctx.shadowBlur = 5;
    ctx.fillStyle = sel.color;
    drawSilhouette(ctx, shapeKind(a));
    ctx.restore();

    // Corner brackets.
    const s = 16;
    const l = 6;
    ctx.strokeStyle = '#e8fbff';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const x = p.x + sx * s;
      const y = p.y + sy * s;
      ctx.moveTo(x - sx * l, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y - sy * l);
    }
    ctx.stroke();

    // Tag: callsign and altitude.
    const l1 = callsignLabel(a);
    const l2 = altLabel(a);
    const f1 = `700 12px ${FONT}`;
    const f2 = `500 11px ${FONT}`;
    ctx.font = f1;
    const w1 = ctx.measureText(l1).width;
    ctx.font = f2;
    const w2 = ctx.measureText(l2).width;
    const bw = Math.max(w1, w2) + 10;
    const bh = 32;
    let bx = p.x + 24;
    if (bx + bw > this.w - 4) bx = p.x - 24 - bw;
    const by = Math.max(4, Math.min(this.h - bh - 4, p.y - bh / 2));
    ctx.fillStyle = 'rgba(10,30,38,0.92)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(54,226,255,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = f1;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(l1, bx + 5, by + 10);
    ctx.font = f2;
    ctx.fillStyle = 'rgba(216,246,255,0.8)';
    ctx.fillText(l2, bx + 5, by + 23);
  }
}
