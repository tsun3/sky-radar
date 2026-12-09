import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoRoute } from '../src/data/demo';
import { routeLong, routeShort } from '../src/data/identity';
import {
  fixedRoute,
  greatCircle,
  parseAirports,
  parseCsvLine,
  parseRoutes,
  pickLeg,
  routeAirportCode,
  routeAirportName,
  routeCallsign,
  RouteStore,
} from '../src/data/routes';
import { haversine } from '../src/geo/geo';
import { setLang } from '../src/i18n';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return { hex: 'abc123', dbFlags: 0, lat: 35, lon: 139, posTime: 0, seenTime: 0, onGround: false, source: 'adsb', ...p };
}

// Excerpts in the format of vradarserver/standing-data (schema-01).
const ROUTES_CSV = `﻿Callsign,Code,Number,AirlineCode,AirportCodes
ANA208,ANA,208,ANA,RJCC-RJTT
ANA1643,ANA,1643,ANA,RJOO-RJOM-RJOO
ANA8520,ANA,8520,ANA,WSSS-VHHH-ROAH
ANA012,ANA,12,ANA,RJTT-KSFO
`;
const AIRPORTS_CSV = `﻿Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet
KSFO,San Francisco International Airport,KSFO,SFO,San Francisco,US,37.618999,-122.375,13
KSEA,"Seattle, Tacoma International",KSEA,SEA,Seattle,US,47.449,-122.309,433
`;

const HND = { lat: 35.5497, lon: 139.787 };
const CTS = { lat: 42.7748, lon: 141.6904 };
const ITM = { lat: 34.7809, lon: 135.4408 };
const MYJ = { lat: 33.8269, lon: 132.7001 };

afterEach(() => {
  setLang('ja');
  vi.useRealTimers();
});

describe('standing data files', () => {
  it('reads CSV lines with quotes', () => {
    expect(parseCsvLine('a,"b,c",d')).toEqual(['a', 'b,c', 'd']);
    expect(parseCsvLine('"say ""hi""",x')).toEqual(['say "hi"', 'x']);
    expect(parseCsvLine('a,,c')).toEqual(['a', '', 'c']);
  });

  it('writes callsigns the way the route files do', () => {
    expect(routeCallsign('JAL915')).toBe('JAL915');
    expect(routeCallsign('ANA0012')).toBe('ANA12');
    expect(routeCallsign('ANA012A')).toBe('ANA12A');
    expect(routeCallsign('JAL00A')).toBe('JAL0A');
    expect(routeCallsign('JA722A')).toBeNull();
  });

  it('parses routes and airports (header and BOM skipped)', () => {
    const r = parseRoutes(ROUTES_CSV);
    expect(r.get('ANA208')).toEqual(['RJCC', 'RJTT']);
    expect(r.get('ANA1643')).toEqual(['RJOO', 'RJOM', 'RJOO']);
    expect(r.has('Callsign')).toBe(false);
    const a = parseAirports(AIRPORTS_CSV);
    expect(a.get('KSFO')).toEqual({ icao: 'KSFO', iata: 'SFO', name: 'San Francisco International Airport', lat: 37.618999, lon: -122.375 });
    expect(a.get('KSEA')?.name).toBe('Seattle, Tacoma International');
  });
});

describe('which leg an aircraft flies', () => {
  it('picks the leg the aircraft is on, from its position and track', () => {
    // Itami → Matsuyama → Itami: halfway out, flying west; halfway back, flying east.
    const pts = [ITM, MYJ, ITM];
    const mid = { lat: (ITM.lat + MYJ.lat) / 2, lon: (ITM.lon + MYJ.lon) / 2 };
    expect(pickLeg(pts, mid, 250, false)).toBe(0);
    expect(pickLeg(pts, mid, 70, false)).toBe(1);
  });

  it('gives up when the aircraft is far off every leg', () => {
    expect(pickLeg([HND, CTS], { lat: 33.5, lon: 130.4 }, 0, false)).toBeNull();
  });

  it('ignores the track on the ground and close to the arrival', () => {
    expect(pickLeg([CTS, HND], { lat: 35.6, lon: 139.8 }, 180, true)).toBe(0);
    expect(pickLeg([CTS, HND], { lat: 35.62, lon: 139.82 }, 180, false)).toBe(0);
  });
});

describe('route lines', () => {
  it('follows the great circle from end to end', () => {
    const line = greatCircle(HND, CTS);
    expect(line[0][0]).toBeCloseTo(HND.lon, 6);
    expect(line[0][1]).toBeCloseTo(HND.lat, 6);
    const last = line[line.length - 1];
    expect(last[0]).toBeCloseTo(CTS.lon, 6);
    expect(last[1]).toBeCloseTo(CTS.lat, 6);
    // Steps of at most 50 km.
    expect(line.length).toBe(Math.ceil(haversine(HND.lat, HND.lon, CTS.lat, CTS.lon) / 50_000) + 1);
  });

  it('keeps longitudes continuous across the antimeridian', () => {
    const line = greatCircle(HND, { lat: 37.62, lon: -122.38 });
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(10);
    expect(line[line.length - 1][0]).toBeCloseTo(-122.38 + 360, 4);
  });
});

describe('route names', () => {
  it('names Japanese airports in Japanese, with codes in English', () => {
    const r = fixedRoute('RJTT', 'RJCC', CTS.lat, CTS.lon)!;
    expect(routeAirportName(r.from)).toBe('羽田');
    expect(routeAirportCode(r.to)).toBe('CTS');
    expect(routeShort(r, 'ja')).toBe('羽田 → 新千歳');
    expect(routeShort(r, 'en')).toBe('HND → CTS');
    expect(routeLong(r)).toBe('羽田 HND → 新千歳 CTS');
    expect(r.remainM).toBeLessThan(1);
  });

  it('gives the sample flights fixed routes', () => {
    const r = demoRoute(ac({ flight: 'JAL915' }), 30, 132);
    expect(r && routeLong(r)).toBe('羽田 HND → 那覇 OKA');
    expect(demoRoute(ac({ flight: 'XYZ1' }), 30, 132)).toBeNull();
  });
});

describe('route store', () => {
  const ok = (text: string) => Promise.resolve(new Response(text, { status: 200 }));

  it('fetches the airline file once, then answers from it', async () => {
    const fetchFn = vi.fn((url: string) => {
      if (url.endsWith('/routes/schema-01/A/ANA-all.csv')) return ok(ROUTES_CSV);
      return Promise.resolve(new Response('', { status: 404 }));
    });
    const onLoad = vi.fn();
    const store = new RouteStore(onLoad, 'https://example.test/sd', fetchFn);
    expect(store.codesFor('ANA208')).toBeUndefined();
    await vi.waitFor(() => expect(onLoad).toHaveBeenCalled());
    expect(store.codesFor('ANA208')).toEqual(['RJCC', 'RJTT']);
    expect(store.codesFor('ANA9999')).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('builds the route of a domestic flight from the built-in airports', async () => {
    const store = new RouteStore(() => {}, 'https://example.test/sd', () => ok(ROUTES_CSV));
    const a = ac({ flight: 'ANA208', trackDeg: 190 });
    const pos = { lat: 39, lon: 140.8 };
    expect(store.routeFor(a, pos.lat, pos.lon)).toBeNull();
    await vi.waitFor(() => expect(store.codesFor('ANA208')).toBeDefined());
    const r = store.routeFor(a, pos.lat, pos.lon)!;
    expect(routeShort(r, 'ja')).toBe('新千歳 → 羽田');
    expect(r.remainM).toBeCloseTo(haversine(pos.lat, pos.lon, HND.lat, HND.lon), 0);
  });

  it('fetches foreign airports by code prefix', async () => {
    const fetchFn = vi.fn((url: string) => (url.includes('/airports/schema-01/K/KS.csv') ? ok(AIRPORTS_CSV) : ok(ROUTES_CSV)));
    const store = new RouteStore(() => {}, 'https://example.test/sd', fetchFn);
    expect(store.airport('KSFO')).toBeUndefined();
    await vi.waitFor(() => expect(store.airport('KSFO')).toBeTruthy());
    const sfo = store.airport('KSFO')!;
    expect(routeAirportCode(sfo)).toBe('SFO');
    expect(routeAirportName(sfo)).toBe('サンフランシスコ');
    setLang('en');
    expect(routeAirportName(sfo)).toBe('San Francisco');
    expect(store.airport('RJTT')?.ja).toBe('羽田');
  });

  it('treats a missing file as no routes, and retries failures only after a while', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchFn = vi.fn((url: string) =>
      url.includes('/XYZ-all.csv') ? Promise.resolve(new Response('', { status: 404 })) : Promise.reject(new Error('offline')),
    );
    const store = new RouteStore(() => {}, 'https://example.test/sd', fetchFn);
    store.codesFor('XYZ1');
    store.codesFor('QQQ1');
    await vi.waitFor(() => expect(store.codesFor('XYZ1')).toBeNull());
    await vi.waitFor(() => expect(store.codesFor('QQQ1')).toBeNull());
    expect(fetchFn).toHaveBeenCalledTimes(2);
    store.codesFor('XYZ2');
    store.codesFor('QQQ2');
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 11 * 60_000);
    store.codesFor('XYZ3');
    expect(store.codesFor('QQQ3')).toBeUndefined();
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));
  });
});
