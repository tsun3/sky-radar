import { describe, expect, it } from 'vitest';
import { callsign, parseFeed, sourceKind, toEpochMs } from '../src/data/normalize';
import adsbfiV2 from './fixtures/adsbfi-v2.json';
import adsbfiV3 from './fixtures/adsbfi-v3.json';
import adsblolV2 from './fixtures/adsblol-v2.json';

const FIXTURES: Record<string, unknown> = {
  'adsbfi-v2.json': adsbfiV2,
  'adsbfi-v3.json': adsbfiV3,
  'adsblol-v2.json': adsblolV2,
};

function fixture(name: string): unknown {
  return structuredClone(FIXTURES[name]);
}

describe('parseFeed with real responses', () => {
  it('adsb.fi v3 (ac array, now in ms)', () => {
    const json = fixture('adsbfi-v3.json') as { now: number };
    const snap = parseFeed(json, json.now + 500);
    expect(snap.serverNow).toBe(json.now);
    expect(snap.aircraft.length).toBe(5);
    const b789 = snap.aircraft.find((a) => a.typeCode === 'B789')!;
    expect(b789.flight).toBe('TGW804');
    expect(b789.reg).toBe('9V-OJH');
    expect(b789.desc).toBe('BOEING 787-9 Dreamliner');
    expect(b789.onGround).toBe(true);
    expect(b789.source).toBe('adsb');
    expect(b789.posTime).toBeLessThanOrEqual(json.now);
  });

  it('adsb.fi v2 (aircraft array, now in seconds)', () => {
    const json = fixture('adsbfi-v2.json') as { now: number };
    const nowMs = Math.round(json.now * 1000);
    const snap = parseFeed(json, nowMs + 200);
    expect(snap.serverNow).toBe(nowMs);
    expect(snap.aircraft.length).toBe(5);
    expect(snap.aircraft.every((a) => a.hex === a.hex.toLowerCase())).toBe(true);
  });

  it('adsb.lol v2 (no desc field)', () => {
    const json = fixture('adsblol-v2.json') as { now: number };
    const snap = parseFeed(json, json.now);
    expect(snap.aircraft.length).toBe(6);
    expect(snap.aircraft.some((a) => a.desc !== undefined)).toBe(false);
    expect(snap.aircraft.find((a) => a.typeCode === 'A359')?.flight).toBe('THA661');
  });

  it('anchors to the receive time when the device clock disagrees with the server', () => {
    const json = { now: 1_000_000_000_000, ac: [{ hex: 'ABC123', lat: 35, lon: 139, seen_pos: 2 }] };
    const received = json.now + 120_000;
    const snap = parseFeed(json, received);
    expect(snap.aircraft[0].posTime).toBe(received - 2000);
    expect(snap.aircraft[0].hex).toBe('abc123');
  });

  it('drops records without a position or with a stale one', () => {
    const json = {
      now: 1_000_000_000_000,
      ac: [
        { hex: 'aaaaaa', lat: 35, lon: 139, seen_pos: 61 },
        { hex: 'bbbbbb' },
        { hex: 'cccccc', lat: 35.1, lon: 139.1, alt_baro: 12000, alt_geom: 12400, gs: 300 },
      ],
    };
    const snap = parseFeed(json, json.now);
    expect(snap.aircraft.map((a) => a.hex)).toEqual(['cccccc']);
    expect(snap.aircraft[0].altFt).toBe(12400); // geometric preferred
  });

  it('handles junk input', () => {
    expect(parseFeed(null, 1).aircraft).toEqual([]);
    expect(parseFeed({ ac: 'x' }, 1).aircraft).toEqual([]);
  });
});

describe('helpers', () => {
  it('toEpochMs distinguishes seconds and milliseconds', () => {
    expect(toEpochMs(1796660078.001)).toBe(1796660078001);
    expect(toEpochMs(1796660122001)).toBe(1796660122001);
    expect(toEpochMs('x')).toBeUndefined();
  });
  it('sourceKind', () => {
    expect(sourceKind('adsb_icao')).toBe('adsb');
    expect(sourceKind('adsb_icao_nt')).toBe('adsb');
    expect(sourceKind('mlat')).toBe('mlat');
    expect(sourceKind('tisb_trackfile')).toBe('tisb');
    expect(sourceKind('mode_s')).toBe('modes');
    expect(sourceKind(undefined)).toBe('unknown');
  });
});

describe('callsigns', () => {
  it('drops the "@" padding some transponders send', () => {
    expect(callsign('@@@@@@@@')).toBeUndefined();
    expect(callsign('JAL5@@@@')).toBe('JAL5');
    expect(callsign(' ANA97   ')).toBe('ANA97');
    expect(callsign(42)).toBeUndefined();
  });

  it('a record with an empty callsign has none', () => {
    const snap = parseFeed({ now: 1_700_000_000_000, ac: [{ hex: '86d6a4', flight: '@@@@@@@@', lat: 35.55, lon: 139.78, seen_pos: 1, seen: 1, alt_baro: 'ground' }] }, 1_700_000_000_000);
    expect(snap.aircraft[0].flight).toBeUndefined();
  });
});
