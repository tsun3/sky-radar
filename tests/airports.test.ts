import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AIRPORTS,
  airportByIata,
  airportByIcao,
  airportCode,
  airportFullName,
  airportLabelLong,
  airportLabelShort,
  airportName,
} from '../src/data/airportsJp';
import { setLang } from '../src/i18n';
import { setUnitOverride } from '../src/i18n/format';
import { TILE_AIRPORT_FILTER } from '../src/map/style';
import { placePointLabels } from '../src/radar/labels';
import { airportCodesText, airportKindText } from '../src/ui/airportPanel';
import { fmtElev } from '../src/i18n/format';

afterEach(() => {
  setLang('ja');
  setUnitOverride({});
});

describe('airport table', () => {
  it('has unique codes and positions inside Japan', () => {
    const icao = AIRPORTS.map((a) => a.icao);
    expect(new Set(icao).size).toBe(icao.length);
    const iata = AIRPORTS.flatMap((a) => (a.iata ? [a.iata] : []));
    expect(new Set(iata).size).toBe(iata.length);
    for (const a of AIRPORTS) {
      expect(a.icao).toMatch(/^R[JO][A-Z0-9]{2}$/);
      expect(a.lat).toBeGreaterThan(20);
      expect(a.lat).toBeLessThan(46);
      expect(a.lon).toBeGreaterThan(122);
      expect(a.lon).toBeLessThan(154);
      expect([1, 2, 3]).toContain(a.rank);
      if (a.kind === 'civil') expect(a.ops).toEqual([]);
      else expect(a.ops.length).toBeGreaterThan(0);
    }
  });

  it('sorts airports into civil, military and joint, with operators', () => {
    const hnd = airportByIata('HND')!;
    expect(hnd.kind).toBe('civil');
    expect(hnd.jcg).toBe(true);
    expect(hnd.rank).toBe(1);
    expect(airportByIcao('RJAH')).toMatchObject({ kind: 'joint', ops: ['jasdf'] });
    expect(airportByIcao('RJTY')).toMatchObject({ kind: 'base', ops: ['usmil'] });
    expect(airportByIcao('RJTJ')).toMatchObject({ kind: 'base', ops: ['jasdf'] });
    expect(airportByIcao('RJOI')?.ops).toEqual(['usmil', 'jmsdf']);
    expect(airportByIcao('RJTI')).toMatchObject({ kind: 'civil', heliport: true });
  });

  it('names airports in the UI language, with the code', () => {
    const hnd = airportByIata('HND')!;
    const iruma = airportByIcao('RJTJ')!;
    expect(airportName(hnd)).toBe('羽田');
    expect(airportFullName(hnd)).toBe('東京国際空港（羽田）');
    expect(airportFullName(airportByIata('FUK')!)).toBe('福岡空港');
    expect(airportCode(hnd)).toBe('HND');
    expect(airportCode(iruma)).toBe('RJTJ');
    expect(airportLabelShort(hnd)).toBe('HND');
    expect(airportLabelLong(hnd)).toBe('羽田 HND');
    expect(airportLabelShort(iruma)).toBe('入間');
    expect(airportLabelLong(iruma)).toBe('入間');
    setLang('en');
    expect(airportLabelLong(hnd)).toBe('Tokyo Haneda HND');
    expect(airportLabelShort(airportByIcao('RJTI')!)).toBe('Tokyo Heliport');
  });
});

describe('airport details', () => {
  it('describes kind, operators and coast guard stations in one line', () => {
    expect(airportKindText(airportByIata('HND')!)).toBe('民間空港 · 海上保安庁の航空基地');
    expect(airportKindText(airportByIcao('RJTJ')!)).toBe('基地 · 航空自衛隊');
    expect(airportKindText(airportByIcao('RJOI')!)).toBe('共用飛行場 · 米軍・海上自衛隊');
    expect(airportKindText(airportByIcao('RJTI')!)).toBe('ヘリポート');
    expect(airportKindText(airportByIcao('RJTR')!)).toBe('基地 · ヘリポート · 米軍');
    setLang('en');
    expect(airportKindText(airportByIcao('RJAH')!)).toBe('Joint civil-military · JASDF');
  });

  it('lists the codes and the elevation in the chosen unit', () => {
    expect(airportCodesText(airportByIata('HND')!)).toBe('HND / RJTT');
    expect(airportCodesText(airportByIcao('RJTJ')!)).toBe('RJTJ');
    setUnitOverride({ alt: 'ft', speed: 'kt', dist: 'nm' });
    expect(fmtElev(35)).toBe('35 ft');
    setUnitOverride({ alt: 'm', speed: 'kmh', dist: 'km' });
    expect(fmtElev(35)).toBe('11 m');
    expect(fmtElev(2182)).toBe('665 m');
  });
});

describe('map tiles and the app’s own airports', () => {
  const f = featureFilter(TILE_AIRPORT_FILTER, 'layers[0].filter');
  const shown = (properties: Record<string, string>): boolean => f.filter({ zoom: 10 }, { type: 1, properties } as never);

  it('leaves the airports the app draws itself to the app', () => {
    expect(shown({ icao: 'RJTT', iata: 'HND', name: '東京国際空港' })).toBe(false);
    expect(shown({ icao: 'RJTJ', name: '入間' })).toBe(false);
    // Tiles with only the IATA code of an airport in the table.
    expect(shown({ iata: 'KIX' })).toBe(false);
  });

  it('keeps foreign airports and those without codes out of the way as before', () => {
    expect(shown({ icao: 'RKSI', iata: 'ICN' })).toBe(true);
    expect(shown({ icao: 'RCTP', iata: 'TPE' })).toBe(true);
    expect(shown({ name: 'Some strip' })).toBe(false);
  });
});

describe('labels beside airports', () => {
  const bounds = { cx: 200, cy: 200, r: 180 };

  it('puts a label right of its symbol when there is room', () => {
    const [p] = placePointLabels([{ id: 'A', x: 100, y: 150, r: 5, w: 40, h: 12 }], bounds);
    expect(p).toMatchObject({ id: 'A', x: 108, y: 144 });
  });

  it('moves it left near the scope edge and skips it when nothing is free', () => {
    const [p] = placePointLabels([{ id: 'A', x: 355, y: 200, r: 5, w: 40, h: 12 }], bounds);
    expect(p.x + p.w).toBeLessThanOrEqual(347);
    const hard = [{ x: 0, y: 0, w: 400, h: 400 }];
    expect(placePointLabels([{ id: 'A', x: 100, y: 150, r: 5, w: 40, h: 12 }], bounds, { hard, soft: [] })).toEqual([]);
  });

  it('keeps labels off earlier labels and other airports’ symbols', () => {
    const placed = placePointLabels(
      [
        { id: 'A', x: 100, y: 150, r: 5, w: 40, h: 12 },
        { id: 'B', x: 130, y: 150, r: 5, w: 40, h: 12 },
      ],
      bounds,
    );
    expect(placed).toHaveLength(2);
    const [a, b] = placed;
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    // B's label does not cover A's symbol (95–105, 145–155).
    expect(b.x >= 105 || b.x + b.w <= 95 || b.y >= 155 || b.y + b.h <= 145).toBe(true);
  });
});
