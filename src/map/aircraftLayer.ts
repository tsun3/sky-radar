import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { isEmergency, shapeKind } from '../data/classify';
import { tagLine1 } from '../data/identity';
import { greatCircle, type FlightRoute } from '../data/routes';
import type { TrackPoint } from '../data/tracks';
import { destination, NM_TO_M } from '../geo/geo';
import { t } from '../i18n';
import { fmtAltTag } from '../i18n/format';
import { categoryScale } from '../radar/symbols';
import type { Aircraft } from '../types';
import { aircraftColor, altColor, GROUND_COLOR, UNKNOWN_ALT_COLOR, type ColorMode } from './colors';
import { addAircraftIcons, iconId } from './icons';

const SRC_AC = 'sr-aircraft';
const SRC_TRAIL = 'sr-trail';
const SRC_LIMIT = 'sr-limit';
const SRC_ROUTE = 'sr-route';
const L_LIMIT = 'sr-limit';
const L_ROUTE_PAST = 'sr-route-past';
const L_ROUTE_NEXT = 'sr-route-next';
const L_ROUTE_END = 'sr-route-end';
const L_TRAIL = 'sr-trail';
const L_EMG = 'sr-emg';
const L_ICON = 'sr-icon';
const L_LABEL = 'sr-label';
const LAYERS = [L_LIMIT, L_ROUTE_PAST, L_ROUTE_NEXT, L_ROUTE_END, L_TRAIL, L_EMG, L_ICON, L_LABEL];
/** The lowest of the aircraft layers: other app layers (airports) go under it. */
export const AIRCRAFT_BOTTOM_LAYER = L_LIMIT;

/** Zoom from which callsigns are shown, and from which the altitude is added. */
export const LABEL_ZOOM = 7;
export const LABEL_ALT_ZOOM = 9;
/** Icon size factor by zoom: smaller when zoomed out, where hundreds may be in view. */
const SIZE_STOPS: ReadonlyArray<readonly [number, number]> = [
  [3, 0.55],
  [7, 0.8],
  [10, 1],
];

export interface AcProps {
  /** ICAO address. */
  h: string;
  /** Icon image. */
  i: string;
  /** Rotation (deg clockwise from north). */
  r: number;
  /** Colour. */
  c: string;
  /** Size factor (category, on the ground). */
  s: number;
  /** Opacity. */
  o: number;
  /** Emergency. */
  e: boolean;
  /** Drawing order: emergencies on top, then higher aircraft over lower ones. */
  k: number;
  /** Label lines: callsign, altitude. */
  l1: string;
  l2: string;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Icon size factor at a zoom level (the layer's interpolation, for the overlay's selected aircraft). */
export function iconSizeAt(zoom: number): number {
  if (zoom <= SIZE_STOPS[0][0]) return SIZE_STOPS[0][1];
  for (let i = 1; i < SIZE_STOPS.length; i++) {
    const [z1, s1] = SIZE_STOPS[i];
    if (zoom <= z1) {
      const [z0, s0] = SIZE_STOPS[i - 1];
      return s0 + ((s1 - s0) * (zoom - z0)) / (z1 - z0);
    }
  }
  return SIZE_STOPS[SIZE_STOPS.length - 1][1];
}

/** Second label line: altitude with a climb / descent arrow. */
export function altLabel(a: Aircraft): string {
  if (a.onGround) return t('tag.ground');
  if (a.altFt === undefined) return '—';
  const vr = a.vRateFpm;
  const arrow = vr === undefined ? '' : vr > 300 ? '▲' : vr < -300 ? '▼' : '';
  return `${fmtAltTag(a.altFt)}${arrow}`;
}

/** First label line: callsign, with the operator's short tag (海保, 空自…). */
export function callsignLabel(a: Aircraft): string {
  return tagLine1(a);
}

/** Size factor of an aircraft's symbol. */
export function symbolScale(a: Aircraft): number {
  return categoryScale(a.category) * (a.onGround ? 0.8 : 1);
}

export function aircraftFeature(a: Aircraft, lat: number, lon: number, mode: ColorMode): Feature<Point, AcProps> {
  const emg = isEmergency(a);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      h: a.hex,
      i: iconId(shapeKind(a)),
      r: a.trackDeg ?? a.trueHeadingDeg ?? 0,
      c: aircraftColor(a, mode),
      s: symbolScale(a),
      o: a.onGround ? 0.7 : 1,
      e: emg,
      k: emg ? 1e6 : a.onGround ? 0 : (a.altFt ?? -1),
      l1: callsignLabel(a),
      l2: altLabel(a),
    },
  };
}

function trailColor(p: TrackPoint): string {
  if (p.altFt === undefined) return UNKNOWN_ALT_COLOR;
  return p.altFt <= 0 ? GROUND_COLOR : altColor(p.altFt);
}

function ring(lat: number, lon: number, radiusM: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 128; i++) {
    const p = destination(lat, lon, (i * 360) / 128, radiusM);
    pts.push([p.lon, p.lat]);
  }
  return pts;
}

/**
 * The map's aircraft: icons (SDF images tinted per aircraft, rotated with the
 * track), callsign / altitude labels that give way when crowded, a blinking
 * ring around emergencies, the selected aircraft's trail and the edge of the
 * area the data sources can deliver.
 */
export class AircraftLayer {
  private visible = false;
  private trailKey = '';
  private limitKey = '';
  private routeKey = '';
  private emgShown = true;
  private hasEmg = false;

  constructor(private readonly map: MapLibreMap) {
    addAircraftIcons(map);
    const geo = (data: FeatureCollection = EMPTY) => ({ type: 'geojson' as const, data, buffer: 16, maxzoom: 12 });
    map.addSource(SRC_LIMIT, geo());
    map.addSource(SRC_ROUTE, geo());
    map.addSource(SRC_TRAIL, geo());
    map.addSource(SRC_AC, geo());
    const none = { visibility: 'none' as const };
    map.addLayer({
      id: L_LIMIT,
      type: 'line',
      source: SRC_LIMIT,
      layout: none,
      paint: { 'line-color': 'rgba(255,204,77,0.7)', 'line-width': 1.5, 'line-dasharray': [4, 3] },
    });
    // Estimated route of the selected aircraft: flown part faint, the rest brighter.
    map.addLayer({
      id: L_ROUTE_PAST,
      type: 'line',
      source: SRC_ROUTE,
      filter: ['==', ['get', 'p'], 'past'],
      layout: { ...none, 'line-cap': 'round' },
      paint: { 'line-color': 'rgba(232,251,255,0.32)', 'line-width': 1.3, 'line-dasharray': [1, 2.6] },
    });
    map.addLayer({
      id: L_ROUTE_NEXT,
      type: 'line',
      source: SRC_ROUTE,
      filter: ['==', ['get', 'p'], 'next'],
      layout: { ...none, 'line-cap': 'round' },
      paint: { 'line-color': 'rgba(232,251,255,0.78)', 'line-width': 1.6, 'line-dasharray': [2, 2.4] },
    });
    map.addLayer({
      id: L_ROUTE_END,
      type: 'circle',
      source: SRC_ROUTE,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: none,
      paint: {
        'circle-radius': 4,
        'circle-color': 'rgba(5,8,11,0.9)',
        'circle-stroke-color': 'rgba(232,251,255,0.85)',
        'circle-stroke-width': 1.6,
      },
    });
    map.addLayer({
      id: L_TRAIL,
      type: 'line',
      source: SRC_TRAIL,
      layout: { ...none, 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'c'], 'line-width': 2.6 },
    });
    map.addLayer({
      id: L_EMG,
      type: 'circle',
      source: SRC_AC,
      filter: ['==', ['get', 'e'], true],
      layout: none,
      paint: {
        'circle-radius': 15,
        'circle-color': 'rgba(255,51,71,0.14)',
        'circle-stroke-color': '#ff3347',
        'circle-stroke-width': 2,
      },
    });
    const size = (f: number) => ['*', f, ['get', 's']];
    map.addLayer({
      id: L_ICON,
      type: 'symbol',
      source: SRC_AC,
      layout: {
        ...none,
        'icon-image': ['get', 'i'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], ...SIZE_STOPS.flatMap(([z, f]) => [z, size(f)])] as never,
        'icon-rotate': ['get', 'r'],
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'k'],
      },
      paint: {
        'icon-color': ['get', 'c'],
        'icon-opacity': ['get', 'o'],
        'icon-halo-color': 'rgba(3,7,10,0.92)',
        'icon-halo-width': 2.4,
        'icon-halo-blur': 0.6,
      },
    });
    map.addLayer({
      id: L_LABEL,
      type: 'symbol',
      source: SRC_AC,
      minzoom: LABEL_ZOOM,
      layout: {
        ...none,
        'text-field': [
          'step',
          ['zoom'],
          ['get', 'l1'],
          LABEL_ALT_ZOOM,
          ['format', ['get', 'l1'], {}, '\n', {}, ['get', 'l2'], { 'font-scale': 0.9 }],
        ],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11,
        'text-line-height': 1.15,
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 1.25,
        'text-justify': 'auto',
        'text-padding': 1,
        'text-optional': true,
        'symbol-sort-key': ['case', ['get', 'e'], 0, 1],
      },
      paint: {
        'text-color': ['case', ['get', 'e'], '#ff9aa5', '#e2f3f9'],
        'text-halo-color': 'rgba(3,7,10,0.92)',
        'text-halo-width': 1.4,
      },
    });
  }

  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    for (const id of LAYERS) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  setAircraft(features: Array<Feature<Point, AcProps>>): void {
    this.hasEmg = features.some((f) => f.properties.e);
    (this.map.getSource(SRC_AC) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  /** Trail of the selected aircraft, one segment per report, coloured by altitude (null: none). */
  setTrail(hex: string | null, points: readonly TrackPoint[]): void {
    const last = points[points.length - 1];
    const key = hex && points.length > 1 ? `${hex}|${points.length}|${points[0].t}|${last.t}` : '';
    if (key === this.trailKey) return;
    this.trailKey = key;
    const features: Array<Feature<LineString, { c: string }>> = [];
    if (key) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] },
          properties: { c: trailColor(b) },
        });
      }
    }
    (this.map.getSource(SRC_TRAIL) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  /**
   * Estimated route of the selected aircraft at (lat, lon): great circles from
   * the departure airport to the aircraft and on to the arrival (null: none).
   */
  setRoute(route: FlightRoute | null, lat: number, lon: number): void {
    const key = route ? `${route.from.code}|${route.to.code}|${lat.toFixed(2)}|${lon.toFixed(2)}` : '';
    if (key === this.routeKey) return;
    this.routeKey = key;
    const features: Feature[] = [];
    if (route) {
      const here = { lat, lon };
      features.push(
        { type: 'Feature', geometry: { type: 'LineString', coordinates: greatCircle(route.from, here) }, properties: { p: 'past' } },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: greatCircle(here, route.to) }, properties: { p: 'next' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [route.from.lon, route.from.lat] }, properties: {} },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [route.to.lon, route.to.lat] }, properties: {} },
      );
    }
    (this.map.getSource(SRC_ROUTE) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  /** Dashed circle around the fetched area (null: hidden). */
  setLimit(area: { lat: number; lon: number; radiusNm: number } | null): void {
    const key = area ? `${area.lat.toFixed(4)}|${area.lon.toFixed(4)}|${area.radiusNm}` : '';
    if (key === this.limitKey) return;
    this.limitKey = key;
    const data: FeatureCollection = area
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: ring(area.lat, area.lon, area.radiusNm * NM_TO_M) },
              properties: {},
            },
          ],
        }
      : EMPTY;
    (this.map.getSource(SRC_LIMIT) as GeoJSONSource | undefined)?.setData(data);
  }

  /** Blink the emergency rings (steady with reduced motion), like the radar. */
  blink(now: number, reduced: boolean): void {
    const on = reduced || !this.hasEmg || now % 1000 < 600;
    if (on === this.emgShown) return;
    this.emgShown = on;
    this.map.setPaintProperty(L_EMG, 'circle-stroke-opacity', on ? 1 : 0.25);
    this.map.setPaintProperty(L_EMG, 'circle-opacity', on ? 1 : 0.3);
  }
}
