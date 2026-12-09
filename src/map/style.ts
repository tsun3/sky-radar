import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { AIRPORT_IATAS, AIRPORT_ICAOS } from '../data/airportsJp';
import type { Lang } from '../i18n';

/** OpenFreeMap public instance (OpenMapTiles schema, no key, no request limits). */
export const OFM_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const OFM_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Required credits, with links (shown in the footer while the map is on). */
export const MAP_CREDITS: ReadonlyArray<{ label: string; href: string }> = [
  { label: 'OpenFreeMap', href: 'https://openfreemap.org' },
  { label: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
  { label: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
];

const SRC = 'omt';

const C = {
  land: '#0b1318',
  water: '#03090e',
  coast: 'rgba(54,226,255,0.34)',
  lake: 'rgba(54,226,255,0.2)',
  river: 'rgba(54,226,255,0.17)',
  urban: '#0f1a20',
  border: 'rgba(200,230,240,0.3)',
  pref: 'rgba(200,230,240,0.17)',
  motorway: 'rgba(143,233,255,0.22)',
  major: 'rgba(143,233,255,0.13)',
  minor: 'rgba(143,233,255,0.08)',
  street: 'rgba(143,233,255,0.06)',
  rail: 'rgba(255,236,214,0.17)',
  apron: 'rgba(143,233,255,0.07)',
  runway: 'rgba(143,233,255,0.4)',
  taxiway: 'rgba(143,233,255,0.22)',
  city: 'rgba(214,236,244,0.5)',
  town: 'rgba(214,236,244,0.4)',
  village: 'rgba(214,236,244,0.32)',
  waterLabel: 'rgba(54,226,255,0.36)',
  airport: 'rgba(143,233,255,0.62)',
  halo: 'rgba(5,8,11,0.9)',
} as const;

const REGULAR = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const ITALIC = ['Noto Sans Italic'];

/** Feature name in the UI language: name:ja in Japanese, a Latin name in English. */
export function nameExpr(lang: Lang): ExpressionSpecification {
  return lang === 'ja'
    ? ['coalesce', ['get', 'name:ja'], ['get', 'name']]
    : ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];
}

/** Airport label: IATA (or ICAO) code, with the name underneath when zoomed in. */
export function airportExpr(lang: Lang): ExpressionSpecification {
  const code: ExpressionSpecification = ['coalesce', ['get', 'iata'], ['get', 'icao'], ''];
  return ['step', ['zoom'], code, 11, ['case', ['!=', code, ''], ['concat', code, '\n', nameExpr(lang)], nameExpr(lang)]];
}

/**
 * Airports the tiles label themselves: those with a code, except the ones the
 * app draws with its own symbols (Japanese airports and bases, see airportsJp).
 */
export const TILE_AIRPORT_FILTER: FilterSpecification = [
  'all',
  ['any', ['has', 'iata'], ['has', 'icao']],
  ['match', ['coalesce', ['get', 'icao'], ''], [...AIRPORT_ICAOS], false, true],
  ['match', ['coalesce', ['get', 'iata'], ''], [...AIRPORT_IATAS], false, true],
];

/** A value that grows linearly with zoom (stops: zoom, value, zoom, value…). */
function ramp(...stops: number[]): ExpressionSpecification {
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

const isLine: ExpressionSpecification = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const isPolygon: ExpressionSpecification = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const isPoint: ExpressionSpecification = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
const notTunnel: ExpressionSpecification = ['!=', ['get', 'brunnel'], 'tunnel'];

function roads(): LayerSpecification[] {
  const road = (
    id: string,
    classes: string[],
    minzoom: number,
    color: string,
    w: ExpressionSpecification,
  ): LayerSpecification => ({
    id,
    type: 'line',
    source: SRC,
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', isLine, notTunnel, ['match', ['get', 'class'], classes, true, false]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': w },
  });
  return [
    road('road-street', ['minor', 'service'], 13, C.street, ramp(13, 0.4, 14, 0.9)),
    road('road-minor', ['secondary', 'tertiary'], 10, C.minor, ramp(10, 0.4, 14, 1.3)),
    road('road-major', ['trunk', 'primary'], 7, C.major, ramp(7, 0.3, 10, 0.8, 14, 1.8)),
    road('road-motorway', ['motorway'], 5, C.motorway, ramp(5, 0.4, 10, 1, 14, 2.4)),
    {
      id: 'rail',
      type: 'line',
      source: SRC,
      'source-layer': 'transportation',
      minzoom: 9,
      filter: ['all', isLine, notTunnel, ['==', ['get', 'class'], 'rail']],
      paint: { 'line-color': C.rail, 'line-width': ramp(9, 0.4, 14, 1.1) },
    },
  ];
}

function labels(lang: Lang): LayerSpecification[] {
  const name = nameExpr(lang);
  const halo = { 'text-halo-color': C.halo, 'text-halo-width': 1.2, 'text-halo-blur': 0.4 };
  const place = (
    id: string,
    classes: string[],
    minzoom: number,
    font: string[],
    size: ExpressionSpecification,
    color: string,
  ): LayerSpecification => ({
    id,
    type: 'symbol',
    source: SRC,
    'source-layer': 'place',
    minzoom,
    filter: ['match', ['get', 'class'], classes, true, false],
    layout: {
      'text-field': name,
      'text-font': font,
      'text-size': size,
      'text-max-width': 7,
      'text-padding': 6,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
    },
    paint: { 'text-color': color, ...halo },
  });
  return [
    {
      id: 'water-name',
      type: 'symbol',
      source: SRC,
      'source-layer': 'water_name',
      minzoom: 5,
      filter: ['all', isPoint, ['match', ['get', 'class'], ['ocean', 'sea', 'bay', 'strait', 'lake'], true, false]],
      layout: { 'text-field': name, 'text-font': ITALIC, 'text-size': 10, 'text-max-width': 6, 'text-padding': 8 },
      paint: { 'text-color': C.waterLabel, ...halo },
    },
    place('place-village', ['village', 'suburb'], 11, REGULAR, ramp(11, 9.5, 14, 11), C.village),
    place('place-town', ['town'], 8, REGULAR, ramp(8, 9.5, 12, 12), C.town),
    place('place-city', ['city'], 4, BOLD, ramp(4, 10, 10, 13), C.city),
    {
      id: 'airport',
      type: 'symbol',
      source: SRC,
      'source-layer': 'aerodrome_label',
      minzoom: 8,
      filter: TILE_AIRPORT_FILTER,
      layout: {
        'text-field': airportExpr(lang),
        'text-font': BOLD,
        'text-size': 10.5,
        'text-max-width': 8,
        'text-padding': 4,
        'symbol-sort-key': ['case', ['has', 'iata'], 0, 1],
      },
      paint: { 'text-color': C.airport, ...halo },
    },
  ];
}

/**
 * Dark, low-contrast map for the radar background, drawn from OpenFreeMap's
 * OpenMapTiles vector tiles: coastlines, roads, railways, borders, runways
 * and place / airport names. No buildings, POIs or icons.
 */
export function radarStyle(lang: Lang): StyleSpecification {
  return {
    version: 8,
    name: 'sky-radar',
    sources: { [SRC]: { type: 'vector', url: OFM_TILEJSON } },
    glyphs: OFM_GLYPHS,
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': C.land } },
      {
        id: 'urban',
        type: 'fill',
        source: SRC,
        'source-layer': 'landuse',
        minzoom: 8,
        filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail'], true, false],
        paint: { 'fill-color': C.urban, 'fill-opacity': ramp(8, 0.5, 12, 0.85) },
      },
      {
        id: 'water',
        type: 'fill',
        source: SRC,
        'source-layer': 'water',
        filter: ['all', isPolygon, ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'fill-color': C.water },
      },
      {
        id: 'coast',
        type: 'line',
        source: SRC,
        'source-layer': 'water',
        filter: ['all', isPolygon, ['==', ['get', 'class'], 'ocean']],
        paint: { 'line-color': C.coast, 'line-width': ramp(4, 0.7, 14, 1.3) },
      },
      {
        id: 'lake-edge',
        type: 'line',
        source: SRC,
        'source-layer': 'water',
        minzoom: 8,
        filter: ['all', isPolygon, ['!=', ['get', 'class'], 'ocean']],
        paint: { 'line-color': C.lake, 'line-width': 0.7 },
      },
      {
        id: 'river',
        type: 'line',
        source: SRC,
        'source-layer': 'waterway',
        minzoom: 9,
        filter: ['all', isLine, notTunnel, ['==', ['get', 'class'], 'river']],
        paint: { 'line-color': C.river, 'line-width': ramp(9, 0.5, 14, 1.5) },
      },
      {
        id: 'border-pref',
        type: 'line',
        source: SRC,
        'source-layer': 'boundary',
        minzoom: 5,
        filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.pref, 'line-width': 0.8, 'line-dasharray': [3, 2] },
      },
      {
        id: 'border-country',
        type: 'line',
        source: SRC,
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.border, 'line-width': 1, 'line-dasharray': [4, 2] },
      },
      ...roads(),
      {
        id: 'apron',
        type: 'fill',
        source: SRC,
        'source-layer': 'aeroway',
        minzoom: 11,
        filter: ['all', isPolygon, ['match', ['get', 'class'], ['apron', 'aerodrome'], true, false]],
        paint: { 'fill-color': C.apron },
      },
      {
        id: 'runway-area',
        type: 'fill',
        source: SRC,
        'source-layer': 'aeroway',
        minzoom: 11,
        filter: ['all', isPolygon, ['==', ['get', 'class'], 'runway']],
        paint: { 'fill-color': C.runway },
      },
      {
        id: 'taxiway',
        type: 'line',
        source: SRC,
        'source-layer': 'aeroway',
        minzoom: 12,
        filter: ['all', isLine, ['==', ['get', 'class'], 'taxiway']],
        paint: { 'line-color': C.taxiway, 'line-width': ramp(12, 0.5, 14, 2) },
      },
      {
        id: 'runway',
        type: 'line',
        source: SRC,
        'source-layer': 'aeroway',
        minzoom: 10,
        filter: ['all', isLine, ['==', ['get', 'class'], 'runway']],
        paint: { 'line-color': C.runway, 'line-width': ramp(10, 1, 12, 2.5, 14, 8) },
      },
      ...labels(lang),
    ],
  };
}

/** Label layers and their text in a language: switched in place, so added layers survive. */
export function labelFields(lang: Lang): Array<[layer: string, field: ExpressionSpecification]> {
  const name = nameExpr(lang);
  return [
    ['water-name', name],
    ['place-village', name],
    ['place-town', name],
    ['place-city', name],
    ['airport', airportExpr(lang)],
  ];
}

export type MapTheme = 'radar' | 'map';

type ThemeEntry = [layer: string, kind: 'paint' | 'layout', property: string, value: string | number];

/**
 * Colours that differ between the radar's dim background and map mode: the
 * same dark family, a little brighter, with airport names easier to read.
 * The radar values are the style's own (see C above).
 */
export function themeEntries(theme: MapTheme): ThemeEntry[] {
  const m = theme === 'map';
  return [
    ['land', 'paint', 'background-color', m ? '#101c23' : C.land],
    ['water', 'paint', 'fill-color', m ? '#050d13' : C.water],
    ['urban', 'paint', 'fill-color', m ? '#15232b' : C.urban],
    ['coast', 'paint', 'line-color', m ? 'rgba(54,226,255,0.45)' : C.coast],
    ['lake-edge', 'paint', 'line-color', m ? 'rgba(54,226,255,0.3)' : C.lake],
    ['river', 'paint', 'line-color', m ? 'rgba(54,226,255,0.24)' : C.river],
    ['border-pref', 'paint', 'line-color', m ? 'rgba(200,230,240,0.24)' : C.pref],
    ['border-country', 'paint', 'line-color', m ? 'rgba(200,230,240,0.4)' : C.border],
    ['road-motorway', 'paint', 'line-color', m ? 'rgba(143,233,255,0.3)' : C.motorway],
    ['road-major', 'paint', 'line-color', m ? 'rgba(143,233,255,0.19)' : C.major],
    ['road-minor', 'paint', 'line-color', m ? 'rgba(143,233,255,0.12)' : C.minor],
    ['road-street', 'paint', 'line-color', m ? 'rgba(143,233,255,0.09)' : C.street],
    ['rail', 'paint', 'line-color', m ? 'rgba(255,236,214,0.22)' : C.rail],
    ['apron', 'paint', 'fill-color', m ? 'rgba(143,233,255,0.1)' : C.apron],
    ['runway-area', 'paint', 'fill-color', m ? 'rgba(143,233,255,0.55)' : C.runway],
    ['runway', 'paint', 'line-color', m ? 'rgba(143,233,255,0.55)' : C.runway],
    ['taxiway', 'paint', 'line-color', m ? 'rgba(143,233,255,0.3)' : C.taxiway],
    ['place-city', 'paint', 'text-color', m ? 'rgba(220,240,247,0.74)' : C.city],
    ['place-town', 'paint', 'text-color', m ? 'rgba(220,240,247,0.62)' : C.town],
    ['place-village', 'paint', 'text-color', m ? 'rgba(220,240,247,0.5)' : C.village],
    ['water-name', 'paint', 'text-color', m ? 'rgba(54,226,255,0.5)' : C.waterLabel],
    ['airport', 'paint', 'text-color', m ? 'rgba(160,238,255,0.95)' : C.airport],
    ['airport', 'layout', 'text-size', m ? 12 : 10.5],
    ['airport', 'layout', 'text-padding', m ? 2 : 4],
  ];
}
