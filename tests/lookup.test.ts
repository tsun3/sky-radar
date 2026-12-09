import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchHex, lookupPlan, lookupWorld, matchLocal, squash } from '../src/data/lookup';
import type { Track } from '../src/data/tracks';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return { hex: 'abc123', dbFlags: 0, lat: 35, lon: 139, posTime: 0, seenTime: 0, onGround: false, source: 'adsb', ...p };
}
function tr(p: Partial<Aircraft>): Track {
  const a = ac(p);
  return { hex: a.hex, ac: a, points: [], firstSeen: 0, lastIngest: 0, active: true, offLat: 0, offLon: 0, offAt: 0 };
}

const TRACKS = [
  tr({ hex: '86e4a1', flight: 'JAL915', reg: 'JA861J', typeCode: 'B789', lat: 35.3 }),
  tr({ hex: '84a3d6', flight: 'JAC3741', reg: 'JA06JC', typeCode: 'AT76', lat: 35.9 }),
  tr({ hex: '86e4a2', flight: 'JAL91', reg: 'JA873J', typeCode: 'B789', lat: 35.6 }),
  tr({ hex: '7c1234', flight: 'QFA25', reg: 'VH-ZNA', typeCode: 'B789', lat: 36.5 }),
];
const CENTER = { lat: 35.55, lon: 139 };

describe('search among the loaded aircraft', () => {
  it('ignores case, spaces and hyphens', () => {
    expect(squash(' ja-861j ')).toBe('JA861J');
    expect(matchLocal(TRACKS, 'ja-861j', CENTER).map((t) => t.hex)).toEqual(['86e4a1']);
    expect(matchLocal(TRACKS, 'vhzna').map((t) => t.hex)).toEqual(['7c1234']);
  });

  it('puts exact matches first, then prefixes, nearest first within each', () => {
    // JAL91 is exact; JAL915 only starts with it.
    expect(matchLocal(TRACKS, 'jal91', CENTER).map((t) => t.ac.flight)).toEqual(['JAL91', 'JAL915']);
    // Same score: nearest to the centre first.
    expect(matchLocal(TRACKS, 'B789', CENTER).map((t) => t.ac.flight)).toEqual(['JAL91', 'JAL915', 'QFA25']);
  });

  it('finds an address, a type prefix and a part of a registration', () => {
    expect(matchLocal(TRACKS, '84A3D6').map((t) => t.hex)).toEqual(['84a3d6']);
    expect(matchLocal(TRACKS, 'at7').map((t) => t.hex)).toEqual(['84a3d6']);
    expect(matchLocal(TRACKS, '06J').map((t) => t.hex)).toEqual(['84a3d6']);
  });

  it('needs two characters and a substring needs three', () => {
    expect(matchLocal(TRACKS, 'J')).toEqual([]);
    expect(matchLocal(TRACKS, '91').map((t) => t.hex)).toEqual([]);
  });
});

describe('worldwide lookup plan', () => {
  it('tries a known type designator first', () => {
    expect(lookupPlan('b789')[0]).toEqual({ kind: 'type', value: 'B789' });
  });

  it('tries an address, then callsign and registration', () => {
    expect(lookupPlan('86E4A1').map((s) => s.kind)).toEqual(['hex', 'callsign', 'reg']);
    expect(lookupPlan('86e4a1')[0]).toEqual({ kind: 'hex', value: '86e4a1' });
  });

  it('keeps the hyphen of a registration but not of a callsign', () => {
    expect(lookupPlan('ja-861j')).toEqual([
      { kind: 'callsign', value: 'JA861J' },
      { kind: 'reg', value: 'JA-861J' },
    ]);
  });

  it('tries an unknown 4-character code as a type last', () => {
    expect(lookupPlan('JAL5').map((s) => s.kind)).toEqual(['callsign', 'reg', 'type']);
  });
});

describe('worldwide lookup through the relay', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(answers: Record<string, unknown>): string[] {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        const a = answers[url];
        if (a === undefined) return new Response('nope', { status: 502 });
        return new Response(JSON.stringify(a), { status: 200 });
      }),
    );
    return urls;
  }
  const now = Date.now();
  const rec = (hex: string, flight: string) => ({ hex, flight, lat: 35, lon: 139, seen_pos: 1, seen: 1 });

  it('stops at the first lookup that finds something', async () => {
    const urls = stubFetch({
      'https://r.example/fi/callsign/JA861J': { now, ac: [] },
      'https://r.example/fi/reg/JA-861J': { now, ac: [rec('86e4a1', 'JAL915')] },
    });
    const r = await lookupWorld('ja-861j', { relayUrl: 'https://r.example/', skipFi: false });
    expect(r.failed).toBe(false);
    expect(r.kind).toBe('reg');
    expect(r.aircraft.map((a) => a.flight)).toEqual(['JAL915']);
    expect(urls).toEqual(['https://r.example/fi/callsign/JA861J', 'https://r.example/fi/reg/JA-861J']);
  });

  it('asks adsb.lol when adsb.fi fails, and only adsb.lol when told to skip adsb.fi', async () => {
    let urls = stubFetch({ 'https://r.example/lol/callsign/JAL5': { now, ac: [rec('86e4a3', 'JAL5')] } });
    const r = await lookupWorld('jal5', { relayUrl: 'https://r.example', skipFi: false });
    expect(r.aircraft).toHaveLength(1);
    expect(urls).toEqual(['https://r.example/fi/callsign/JAL5', 'https://r.example/lol/callsign/JAL5']);

    urls = stubFetch({ 'https://r.example/lol/callsign/JAL5': { now, ac: [rec('86e4a3', 'JAL5')] } });
    await lookupWorld('jal5', { relayUrl: 'https://r.example', skipFi: true });
    expect(urls).toEqual(['https://r.example/lol/callsign/JAL5']);
  });

  it('waits for each provider’s turn', async () => {
    stubFetch({ 'https://r.example/fi/hex/86e4a1': { now, ac: [rec('86e4a1', 'JAL915')] } });
    const pace = vi.fn(async () => undefined);
    const a = await fetchHex('86e4a1', { relayUrl: 'https://r.example', skipFi: false, pace });
    expect(a?.flight).toBe('JAL915');
    expect(pace).toHaveBeenCalledWith('fi', undefined);
  });

  it('says "failed" only when no request was answered', async () => {
    stubFetch({});
    expect((await lookupWorld('JAL5', { relayUrl: 'https://r.example', skipFi: false })).failed).toBe(true);
    stubFetch({ 'https://r.example/fi/callsign/JAL5': { now, ac: [] } });
    const r = await lookupWorld('JAL5', { relayUrl: 'https://r.example', skipFi: false });
    expect(r).toMatchObject({ failed: false, aircraft: [] });
    expect((await lookupWorld('JAL5', { relayUrl: '', skipFi: false })).failed).toBe(true);
  });

  it('does not look up a malformed address', async () => {
    const urls = stubFetch({});
    expect(await fetchHex('86e4a', { relayUrl: 'https://r.example', skipFi: false })).toBeNull();
    expect(urls).toEqual([]);
  });
});

describe('search by airline and by flight number', () => {
  const tracks = [
    tr({ hex: '86e4a1', flight: 'JAL915', typeCode: 'B789' }),
    tr({ hex: '8451a1', flight: 'APJ312', typeCode: 'A320' }),
    tr({ hex: '8451a2', flight: 'ANA208', typeCode: 'B788' }),
    tr({ hex: '8451a3', flight: 'JJP7', typeCode: 'A320' }),
  ];
  const flights = (q: string): Array<string | undefined> => matchLocal(tracks, q).map((t) => t.ac.flight);

  it('finds the flights of an airline by its name', () => {
    expect(flights('ピーチ')).toEqual(['APJ312']);
    expect(flights('ジェットスター')).toEqual(['JJP7']);
    expect(flights('全日空')).toEqual(['ANA208']);
    expect(flights('Peach')).toEqual(['APJ312']);
  });

  it('finds a flight by its number with the airline’s IATA code', () => {
    expect(flights('NH208')).toEqual(['ANA208']);
    expect(flights('MM 312')).toEqual(['APJ312']);
    expect(flights('JL0915')).toEqual(['JAL915']);
  });

  it('looks the callsign up first for such a flight number, but keeps type designators as types', () => {
    expect(lookupPlan('NH208')[0]).toEqual({ kind: 'callsign', value: 'ANA208' });
    expect(lookupPlan('B789')[0]).toEqual({ kind: 'type', value: 'B789' });
  });
});
