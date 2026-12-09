import { afterEach, describe, expect, it } from 'vitest';
import {
  AIRLINES,
  airlineByIata,
  airlineByIcao,
  airlineName,
  airlineOf,
  airlinesMatching,
  callsignFromIata,
  flatName,
  splitCallsign,
} from '../src/data/airlines';
import { setLang } from '../src/i18n';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return { hex: 'abc123', dbFlags: 0, lat: 35, lon: 139, posTime: 0, seenTime: 0, onGround: false, source: 'adsb', ...p };
}

afterEach(() => setLang('ja'));

describe('airline table', () => {
  it('has unique ICAO and IATA codes', () => {
    const icao = AIRLINES.map((a) => a.icao);
    expect(new Set(icao).size).toBe(icao.length);
    const iata = AIRLINES.flatMap((a) => (a.iata ? [a.iata] : []));
    expect(new Set(iata).size).toBe(iata.length);
    for (const a of AIRLINES) {
      expect(a.icao).toMatch(/^[A-Z]{3}$/);
      if (a.iata) expect(a.iata).toMatch(/^[A-Z0-9]{2}$/);
      expect(a.ja.length).toBeGreaterThan(0);
      expect(a.en.length).toBeGreaterThan(0);
    }
  });

  it('knows the Japanese airlines asked for, in Japanese and English', () => {
    expect(airlineByIcao('JAL')?.ja).toBe('日本航空');
    expect(airlineByIcao('ANA')?.ja).toBe('全日空');
    expect(airlineByIcao('APJ')?.ja).toBe('ピーチ');
    expect(airlineByIcao('JJP')?.ja).toBe('ジェットスター・ジャパン');
    expect(airlineByIata('NH')?.icao).toBe('ANA');
    expect(airlineByIata('MM')?.icao).toBe('APJ');
    setLang('en');
    expect(airlineName(airlineByIcao('APJ')!)).toMatch(/Peach/);
  });
});

describe('airline from the callsign', () => {
  it('splits an airline callsign into code and flight number', () => {
    expect(splitCallsign('JAL915')).toEqual({ code: 'JAL', number: '915' });
    expect(splitCallsign(' ana208 ')).toEqual({ code: 'ANA', number: '208' });
    expect(splitCallsign('JJP7')).toEqual({ code: 'JJP', number: '7' });
    expect(splitCallsign('ANA12AB')).toEqual({ code: 'ANA', number: '12AB' });
  });

  it('leaves registrations and other callsigns alone', () => {
    expect(splitCallsign('JA722A')).toBeNull();
    expect(splitCallsign('N12345')).toBeNull();
    expect(splitCallsign('EAGLE01')).toBeNull();
    expect(splitCallsign(undefined)).toBeNull();
  });

  it('names the airline of an aircraft', () => {
    expect(airlineOf(ac({ flight: 'APJ312' }))?.ja).toBe('ピーチ');
    expect(airlineOf(ac({ flight: 'SKY711' }))?.icao).toBe('SKY');
    expect(airlineOf(ac({ flight: 'XYZ123' }))).toBeUndefined();
    expect(airlineOf(ac({ reg: 'JA6908' }))).toBeUndefined();
  });
});

describe('airline search', () => {
  it('ignores case, spaces and middle dots', () => {
    expect(flatName('Jetstar Japan')).toBe('JETSTARJAPAN');
    expect(flatName('ジェットスター・ジャパン')).toBe('ジェットスタージャパン');
  });

  it('finds airlines by name, by the start of the name and by code', () => {
    expect(airlinesMatching('ピーチ').map((a) => a.icao)).toContain('APJ');
    expect(airlinesMatching('peach').map((a) => a.icao)).toContain('APJ');
    const jet = airlinesMatching('ジェットスター').map((a) => a.icao);
    expect(jet).toContain('JJP');
    expect(jet).toContain('JST');
    expect(airlinesMatching('NH').map((a) => a.icao)).toEqual(['ANA']);
    expect(airlinesMatching('jal').map((a) => a.icao)).toContain('JAL');
  });

  it('needs at least two characters', () => {
    expect(airlinesMatching('J')).toEqual([]);
  });

  it('turns a flight number with the IATA code into the callsign', () => {
    expect(callsignFromIata('NH208')).toBe('ANA208');
    expect(callsignFromIata('jl 0915')).toBe('JAL915');
    expect(callsignFromIata('MM312')).toBe('APJ312');
    expect(callsignFromIata('GK7')).toBe('JJP7');
    expect(callsignFromIata('ZZ123')).toBeNull();
    expect(callsignFromIata('JAL915')).toBeNull();
  });
});
