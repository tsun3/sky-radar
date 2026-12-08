import type { LayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { MAP_CREDITS, nameExpr, OFM_TILEJSON, radarStyle } from '../src/map/style';

/** Source layers of the OpenMapTiles schema served by OpenFreeMap. */
const OMT_LAYERS = new Set([
  'aerodrome_label', 'aeroway', 'boundary', 'building', 'housenumber', 'landcover', 'landuse', 'mountain_peak',
  'park', 'place', 'poi', 'transportation', 'transportation_name', 'water', 'water_name', 'waterway',
]);
const FONTS = new Set(['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic']);

function textField(layers: LayerSpecification[], id: string): unknown {
  const l = layers.find((x) => x.id === id);
  return l && l.type === 'symbol' ? l.layout?.['text-field'] : undefined;
}

describe('radar map style', () => {
  const ja = radarStyle('ja');
  const en = radarStyle('en');

  it('uses the OpenFreeMap vector tiles and glyphs', () => {
    expect(ja.sources.omt).toEqual({ type: 'vector', url: OFM_TILEJSON });
    expect(ja.glyphs).toContain('tiles.openfreemap.org/fonts/');
  });

  it('has unique layer ids and only OpenMapTiles source layers', () => {
    const ids = ja.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of ja.layers) {
      if (l.type === 'background') continue;
      expect(OMT_LAYERS.has((l as { 'source-layer': string })['source-layer'])).toBe(true);
    }
  });

  it('only asks for fonts OpenFreeMap serves, and no icons', () => {
    expect(ja.sprite).toBeUndefined();
    for (const l of ja.layers) {
      if (l.type !== 'symbol') continue;
      for (const f of (l.layout?.['text-font'] as string[]) ?? []) expect(FONTS.has(f)).toBe(true);
      expect(l.layout?.['icon-image']).toBeUndefined();
    }
  });

  it('names places in the UI language', () => {
    expect(nameExpr('ja')).toEqual(['coalesce', ['get', 'name:ja'], ['get', 'name']]);
    expect(JSON.stringify(nameExpr('en'))).toContain('name:en');
    expect(textField(ja.layers, 'place-city')).toEqual(nameExpr('ja'));
    expect(textField(en.layers, 'place-city')).toEqual(nameExpr('en'));
    // Airports: the code first, the localized name when zoomed in.
    expect(JSON.stringify(textField(ja.layers, 'airport'))).toContain('iata');
    expect(JSON.stringify(textField(ja.layers, 'airport'))).toContain('name:ja');
  });

  it('the two languages differ only in label text', () => {
    const strip = (s: typeof ja) => JSON.stringify(s.layers.map((l) => ({ ...l, layout: l.type === 'symbol' ? { ...l.layout, 'text-field': null } : l.layout })));
    expect(strip(ja)).toBe(strip(en));
  });

  it('credits OpenFreeMap, OpenMapTiles and OpenStreetMap with links', () => {
    expect(MAP_CREDITS.map((c) => c.label).join(' ')).toBe('OpenFreeMap © OpenMapTiles © OpenStreetMap');
    for (const c of MAP_CREDITS) expect(c.href).toMatch(/^https:\/\//);
  });
});
