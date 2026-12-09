import { airportLabelLong, airportLabelShort, type Airport } from '../data/airportsJp';
import { colorRole, shapeKind, type ColorRole, type ShapeKind } from '../data/classify';
import { tagLine1 } from '../data/identity';
import { pointsSince, type Track } from '../data/tracks';
import { destination, FT_TO_M, haversine, initialBearing, KT_TO_MS, toRad } from '../geo/geo';
import { AzimuthalProjection, type Projection } from '../geo/projection';
import { cardinals, t } from '../i18n';
import { distUnitM, fmtAltTag, fmtRange, fmtSpeedTag, units } from '../i18n/format';
import type { Aircraft } from '../types';
import { airportRadius, airportTextColor, drawAirportSymbol } from './airportSymbol';
import { Gestures } from './gestures';
import { maxLabelsForRange, placeLabels, placePointLabels, type LabelRequest, type PointLabelRequest, type Rect } from './labels';
import { ringValues } from './scale';
import { COLORS } from './palette';
import type { SceneItem } from './scene';
import { categoryScale, drawSymbol } from './symbols';

export { COLORS };

const FONT = '"Chakra Petch", "Noto Sans JP", system-ui, sans-serif';
/** Trail length shown on the scope. */
const TRAIL_MS = 90_000;
/** Speed vector: position after this many seconds… */
const VECTOR_S = 30;
/** …capped to this length. */
const VECTOR_MAX_PX = 46;
/** Space kept free beside the scope for the altitude tape and corner instruments. */
const MARGIN_X = 30;
const MARGIN_Y = 50;
/** Largest range (m) at which airports of each rank are drawn, and labelled. */
const APT_SHOW_M: Record<1 | 2 | 3, number> = { 1: Infinity, 2: 150_000, 3: 40_000 };
const APT_LABEL_M: Record<1 | 2 | 3, number> = { 1: Infinity, 2: 80_000, 3: 20_000 };
/** Up to this range airports are labelled with name and code (羽田 HND), beyond it with the code alone. */
const APT_LONG_M = 60_000;
/** Largest distance (px) between a tap and an airport symbol that still picks it. */
const APT_HIT_PX = 18;
/** Aircraft win a tap unless it is this much nearer to an airport. */
const AIRCRAFT_BIAS_PX = 6;
const APT_FONT = `600 9.5px ${FONT}`;

export interface RenderState {
  lat: number;
  lon: number;
  rangeM: number;
  /** Bearing at the top of the screen (heading when the compass is on). */
  rotationDeg: number;
  compassOn: boolean;
  /** Aircraft highlighted (locked or nearest). */
  highlightHex: string | null;
  reducedMotion: boolean;
  /** Airports and bases to draw (null: hidden by the setting). */
  airports: readonly Airport[] | null;
  /** Airport whose details are open (ICAO), ringed. */
  selectedAirport: string | null;
}

export interface Geometry {
  w: number;
  h: number;
  cx: number;
  cy: number;
  r: number;
}

interface Drawn {
  it: SceneItem;
  ac: Aircraft;
  x: number;
  y: number;
  role: ColorRole;
  shape: ShapeKind;
  color: string;
}

interface AirportPos {
  a: Airport;
  distM: number;
  brgDeg: number;
}

interface TrailCache {
  p: Projection;
  v: number;
  n: number;
  t0: number;
  xy: number[];
}

export interface RadarHandlers {
  /** An aircraft was tapped (hex), or empty scope (null). */
  onTap(hex: string | null): void;
  /** An airport symbol was tapped (ICAO code). */
  onAirportTap(icao: string): void;
  /** Pinch / wheel: multiply the range by `factor` (> 1 zooms out). */
  onZoom(factor: number): void;
  onZoomEnd(): void;
}

export class RadarView {
  readonly root: HTMLDivElement;
  readonly overlay: HTMLDivElement;
  /** Holder for the background map, under the canvases and masked to the scope. */
  readonly mapHost: HTMLDivElement;
  /** Observer-centred azimuthal projection, used whenever no map projection is set. */
  readonly proj = new AzimuthalProjection();
  geometry: Geometry = { w: 0, h: 0, cx: 0, cy: 0, r: 1 };
  /** Map-backed projection (map.project) while the background map is shown. */
  private mapProj: Projection | null = null;

  private readonly bg: HTMLCanvasElement;
  private readonly fg: HTMLCanvasElement;
  private readonly bgCtx: CanvasRenderingContext2D;
  private readonly fgCtx: CanvasRenderingContext2D;
  private readonly sweep: HTMLDivElement;
  private dpr = 1;
  private staticKey = '';
  private readonly textWidth = new Map<string, number>();
  private readonly trailCache = new WeakMap<Track, TrailCache>();
  private drawn: Array<{ hex: string; x: number; y: number }> = [];
  /** Airports by distance from the observer (recomputed when the observer moves). */
  private aptKey = '';
  private aptList: AirportPos[] = [];
  private aptDrawn: Array<{ icao: string; x: number; y: number }> = [];
  /** Airport symbols and names on the scope, which data tags avoid when they can. */
  private aptRects: Rect[] = [];
  /** Text on the static layer that data tags should not cover. */
  private staticText: { hard: Rect[]; soft: Rect[] } = { hard: [], soft: [] };

  constructor(
    parent: HTMLElement,
    private readonly h: RadarHandlers,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'stage';
    this.mapHost = document.createElement('div');
    this.mapHost.className = 'bgmap';
    this.mapHost.setAttribute('aria-hidden', 'true');
    this.bg = document.createElement('canvas');
    this.fg = document.createElement('canvas');
    this.sweep = document.createElement('div');
    this.sweep.className = 'sweep';
    const vignette = document.createElement('div');
    vignette.className = 'vignette';
    this.overlay = document.createElement('div');
    this.overlay.className = 'stage-overlay';
    this.root.append(this.mapHost, this.bg, this.sweep, this.fg, vignette, this.overlay);
    parent.append(this.root);
    this.bgCtx = this.bg.getContext('2d')!;
    this.fgCtx = this.fg.getContext('2d')!;

    new ResizeObserver(() => this.resize()).observe(this.root);
    new Gestures(this.fg, {
      onTap: (x, y) => this.tapAt(x, y),
      onZoom: (f) => this.h.onZoom(f),
      onZoomEnd: () => this.h.onZoomEnd(),
    });
    this.resize();
  }

  /** Use the background map's projection (null: back to the built-in one). */
  setProjection(p: Projection | null): void {
    this.mapProj = p;
  }

  /** The projection aircraft are drawn with. */
  get projection(): Projection {
    return this.mapProj ?? this.proj;
  }

  /** Force the static layer (rings, ticks, labels) to be redrawn. */
  invalidate(): void {
    this.staticKey = '';
    this.textWidth.clear();
  }

  private resize(): void {
    const rect = this.root.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of [this.bg, this.fg]) {
      c.width = Math.max(1, Math.round(w * this.dpr));
      c.height = Math.max(1, Math.round(h * this.dpr));
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const r = Math.max(40, Math.floor(Math.min((w - 2 * MARGIN_X) / 2, (h - 2 * MARGIN_Y) / 2)));
    this.geometry = { w, h, cx: w / 2, cy: h / 2, r };
    const s = this.sweep.style;
    s.left = `${w / 2 - r}px`;
    s.top = `${h / 2 - r}px`;
    s.width = `${2 * r}px`;
    s.height = `${2 * r}px`;
    const m = this.mapHost.style;
    m.setProperty('--cx', `${w / 2}px`);
    m.setProperty('--cy', `${h / 2}px`);
    m.setProperty('--r', `${r}px`);
    this.staticKey = '';
  }

  render(scene: readonly SceneItem[], st: RenderState, now: number): void {
    const g = this.geometry;
    if (g.w < 10 || g.h < 10) return;
    this.proj.update({
      lat0: st.lat,
      lon0: st.lon,
      cx: g.cx,
      cy: g.cy,
      radiusPx: g.r,
      rangeM: st.rangeM,
      rotationDeg: st.rotationDeg,
    });
    const key = [g.w, g.h, this.dpr, st.rangeM, st.rotationDeg.toFixed(1), st.compassOn, units().dist, cardinals().join('')].join('|');
    if (key !== this.staticKey) {
      this.drawStatic(st);
      this.staticKey = key;
    }
    this.drawDynamic(scene, st, now);
  }

  // ---------------------------------------------------------------- static

  private drawStatic(st: RenderState): void {
    const ctx = this.bgCtx;
    const { w, h, cx, cy, r } = this.geometry;
    const rot = st.rotationDeg;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Scope disc.
    const disc = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    disc.addColorStop(0, 'rgba(54,226,255,0.075)');
    disc.addColorStop(0.75, 'rgba(54,226,255,0.03)');
    disc.addColorStop(1, 'rgba(54,226,255,0.07)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Heading fan (compass on: the facing direction is always up).
    if (st.compassOn) {
      const spread = toRad(24);
      const fan = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      fan.addColorStop(0, 'rgba(54,226,255,0.32)');
      fan.addColorStop(1, 'rgba(54,226,255,0.02)');
      ctx.fillStyle = fan;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, -Math.PI / 2 - spread, -Math.PI / 2 + spread);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(54,226,255,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Range rings.
    const unitM = distUnitM();
    const pxPerM = r / st.rangeM;
    const rings = ringValues(st.rangeM / unitM);
    ctx.lineWidth = 1;
    // With a free (pinch-zoomed) range the outer circle is usually not a ring:
    // drop a ring that would crowd it, keep one that coincides with it.
    const shown = rings.filter((v) => {
      const rr = v * unitM * pxPerM;
      return rr <= r - 10 || Math.abs(rr - r) < 1;
    });
    for (const v of shown) {
      const rr = v * unitM * pxPerM;
      if (rr > r - 1) continue;
      ctx.strokeStyle = 'rgba(54,226,255,0.2)';
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(54,226,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Cross hairs along N–S and E–W.
    ctx.save();
    ctx.setLineDash([2, 5]);
    ctx.strokeStyle = 'rgba(54,226,255,0.16)';
    ctx.lineWidth = 1;
    for (const d of [0, 90]) {
      const a = toRad(d - rot);
      const dx = Math.sin(a) * r;
      const dy = Math.cos(a) * r;
      ctx.beginPath();
      ctx.moveTo(cx - dx, cy + dy);
      ctx.lineTo(cx + dx, cy - dy);
      ctx.stroke();
    }
    ctx.restore();

    // Ticks every 5°, bold every 30°.
    for (let d = 0; d < 360; d += 5) {
      const a = toRad(d - rot);
      const major = d % 30 === 0;
      const len = d % 90 === 0 ? 12 : major ? 8 : 4;
      const s = Math.sin(a);
      const c = Math.cos(a);
      ctx.strokeStyle = major ? 'rgba(54,226,255,0.9)' : 'rgba(54,226,255,0.42)';
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + s * r, cy - c * r);
      ctx.lineTo(cx + s * (r - len), cy - c * (r - len));
      ctx.stroke();
    }

    // Bearing numbers and cardinal letters.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const card = cardinals();
    const hard: Rect[] = [];
    const soft: Rect[] = [];
    for (let d = 0; d < 360; d += 30) {
      const a = toRad(d - rot);
      const rr = r - 22;
      const x = cx + Math.sin(a) * rr;
      const y = cy - Math.cos(a) * rr;
      if (d % 90 === 0) {
        ctx.font = `700 13px ${FONT}`;
        ctx.fillStyle = d === 0 ? '#36e2ff' : 'rgba(216,246,255,0.85)';
        ctx.fillText(card[d / 90], x, y);
        hard.push({ x: x - 8, y: y - 9, w: 16, h: 18 });
      } else {
        ctx.font = `500 9px ${FONT}`;
        ctx.fillStyle = 'rgba(54,226,255,0.6)';
        const label = String(d).padStart(3, '0');
        ctx.fillText(label, x, y);
        const tw = ctx.measureText(label).width;
        soft.push({ x: x - tw / 2 - 2, y: y - 6, w: tw + 4, h: 12 });
      }
    }

    // Ring labels on the 45° diagonal (upper right of the screen).
    ctx.font = `600 10px ${FONT}`;
    for (const v of shown) {
      const rr = Math.min(v * unitM * pxPerM, r);
      const x = cx + rr * Math.SQRT1_2;
      const y = cy - rr * Math.SQRT1_2;
      const label = fmtRange(v * unitM);
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(6,9,13,0.8)';
      ctx.fillRect(x - tw / 2 - 3, y - 7, tw + 6, 14);
      ctx.fillStyle = 'rgba(54,226,255,0.85)';
      ctx.fillText(label, x, y + 0.5);
      soft.push({ x: x - tw / 2 - 3, y: y - 7, w: tw + 6, h: 14 });
    }
    this.staticText = { hard, soft };

    // Observer.
    ctx.strokeStyle = 'rgba(216,246,255,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy);
    ctx.lineTo(cx - 3, cy);
    ctx.moveTo(cx + 3, cy);
    ctx.lineTo(cx + 7, cy);
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx, cy - 3);
    ctx.moveTo(cx, cy + 3);
    ctx.lineTo(cx, cy + 7);
    ctx.stroke();
    ctx.fillStyle = '#d8f6ff';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // --------------------------------------------------------------- dynamic

  private drawDynamic(scene: readonly SceneItem[], st: RenderState, now: number): void {
    const ctx = this.fgCtx;
    const { w, h, cx, cy, r } = this.geometry;
    const p = this.projection;
    const onMap = p !== this.proj;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const blinkOn = st.reducedMotion || now % 1000 < 600;

    const items: Drawn[] = [];
    for (const it of scene) {
      if (it.distM > st.rangeM * 1.04) continue;
      const s = onMap ? p.project(it.lat, it.lon) : p.polar(it.distM, it.brgDeg);
      const ac = it.tr.ac;
      const role = colorRole(ac);
      items.push({ it, ac, x: s.x, y: s.y, role, shape: shapeKind(ac), color: COLORS[role] });
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 0.5, 0, Math.PI * 2);
    ctx.clip();

    this.drawAirports(ctx, st);
    for (const d of items) this.drawTrail(ctx, d, now);

    // Speed vectors (position in 30 s, capped).
    ctx.lineWidth = 1;
    for (const d of items) {
      const ac = d.ac;
      if (ac.onGround || ac.gsKt === undefined || ac.trackDeg === undefined || ac.gsKt < 1) continue;
      const end = destination(d.it.lat, d.it.lon, ac.trackDeg, ac.gsKt * KT_TO_MS * VECTOR_S);
      const e = p.project(end.lat, end.lon);
      let dx = e.x - d.x;
      let dy = e.y - d.y;
      const len = Math.hypot(dx, dy);
      if (len > VECTOR_MAX_PX) {
        dx *= VECTOR_MAX_PX / len;
        dy *= VECTOR_MAX_PX / len;
      }
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = d.color;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + dx, d.y + dy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const sel = st.highlightHex ? items.find((d) => d.ac.hex === st.highlightHex) : undefined;
    if (sel) {
      // Bearing line from the observer.
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(216,246,255,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sel.x, sel.y);
      ctx.stroke();
      ctx.restore();
    }

    this.drawn = [];
    for (const d of items) {
      const ac = d.ac;
      const heading = ac.trackDeg ?? ac.trueHeadingDeg ?? 0;
      let alpha = ac.onGround ? 0.65 : 1;
      if (d.role === 'emg') {
        if (!blinkOn) alpha = 0.3;
        ctx.strokeStyle = COLORS.emg;
        ctx.globalAlpha = blinkOn ? 0.8 : 0.25;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      drawSymbol(
        ctx,
        d.shape,
        d.x,
        d.y,
        heading - st.rotationDeg,
        { color: d.color, alpha, scale: categoryScale(ac.category) * (ac.onGround ? 0.8 : 1) },
        now,
        !st.reducedMotion,
      );
      this.drawn.push({ hex: ac.hex, x: d.x, y: d.y });
    }

    if (sel) this.drawSelection(ctx, sel, now, st.reducedMotion);
    this.drawLabels(ctx, items, sel, st);
    ctx.restore();

    this.drawAltTape(ctx, items, sel);
  }

  /**
   * Airports, bases and heliports inside the scope, under the aircraft: major
   * ones at every range, smaller ones as the range narrows; names beside them
   * where there is room (name and code when zoomed in, the code alone beyond).
   */
  private drawAirports(ctx: CanvasRenderingContext2D, st: RenderState): void {
    this.aptDrawn = [];
    this.aptRects = [];
    const list = st.airports;
    if (!list) return;
    const key = `${st.lat}|${st.lon}|${list.length}`;
    if (key !== this.aptKey) {
      this.aptKey = key;
      this.aptList = list
        .map((a) => ({ a, distM: haversine(st.lat, st.lon, a.lat, a.lon), brgDeg: initialBearing(st.lat, st.lon, a.lat, a.lon) }))
        .sort((x, y) => x.a.rank - y.a.rank || x.distM - y.distM);
    }
    const p = this.projection;
    const onMap = p !== this.proj;
    const { cx, cy, r } = this.geometry;
    const shown: Array<{ e: AirportPos; x: number; y: number; rad: number }> = [];
    for (const e of this.aptList) {
      if (e.distM > st.rangeM * 1.03) continue;
      if (st.rangeM > APT_SHOW_M[e.a.rank] && e.a.icao !== st.selectedAirport) continue;
      const s = onMap ? p.project(e.a.lat, e.a.lon) : p.polar(e.distM, e.brgDeg);
      if (Math.hypot(s.x - cx, s.y - cy) > r + 4) continue;
      shown.push({ e, x: s.x, y: s.y, rad: airportRadius(e.a.rank) });
    }
    if (shown.length === 0) return;

    for (const d of shown) drawAirportSymbol(ctx, d.x, d.y, d.e.a, d.rad);
    const sel = st.selectedAirport ? shown.find((d) => d.e.a.icao === st.selectedAirport) : undefined;
    if (sel) {
      ctx.strokeStyle = '#e8fbff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, sel.rad + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    const long = st.rangeM <= APT_LONG_M;
    const reqs: Array<PointLabelRequest & { text: string; color: string }> = [];
    for (const d of shown) {
      const a = d.e.a;
      if (st.rangeM > APT_LABEL_M[a.rank] && d !== sel) continue;
      const text = long ? airportLabelLong(a) : airportLabelShort(a);
      reqs.push({ id: a.icao, x: d.x, y: d.y, r: d.rad, w: this.measure(text, APT_FONT) + 2, h: 12, text, color: airportTextColor(a.kind) });
    }
    if (sel) {
      // The ringed airport is labelled first.
      const i = reqs.findIndex((q) => q.id === sel.e.a.icao);
      if (i > 0) reqs.unshift(...reqs.splice(i, 1));
    }
    const texts = new Map(reqs.map((q) => [q.id, q]));
    const placed = placePointLabels(reqs, this.geometry, this.staticText);
    ctx.font = APT_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(4,8,11,0.9)';
    for (const pl of placed) {
      const q = texts.get(pl.id)!;
      ctx.strokeText(q.text, pl.x + 1, pl.y + pl.h / 2);
      ctx.fillStyle = pl.id === st.selectedAirport ? '#ffffff' : q.color;
      ctx.fillText(q.text, pl.x + 1, pl.y + pl.h / 2);
      this.aptRects.push(pl);
    }
    for (const d of shown) {
      this.aptDrawn.push({ icao: d.e.a.icao, x: d.x, y: d.y });
      this.aptRects.push({ x: d.x - d.rad - 2, y: d.y - d.rad - 2, w: 2 * d.rad + 4, h: 2 * d.rad + 4 });
    }
  }

  private drawTrail(ctx: CanvasRenderingContext2D, d: Drawn, now: number): void {
    const tr = d.it.tr;
    const pts = pointsSince(tr, now - TRAIL_MS);
    if (pts.length === 0) return;
    const p = this.projection;
    let cache = this.trailCache.get(tr);
    if (!cache || cache.p !== p || cache.v !== p.version || cache.n !== pts.length || cache.t0 !== pts[0].t) {
      const xy: number[] = [];
      for (const pt of pts) {
        const s = p.project(pt.lat, pt.lon);
        xy.push(s.x, s.y);
      }
      cache = { p, v: p.version, n: pts.length, t0: pts[0].t, xy };
      this.trailCache.set(tr, cache);
    }
    ctx.fillStyle = d.color;
    for (let i = 0; i < pts.length; i++) {
      const age = (now - pts[i].t) / TRAIL_MS;
      const a = 0.7 * (1 - age);
      if (a < 0.04) continue;
      ctx.globalAlpha = a;
      ctx.fillRect(cache.xy[2 * i] - 1.1, cache.xy[2 * i + 1] - 1.1, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
  }

  private drawSelection(ctx: CanvasRenderingContext2D, d: Drawn, now: number, reduced: boolean): void {
    const s = 14;
    const l = 5;
    ctx.strokeStyle = '#e8fbff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const x = d.x + sx * s;
      const y = d.y + sy * s;
      ctx.moveTo(x - sx * l, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y - sy * l);
    }
    ctx.stroke();
    ctx.strokeStyle = d.color;
    if (reduced) {
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 18, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      for (const offset of [0, 0.5]) {
        const phase = ((now / 1700 + offset) % 1 + 1) % 1;
        ctx.globalAlpha = 0.7 * (1 - phase);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 9 + phase * 24, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private measure(text: string, font: string): number {
    const key = `${font}|${text}`;
    let wv = this.textWidth.get(key);
    if (wv === undefined) {
      this.fgCtx.font = font;
      wv = this.fgCtx.measureText(text).width;
      if (this.textWidth.size > 4000) this.textWidth.clear();
      this.textWidth.set(key, wv);
    }
    return wv;
  }

  private drawLabels(ctx: CanvasRenderingContext2D, items: Drawn[], sel: Drawn | undefined, st: RenderState): void {
    const f1 = `600 11px ${FONT}`;
    const f2 = `500 10px ${FONT}`;
    const ordered: Drawn[] = [];
    if (sel) ordered.push(sel);
    for (const d of items) if (d !== sel && d.role === 'emg') ordered.push(d);
    for (const d of items) if (d !== sel && d.role !== 'emg') ordered.push(d);

    const texts = new Map<string, { l1: string; l2: string; d: Drawn }>();
    const reqs: LabelRequest[] = [];
    for (const d of ordered) {
      const l1 = tagLine1(d.ac);
      const l2 = tagLine2(d.ac);
      const w = Math.max(this.measure(l1, f1), this.measure(l2, f2)) + 7;
      texts.set(d.ac.hex, { l1, l2, d });
      reqs.push({ id: d.ac.hex, x: d.x, y: d.y, w, h: 27 });
    }
    const symbols = items.map((d) => ({ id: d.ac.hex, x: d.x, y: d.y, w: 0, h: 0 }));
    const obstacles = this.aptRects.length ? { hard: this.staticText.hard, soft: [...this.staticText.soft, ...this.aptRects] } : this.staticText;
    const placed = placeLabels(reqs, symbols, this.geometry, maxLabelsForRange(st.rangeM / 1000), obstacles, sel !== undefined);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const pl of placed) {
      const tx = texts.get(pl.id);
      if (!tx) continue;
      const d = tx.d;
      const isSel = d === sel;
      // Leader line.
      const ux = pl.ax - d.x;
      const uy = pl.ay - d.y;
      const ul = Math.hypot(ux, uy) || 1;
      ctx.strokeStyle = d.color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(d.x + (ux / ul) * 7, d.y + (uy / ul) * 7);
      ctx.lineTo(pl.ax, pl.ay);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = isSel ? 'rgba(10,30,38,0.92)' : 'rgba(6,9,13,0.8)';
      ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
      if (isSel) {
        ctx.strokeStyle = 'rgba(54,226,255,0.6)';
        ctx.strokeRect(pl.x + 0.5, pl.y + 0.5, pl.w - 1, pl.h - 1);
      }
      ctx.font = f1;
      ctx.fillStyle = isSel ? '#ffffff' : d.role === 'normal' ? '#bff4ff' : d.color;
      ctx.fillText(tx.l1, pl.x + 3.5, pl.y + 8);
      ctx.font = f2;
      ctx.fillStyle = 'rgba(216,246,255,0.72)';
      ctx.fillText(tx.l2, pl.x + 3.5, pl.y + 20);
    }
  }

  /** Vertical altitude tape (0–12,000 m or 0–40,000 ft) left of the scope. */
  private drawAltTape(ctx: CanvasRenderingContext2D, items: Drawn[], sel: Drawn | undefined): void {
    const { cy, r } = this.geometry;
    const top = cy - r + 6;
    const bottom = cy + r - 6;
    const x = 11;
    const metric = units().alt === 'm';
    const maxFt = metric ? 12_000 / FT_TO_M : 40_000;
    const stepFt = metric ? 2000 / FT_TO_M : 10_000;
    const yOf = (ft: number): number => bottom - Math.min(1, Math.max(0, ft / maxFt)) * (bottom - top);

    ctx.strokeStyle = 'rgba(54,226,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.font = `500 8.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const n = Math.round(maxFt / stepFt);
    for (let i = 0; i <= n; i++) {
      const y = yOf(i * stepFt);
      ctx.strokeStyle = 'rgba(54,226,255,0.5)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 4, y);
      ctx.stroke();
      const v = String(metric ? i * 2 : i * 10);
      ctx.fillStyle = 'rgba(127,163,176,0.75)';
      // The top label carries the unit ("12 km" / "40 kft").
      ctx.fillText(i === n ? `${v} ${metric ? 'km' : 'kft'}` : v, x + 6, y);
    }

    for (const d of items) {
      const ac = d.ac;
      if (ac.altFt === undefined && !ac.onGround) continue;
      if (d === sel) continue;
      const y = yOf(ac.onGround ? 0 : (ac.altFt ?? 0));
      ctx.fillStyle = d.color;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 2.5);
      ctx.lineTo(x - 1, y);
      ctx.lineTo(x - 6, y + 2.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (sel && (sel.ac.altFt !== undefined || sel.ac.onGround)) {
      const y = yOf(sel.ac.onGround ? 0 : (sel.ac.altFt ?? 0));
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x - 9, y - 4.5);
      ctx.lineTo(x, y);
      ctx.lineTo(x - 9, y + 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,251,255,0.6)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 14, y);
      ctx.stroke();
    }
  }

  // ----------------------------------------------------------------- input

  private tapAt(x: number, y: number): void {
    let best: string | null = null;
    let bestD = 26;
    for (const d of this.drawn) {
      const dd = Math.hypot(d.x - x, d.y - y);
      if (dd < bestD) {
        bestD = dd;
        best = d.hex;
      }
    }
    let apt: { icao: string; d: number } | null = null;
    for (const d of this.aptDrawn) {
      const dd = Math.hypot(d.x - x, d.y - y);
      if (dd <= APT_HIT_PX && (!apt || dd < apt.d)) apt = { icao: d.icao, d: dd };
    }
    if (apt && (!best || apt.d + AIRCRAFT_BIAS_PX < bestD)) {
      this.h.onAirportTap(apt.icao);
      return;
    }
    const { cx, cy, r } = this.geometry;
    if (best) this.h.onTap(best);
    else if (Math.hypot(x - cx, y - cy) <= r) this.h.onTap(null);
  }
}

/** Second line of a data tag: altitude + climb/descent arrow + ground speed. */
export function tagLine2(ac: Aircraft): string {
  const spd = ac.gsKt !== undefined ? fmtSpeedTag(ac.gsKt) : '';
  if (ac.onGround) return `${t('tag.ground')} ${spd}`.trim();
  const alt = ac.altFt !== undefined ? fmtAltTag(ac.altFt) : '—';
  const vr = ac.vRateFpm;
  const arrow = vr === undefined ? '' : vr > 300 ? '▲' : vr < -300 ? '▼' : '';
  return `${alt}${arrow} ${spd}`.trim();
}
