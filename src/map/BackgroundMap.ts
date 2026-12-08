import type { Map as MapLibreMap } from 'maplibre-gl';
import { destination } from '../geo/geo';
import { zoomForScale } from '../geo/mercator';
import type { Projection, ScreenPoint } from '../geo/projection';
import type { Lang } from '../i18n';
import { loadMapLibre } from './loader';
import { radarStyle } from './style';

/** What the radar shows; the map is kept in step with it every frame. */
export interface MapView {
  /** Observer = map centre. */
  lat: number;
  lon: number;
  /** Distance (m) shown `radiusPx` from the centre. */
  rangeM: number;
  /** Bearing at the top of the screen. */
  rotationDeg: number;
  /** Stage size and scope geometry (CSS px). */
  w: number;
  h: number;
  cx: number;
  cy: number;
  radiusPx: number;
}

export type MapFailure = 'init' | 'data';

export interface BackgroundMapEvents {
  /** First complete rendering: the map is visible and positions come from map.project. */
  onReady(): void;
  /** 'init': MapLibre could not load or start (e.g. no WebGL); 'data': the map data did not load. */
  onError(kind: MapFailure): void;
}

const IDEOGRAPH_FONTS = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';

function zoomOf(v: MapView): number {
  return zoomForScale(v.radiusPx / v.rangeM, v.lat);
}

/** Radar positions taken from the map itself, so aircraft sit exactly on the map. */
class MapProjection implements Projection {
  version = 0;
  cx = 0;
  cy = 0;
  radiusPx = 1;
  rangeM = 10_000;
  pxPerM = 1e-4;
  rotationDeg = 0;
  lat0 = 0;
  lon0 = 0;

  constructor(private readonly map: MapLibreMap) {}

  project(lat: number, lon: number): ScreenPoint {
    const p = this.map.project([lon, lat]);
    return { x: p.x, y: p.y };
  }

  polar(distM: number, brgDeg: number): ScreenPoint {
    const q = destination(this.lat0, this.lon0, brgDeg, distM);
    return this.project(q.lat, q.lon);
  }
}

/**
 * Non-interactive MapLibre map under the radar scope. The radar stays in
 * charge: every frame it hands over its view (observer, range, rotation) and
 * the map follows, rendering synchronously so map and overlay never drift.
 */
export class BackgroundMap {
  private map: MapLibreMap | null = null;
  private proj: MapProjection | null = null;
  private container: HTMLDivElement | null = null;
  private ready = false;
  private destroyed = false;
  private camKey = '';
  private size = '';

  constructor(
    private readonly host: HTMLElement,
    private lang: Lang,
    private view: MapView,
    private readonly ev: BackgroundMapEvents,
  ) {
    void this.init();
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** Projection backed by map.project; null until the map has rendered. */
  get projection(): Projection | null {
    return this.ready ? this.proj : null;
  }

  private async init(): Promise<void> {
    let ml: Awaited<ReturnType<typeof loadMapLibre>>;
    try {
      ml = await loadMapLibre();
    } catch {
      if (!this.destroyed) this.ev.onError('init');
      return;
    }
    if (this.destroyed) return;

    const container = document.createElement('div');
    container.className = 'bgmap-canvas';
    this.host.append(container);
    this.container = container;
    const v = this.view;
    let map: MapLibreMap;
    try {
      map = new ml.Map({
        container,
        style: radarStyle(this.lang),
        center: [v.lon, v.lat],
        zoom: zoomOf(v),
        bearing: v.rotationDeg,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        renderWorldCopies: false,
        maxPitch: 0,
        refreshExpiredTiles: false,
        // A dim background does not need the phone's full 3× resolution.
        pixelRatio: Math.min(2, window.devicePixelRatio || 1),
        // Japanese names are drawn with the system font (no CJK glyph downloads).
        localIdeographFontFamily: IDEOGRAPH_FONTS,
      });
    } catch {
      container.remove();
      this.container = null;
      this.ev.onError('init');
      return;
    }
    this.map = map;
    this.proj = new MapProjection(map);
    this.size = `${v.w}x${v.h}`;
    map.once('load', () => {
      if (this.destroyed) return;
      this.ready = true;
      this.host.classList.add('ready');
      this.sync(this.view, true);
      this.ev.onReady();
    });
    // Before the first rendering an error means the map cannot be shown;
    // later ones (a tile lost on a flaky connection) are left to MapLibre's retries.
    map.on('error', () => {
      if (!this.destroyed && !this.ready) this.ev.onError('data');
    });
  }

  /** Follow the radar: centre, scale and rotation. Call before drawing the overlay. */
  sync(v: MapView, force = false): void {
    this.view = v;
    const map = this.map;
    const proj = this.proj;
    if (!map || !proj) return;

    const size = `${v.w}x${v.h}`;
    if (size !== this.size) {
      this.size = size;
      map.resize();
      force = true;
    }
    proj.cx = v.cx;
    proj.cy = v.cy;
    proj.radiusPx = v.radiusPx;
    proj.rangeM = v.rangeM;
    proj.pxPerM = v.radiusPx / v.rangeM;
    proj.rotationDeg = v.rotationDeg;
    proj.lat0 = v.lat;
    proj.lon0 = v.lon;

    const zoom = zoomOf(v);
    const key = `${v.lat}|${v.lon}|${zoom}|${v.rotationDeg}`;
    if (key === this.camKey && !force) return;
    this.camKey = key;
    map.jumpTo({ center: [v.lon, v.lat], zoom, bearing: v.rotationDeg });
    proj.version++;
    // Render now, in the same frame as the radar overlay (otherwise the map
    // would trail the overlay by a frame while the compass turns it).
    if (this.ready) map.redraw();
  }

  /** Switch map labels between name:ja and name:en. */
  setLang(lang: Lang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    this.map?.setStyle(radarStyle(lang));
  }

  destroy(): void {
    this.destroyed = true;
    this.ready = false;
    this.host.classList.remove('ready');
    try {
      this.map?.remove();
    } catch {
      /* already gone */
    }
    this.container?.remove();
    this.map = null;
    this.proj = null;
    this.container = null;
  }
}
