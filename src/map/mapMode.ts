import type { Feature, Point } from 'geojson';
import type { Map as MapLibreMap, MapMouseEvent, MapMovementEvent } from 'maplibre-gl';
import { viewArea, type Area } from '../data/area';
import { isEmergency, isGovMil, isHeli, isLow } from '../data/classify';
import type { FlightRoute } from '../data/routes';
import type { TrackStore } from '../data/tracks';
import type { LatLon } from '../geo/geo';
import { scaleForZoom } from '../geo/mercator';
import type { Aircraft, FilterId, Observer } from '../types';
import { AIRCRAFT_BOTTOM_LAYER, aircraftFeature, AircraftLayer, type AcProps } from './aircraftLayer';
import { AirportLayer } from './airportLayer';
import { aircraftColor, type ColorMode } from './colors';
import { MapOverlay } from './mapOverlay';

/** What the map mode needs from the app. */
export interface MapModeHost {
  readonly tracks: TrackStore;
  /** Passes the category filter (すべて／ヘリ／官・軍／低空／緊急). */
  matchesCategory(a: Aircraft): boolean;
  /** Inside the altitude range of the slider. */
  inAltRange(a: Aircraft): boolean;
  colorMode(): ColorMode;
  reducedMotion(): boolean;
  /** Estimated route of an aircraft at (lat, lon), or null. */
  routeOf(a: Aircraft, lat: number, lon: number): FlightRoute | null;
  observer(): Observer;
  /** Tap on an aircraft (hex) or on empty map (null). */
  onTap(hex: string | null): void;
  /** Tap on an airport symbol (ICAO code). */
  onAirportTap(icao: string): void;
  /** The camera stopped moving (user gesture, animation or follow step). */
  onViewSettled(): void;
  /** Following was switched on or off (off also when the user drags the map). */
  onFollowChange(on: boolean): void;
}

export interface AltTick {
  /** Altitude (ft), 0 on the ground. */
  ft: number;
  color: string;
  selected: boolean;
}

export interface MapStats {
  /** Aircraft shown in view (both filters applied). */
  inView: number;
  /** Aircraft in view inside the altitude range, per category (for the filter bar). */
  counts: Record<FilterId, number>;
  /** Aircraft in view that pass the category filter, for the altitude slider. */
  ticks: AltTick[];
}

/** Largest distance (px) between a tap and an aircraft that still selects it. */
const HIT_PX = 24;
/** Aircraft win a tap unless it is this much nearer to an airport. */
const AIRCRAFT_BIAS_PX = 6;
/** Time over which following eases the camera onto the aircraft. */
const CATCH_UP_MS = 700;

function emptyCounts(): Record<FilterId, number> {
  return { all: 0, heli: 0, mil: 0, low: 0, emg: 0 };
}

/**
 * The free map: aircraft as a symbol layer refreshed a few times a second
 * (dead reckoning in between is left to the next refresh), the selected
 * aircraft drawn every frame on an overlay, taps, following and camera moves.
 */
export class MapMode {
  private active = false;
  private following = false;
  private followSince = 0;
  private sheetPx = 0;
  private lastData = 0;
  private dataMs = 250;
  private dirty = true;
  private selHex: string | null = null;
  private selPos: LatLon | null = null;
  /** Positions sent with the last layer update, for hit testing. */
  private readonly rendered = new Map<string, [number, number]>();
  private readonly layer: AircraftLayer;
  private readonly airports: AirportLayer;
  private airportsOn = true;
  private readonly overlay: MapOverlay;
  stats: MapStats = { inView: 0, counts: emptyCounts(), ticks: [] };

  constructor(
    private readonly map: MapLibreMap,
    overlayHost: HTMLElement,
    private readonly h: MapModeHost,
  ) {
    this.layer = new AircraftLayer(map);
    this.airports = new AirportLayer(map, AIRCRAFT_BOTTOM_LAYER);
    this.overlay = new MapOverlay(overlayHost, map);
    map.on('click', this.onClick);
    map.on('moveend', this.onMoveEnd);
    map.on('dragstart', this.onDragStart);
    map.on('render', this.onRender);
  }

  get isActive(): boolean {
    return this.active;
  }

  get isFollowing(): boolean {
    return this.following;
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    if (!on) this.setFollow(false);
    this.active = on;
    this.layer.setVisible(on);
    this.airports.setVisible(on && this.airportsOn);
    this.dirty = true;
    if (!on) {
      this.overlay.clear();
      this.rendered.clear();
      this.layer.setAircraft([]);
      this.layer.setTrail(null, []);
      this.layer.setRoute(null, 0, 0);
      this.layer.setLimit(null);
      this.stats = { inView: 0, counts: emptyCounts(), ticks: [] };
    }
  }

  /** Refresh the aircraft layer at the next frame (filters or colours changed). */
  invalidate(): void {
    this.dirty = true;
  }

  /** Airports and bases on the map (setting). */
  setAirports(on: boolean): void {
    this.airportsOn = on;
    this.airports.setVisible(this.active && on);
  }

  /** Ring around the airport whose details are open (null: none). */
  setSelectedAirport(icao: string | null): void {
    this.airports.setSelected(icao);
  }

  frame(now: number, selectedHex: string | null): void {
    if (!this.active) return;
    if (selectedHex !== this.selHex) {
      this.selHex = selectedHex;
      this.dirty = true;
      if (!selectedHex) this.setFollow(false);
    }
    if (this.dirty || now - this.lastData >= this.dataMs) this.updateData(now);

    const tr = selectedHex ? this.h.tracks.get(selectedHex) : undefined;
    this.selPos = tr?.active ? this.h.tracks.positionAt(tr, now) : null;
    if (this.following && this.selPos) this.keepCentred(this.selPos, now);
    this.layer.blink(now, this.h.reducedMotion());

    const o = this.h.observer();
    this.overlay.draw({
      observer: { lat: o.lat, lon: o.lon, accuracyM: o.accuracyM },
      selected:
        tr && this.selPos
          ? {
              ac: tr.ac,
              lat: this.selPos.lat,
              lon: this.selPos.lon,
              color: aircraftColor(tr.ac, this.h.colorMode()),
              last: tr.points[tr.points.length - 1],
            }
          : null,
      reduced: this.h.reducedMotion(),
      now,
    });
  }

  /** Rebuild the aircraft layer from the tracks (dead-reckoned to `now`) and count what is in view. */
  private updateData(now: number): void {
    this.dirty = false;
    this.lastData = now;
    this.airports.syncLang();
    const map = this.map;
    const canvas = map.getCanvas();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const bounds = map.getBounds();
    const mode = this.h.colorMode();
    const features: Array<Feature<Point, AcProps>> = [];
    const counts = emptyCounts();
    const ticks: AltTick[] = [];
    let inView = 0;
    this.rendered.clear();
    for (const tr of this.h.tracks.active()) {
      const a = tr.ac;
      const p = this.h.tracks.positionAt(tr, now);
      const cat = this.h.matchesCategory(a);
      const alt = this.h.inAltRange(a);
      const isSel = a.hex === this.selHex;
      let vis = false;
      if (bounds.contains([p.lon, p.lat])) {
        const s = map.project([p.lon, p.lat]);
        vis = s.x >= 0 && s.y >= 0 && s.x <= w && s.y <= h;
      }
      if (vis) {
        if (alt) {
          counts.all++;
          if (isHeli(a)) counts.heli++;
          if (isGovMil(a)) counts.mil++;
          if (isLow(a)) counts.low++;
          if (isEmergency(a)) counts.emg++;
        }
        if (cat && (a.onGround || a.altFt !== undefined)) {
          ticks.push({ ft: a.onGround ? 0 : (a.altFt ?? 0), color: aircraftColor(a, mode), selected: isSel });
        }
        if (cat && alt) inView++;
      }
      if (!cat || !alt || isSel) continue;
      features.push(aircraftFeature(a, p.lat, p.lon, mode));
      this.rendered.set(a.hex, [p.lon, p.lat]);
    }
    this.layer.setAircraft(features);
    const sel = this.selHex ? this.h.tracks.get(this.selHex) : undefined;
    this.layer.setTrail(sel?.active ? sel.hex : null, sel?.active ? sel.points : []);
    if (sel?.active) {
      const p = this.h.tracks.positionAt(sel, now);
      this.layer.setRoute(this.h.routeOf(sel.ac, p.lat, p.lon), p.lat, p.lon);
    } else this.layer.setRoute(null, 0, 0);
    this.stats = { inView, counts, ticks };
    // Fewer refreshes when many aircraft are loaded (each one re-lays out the layer).
    const n = features.length;
    this.dataMs = n > 800 ? 1000 : n > 300 ? 500 : 250;
  }

  /** Keep the followed aircraft in the middle of the area above the sheet, easing onto it at first. */
  private keepCentred(p: LatLon, now: number): void {
    const map = this.map;
    const canvas = map.getCanvas();
    const tx = canvas.clientWidth / 2;
    const ty = (canvas.clientHeight - this.sheetPx) / 2;
    const s = map.project([p.lon, p.lat]);
    if (Math.abs(s.x - tx) < 0.3 && Math.abs(s.y - ty) < 0.3) return;
    const k = this.h.reducedMotion() ? 1 : Math.min(1, 0.18 + (now - this.followSince) / CATCH_UP_MS);
    if (k >= 1) {
      map.jumpTo({ center: [p.lon, p.lat] });
      return;
    }
    const c = map.getCenter();
    map.jumpTo({ center: [c.lng + (p.lon - c.lng) * k, c.lat + (p.lat - c.lat) * k] });
  }

  setFollow(on: boolean): void {
    if (on === this.following) return;
    if (on && !this.active) return;
    const map = this.map;
    this.following = on;
    this.followSince = Date.now();
    if (this.active) {
      // Zoom around the aircraft while following, around the fingers otherwise.
      const opts = on ? { around: 'center' as const } : undefined;
      map.touchZoomRotate.enable(opts);
      map.scrollZoom.disable();
      map.scrollZoom.enable(opts);
    }
    if (on) map.setPadding({ top: 0, right: 0, left: 0, bottom: this.sheetPx });
    else this.clearPadding();
    this.h.onFollowChange(on);
  }

  /** Height of the detail sheet over the bottom of the map (0 = closed). */
  setSheetHeight(px: number): void {
    if (px === this.sheetPx) return;
    this.sheetPx = px;
    if (this.following) this.map.setPadding({ top: 0, right: 0, left: 0, bottom: px });
  }

  /** Remove the padding used while following, keeping what is in the middle of the screen. */
  private clearPadding(): void {
    const map = this.map;
    const p = map.getPadding();
    if (!p.top && !p.bottom && !p.left && !p.right) return;
    const canvas = map.getCanvas();
    const center = map.unproject([canvas.clientWidth / 2, canvas.clientHeight / 2]);
    map.jumpTo({ center, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
  }

  private ms(normal: number): number {
    return this.h.reducedMotion() ? 0 : normal;
  }

  /** Where map mode starts: the radar's view. */
  startView(v: { lat: number; lon: number; zoom: number; bearing: number }): void {
    this.map.jumpTo({ center: [v.lon, v.lat], zoom: v.zoom, bearing: v.bearing, pitch: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    this.dirty = true;
  }

  zoomBy(delta: number): void {
    this.map.easeTo({ zoom: this.map.getZoom() + delta, duration: this.ms(250) });
  }

  resetNorth(): void {
    this.map.easeTo({ bearing: 0, duration: this.ms(300) });
  }

  /** Move to a place (centred above the sheet), zooming in to at least `minZoom`. */
  flyTo(lat: number, lon: number, minZoom: number): void {
    this.setFollow(false);
    const zoom = Math.max(this.map.getZoom(), minZoom);
    const offset: [number, number] = [0, -this.sheetPx / 2];
    if (this.h.reducedMotion()) this.map.easeTo({ center: [lon, lat], zoom, offset, duration: 0 });
    else this.map.flyTo({ center: [lon, lat], zoom, offset, maxDuration: 2500 });
  }

  /** Centre a place in the area above the sheet, keeping the zoom. */
  centerOn(lat: number, lon: number): void {
    this.setFollow(false);
    this.map.easeTo({ center: [lon, lat], offset: [0, -this.sheetPx / 2], duration: this.ms(450) });
  }

  /** Bring a place into view if it is off screen or under the sheet. */
  reveal(lat: number, lon: number): void {
    const canvas = this.map.getCanvas();
    const s = this.map.project([lon, lat]);
    const inside = s.x > 30 && s.x < canvas.clientWidth - 30 && s.y > 60 && s.y < canvas.clientHeight - this.sheetPx - 30;
    if (!inside) this.centerOn(lat, lon);
  }

  /** Area covering the whole view, capped at 250 nm. */
  viewArea(): { area: Area; fullNm: number; limited: boolean } {
    const map = this.map;
    const canvas = map.getCanvas();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const c = map.unproject([w / 2, h / 2]);
    const corners = ([[0, 0], [w, 0], [0, h], [w, h]] as const).map(([x, y]) => {
      const ll = map.unproject([x, y]);
      return { lat: ll.lat, lon: ll.lng };
    });
    return viewArea({ lat: c.lat, lon: c.lng }, corners);
  }

  /** CSS pixels per metre in the middle of the view. */
  pxPerM(): number {
    return scaleForZoom(this.map.getZoom(), this.map.getCenter().lat);
  }

  bearing(): number {
    return this.map.getBearing();
  }

  setLimit(area: Area | null): void {
    this.layer.setLimit(area);
  }

  private onClick = (e: MapMouseEvent): void => {
    if (!this.active) return;
    const pt = e.point;
    let best: string | null = null;
    let bestD = HIT_PX;
    const test = (hex: string, lon: number, lat: number): void => {
      const s = this.map.project([lon, lat]);
      const d = Math.hypot(s.x - pt.x, s.y - pt.y);
      if (d < bestD) {
        bestD = d;
        best = hex;
      }
    };
    for (const [hex, [lon, lat]] of this.rendered) test(hex, lon, lat);
    if (this.selHex && this.selPos) test(this.selHex, this.selPos.lon, this.selPos.lat);
    const apt = this.airports.hitTest(pt.x, pt.y);
    if (apt && (!best || apt.d + AIRCRAFT_BIAS_PX < bestD)) {
      this.h.onAirportTap(apt.icao);
      return;
    }
    this.h.onTap(best);
  };

  private onMoveEnd = (): void => {
    if (this.active) this.h.onViewSettled();
  };

  /** A one-finger (or mouse) drag ends following; pinching and rotating keep it. */
  private onDragStart = (e: MapMovementEvent): void => {
    if (!this.active || !this.following) return;
    const oe = e.originalEvent;
    const touches = oe && 'touches' in oe ? oe.touches.length : 1;
    if (touches <= 1) this.setFollow(false);
  };

  private onRender = (): void => {
    if (this.active) this.overlay.redraw();
  };
}
