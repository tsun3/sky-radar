import type { Feature, FeatureCollection, Point } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { AIRPORTS, airportLabelLong, airportLabelShort, type Airport } from '../data/airportsJp';
import { getLang, type Lang } from '../i18n';
import { airportRadius, airportTextColor, drawAirportSymbol } from '../radar/airportSymbol';

const SRC = 'sr-airports';
const L_SEL = 'sr-apt-sel';
type Rank = 1 | 2 | 3;
/** Bottom to top: major airports are placed first and drawn over smaller ones. */
const RANKS: readonly Rank[] = [3, 2, 1];
const layerId = (rank: Rank): string => `sr-apt-${rank}`;

/** Zoom from which each rank is shown: major airports across Japan, small airfields and heliports close in. */
export const RANK_MINZOOM: Readonly<Record<Rank, number>> = { 1: 3.5, 2: 6.5, 3: 9 };
/** Zoom from which the name is shown with the code (羽田 HND) instead of the code alone (HND). */
export const LONG_LABEL_ZOOM = 8;
/** Largest distance (px) between a tap and an airport symbol that still picks it. */
export const AIRPORT_HIT_PX = 16;
const PIXEL_RATIO = 2;

interface AptProps {
  /** ICAO code. */
  i: string;
  /** Rank (1–3). */
  r: Rank;
  /** Icon image. */
  img: string;
  /** Short and long labels in the UI language. */
  s: string;
  l: string;
  /** Label colour. */
  c: string;
}

function imageId(a: Airport): string {
  return `apt-${a.kind}${a.heliport ? '-h' : ''}-${a.rank}`;
}

/** An airport symbol as an image (same drawing as the radar's). */
function renderImage(a: Airport): ImageData {
  const r = airportRadius(a.rank);
  const css = Math.ceil(2 * (r + 2.5));
  const size = css * PIXEL_RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(PIXEL_RATIO, PIXEL_RATIO);
  drawAirportSymbol(ctx, css / 2, css / 2, a, r);
  return ctx.getImageData(0, 0, size, size);
}

export function airportFeature(a: Airport): Feature<Point, AptProps> {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [a.lon, a.lat] },
    properties: {
      i: a.icao,
      r: a.rank,
      img: imageId(a),
      s: airportLabelShort(a),
      l: airportLabelLong(a),
      c: airportTextColor(a.kind),
    },
  };
}

/**
 * Japanese airports, military airfields and major heliports on the map:
 * symbols by kind, names that give way to aircraft labels, smaller fields
 * only when zoomed in, and a ring around the one whose details are open.
 */
export class AirportLayer {
  private visible = false;
  private lang: Lang | null = null;
  private selected: string | null = null;

  constructor(
    private readonly map: MapLibreMap,
    beforeId?: string,
  ) {
    for (const a of AIRPORTS) {
      const id = imageId(a);
      if (!map.hasImage(id)) map.addImage(id, renderImage(a), { pixelRatio: PIXEL_RATIO });
    }
    map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, buffer: 32, maxzoom: 12 });
    const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
    for (const rank of RANKS) {
      map.addLayer(
        {
          id: layerId(rank),
          type: 'symbol',
          source: SRC,
          minzoom: RANK_MINZOOM[rank],
          filter: ['==', ['get', 'r'], rank],
          layout: {
            visibility: 'none',
            'icon-image': ['get', 'img'],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'text-field': ['step', ['zoom'], ['get', 's'], LONG_LABEL_ZOOM, ['get', 'l']],
            'text-font': ['Noto Sans Bold'],
            'text-size': rank === 1 ? 12 : 11,
            'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
            'text-radial-offset': 0.95,
            'text-justify': 'auto',
            'text-max-width': 9,
            'text-padding': 2,
            'text-optional': true,
          },
          paint: {
            'text-color': ['get', 'c'],
            'text-halo-color': 'rgba(3,7,10,0.92)',
            'text-halo-width': 1.3,
          },
        },
        before,
      );
    }
    map.addLayer(
      {
        id: L_SEL,
        type: 'circle',
        source: SRC,
        filter: ['==', ['get', 'i'], ''],
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': 11,
          'circle-color': 'rgba(232,251,255,0.08)',
          'circle-stroke-color': '#e8fbff',
          'circle-stroke-width': 1.6,
        },
      },
      before,
    );
    this.syncLang();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    for (const rank of RANKS) this.map.setLayoutProperty(layerId(rank), 'visibility', on ? 'visible' : 'none');
    this.map.setLayoutProperty(L_SEL, 'visibility', on && this.selected ? 'visible' : 'none');
  }

  /** Rebuild the labels when the UI language changed. */
  syncLang(): void {
    const lang = getLang();
    if (lang === this.lang) return;
    this.lang = lang;
    const data: FeatureCollection<Point, AptProps> = { type: 'FeatureCollection', features: AIRPORTS.map(airportFeature) };
    (this.map.getSource(SRC) as GeoJSONSource | undefined)?.setData(data);
  }

  /** Ring around the airport whose details are shown (null: none). */
  setSelected(icao: string | null): void {
    if (icao === this.selected) return;
    this.selected = icao;
    this.map.setFilter(L_SEL, ['==', ['get', 'i'], icao ?? '']);
    this.map.setLayoutProperty(L_SEL, 'visibility', this.visible && icao ? 'visible' : 'none');
  }

  /** The shown airport nearest to a point on the map (CSS px), within AIRPORT_HIT_PX. */
  hitTest(x: number, y: number): { icao: string; d: number } | null {
    if (!this.visible) return null;
    const zoom = this.map.getZoom();
    let best: { icao: string; d: number } | null = null;
    for (const a of AIRPORTS) {
      if (zoom < RANK_MINZOOM[a.rank]) continue;
      const s = this.map.project([a.lon, a.lat]);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= AIRPORT_HIT_PX && (!best || d < best.d)) best = { icao: a.icao, d };
    }
    return best;
  }
}
