import { afterEach, describe, expect, it } from 'vitest';
import { colorRole, countByFilter, isGovMil, isMil, isPublic, matchesFilter } from '../src/data/classify';
import { airlineLabel, callsignOf, operatorBadge, operatorLabel, operatorShort, tagLine1 } from '../src/data/identity';
import { isJapaneseHex, isUsMilitaryHex, jsdfBranch, OPERATOR_TABLE_SIZE, operatorOf } from '../src/data/operators';
import { setLang } from '../src/i18n';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return { hex: 'abc123', dbFlags: 0, lat: 35, lon: 139, posTime: 0, seenTime: 0, onGround: false, source: 'adsb', ...p };
}

/** Known aircraft of the bundled table. */
const JCG = { hex: '867bee', reg: 'JA722A' };
const MPD = { hex: '845fc5', reg: 'JA11MP' };
const DOCTOR = { hex: '863aec', reg: 'JA6908' };
const GSDF = { hex: '87c40c', reg: '91701' };

afterEach(() => setLang('ja'));

describe('operator table', () => {
  it('is loaded', () => {
    expect(OPERATOR_TABLE_SIZE).toBeGreaterThan(150);
  });

  it('finds coast guard, police, air ambulance and JSDF aircraft by their address', () => {
    expect(operatorOf(ac(JCG))).toEqual({ kind: 'jcg' });
    expect(operatorOf(ac(MPD))).toEqual({ kind: 'police', unit: 'mpd' });
    expect(operatorOf(ac(DOCTOR))).toEqual({ kind: 'doctor' });
    expect(operatorOf(ac(GSDF))).toEqual({ kind: 'jgsdf' });
    expect(operatorOf(ac({ hex: '87c002' }))).toEqual({ kind: 'jasdf', unit: 'govjet' });
  });

  it('knows the address blocks of Japan and of the US military', () => {
    expect(isJapaneseHex('840000')).toBe(true);
    expect(isJapaneseHex('87ffff')).toBe(true);
    expect(isJapaneseHex('880000')).toBe(false);
    expect(isUsMilitaryHex('adf7c8')).toBe(true);
    expect(isUsMilitaryHex('afffff')).toBe(true);
    expect(isUsMilitaryHex('adf7c7')).toBe(false);
  });

  it('reads the JSDF branch from the serial number', () => {
    expect(jsdfBranch('52-8850')).toBe('jasdf');
    expect(jsdfBranch('91701')).toBe('jgsdf');
    expect(jsdfBranch('8201')).toBe('jmsdf');
    expect(jsdfBranch('JA722A')).toBeNull();
    expect(jsdfBranch(undefined)).toBeNull();
  });

  it('classifies unlisted Japanese military aircraft by serial or flag', () => {
    expect(operatorOf(ac({ hex: '87c0f5', reg: '52-8850' }))).toEqual({ kind: 'jasdf' });
    expect(operatorOf(ac({ hex: '87c0f6', reg: '8201' }))).toEqual({ kind: 'jmsdf' });
    expect(operatorOf(ac({ hex: '87c0f7', dbFlags: 1 }))).toEqual({ kind: 'jsdf' });
    // A serial-like registration on a foreign address says nothing.
    expect(operatorOf(ac({ hex: '7c1234', reg: '52-8850' }))).toBeNull();
    // An ordinary Japanese civil aircraft.
    expect(operatorOf(ac({ hex: '86e4a1', reg: 'JA861J' }))).toBeNull();
  });

  it('marks US military addresses, and not non-ICAO ones', () => {
    expect(operatorOf(ac({ hex: 'ae1234' }))).toEqual({ kind: 'usmil' });
    expect(operatorOf(ac({ hex: '~867bee' }))).toBeNull();
  });
});

describe('government and military classification', () => {
  it('lets a known operator decide over the military flag', () => {
    // Coast guard aircraft are often flagged military in the databases: they are public, not military.
    expect(isMil(ac({ ...JCG, dbFlags: 1 }))).toBe(false);
    expect(isPublic(ac({ ...JCG, dbFlags: 1 }))).toBe(true);
    expect(isMil(ac(GSDF))).toBe(true);
    expect(isPublic(ac(GSDF))).toBe(false);
    // Unknown operator: the flag.
    expect(isMil(ac({ dbFlags: 1 }))).toBe(true);
    expect(isMil(ac({}))).toBe(false);
  });

  it('colours public aircraft green unless they are in an emergency', () => {
    expect(colorRole(ac(JCG))).toBe('pub');
    expect(colorRole(ac(MPD))).toBe('pub');
    expect(colorRole(ac({ ...DOCTOR, category: 'A7' }))).toBe('pub');
    expect(colorRole(ac(GSDF))).toBe('mil');
    expect(colorRole(ac({ ...JCG, squawk: '7700' }))).toBe('emg');
  });

  it('puts public and military aircraft under the 官・軍 filter and its count', () => {
    const list = [ac(JCG), ac(MPD), ac(GSDF), ac({ hex: 'ae1234' }), ac({ flight: 'JAL915' })];
    expect(list.filter((a) => matchesFilter(a, 'mil')).length).toBe(4);
    expect(list.filter(isGovMil).length).toBe(4);
    expect(countByFilter(list).mil).toBe(4);
  });
});

describe('identity on screen', () => {
  it('shows the callsign, else the registration, else the address', () => {
    expect(callsignOf(ac({ flight: 'JAL915', reg: 'JA861J' }))).toBe('JAL915');
    expect(callsignOf(ac({ reg: 'JA722A' }))).toBe('JA722A');
    expect(callsignOf(ac({ hex: '86e4a1' }))).toBe('86E4A1');
  });

  it('adds a short operator tag to data tags', () => {
    expect(tagLine1(ac(JCG))).toBe('JA722A 海保');
    expect(tagLine1(ac(MPD))).toBe('JA11MP 警視庁');
    expect(tagLine1(ac(GSDF))).toBe('91701 陸自');
    expect(tagLine1(ac({ flight: 'JAL915' }))).toBe('JAL915');
    setLang('en');
    expect(tagLine1(ac(JCG))).toBe('JA722A JCG');
  });

  it('names operators on badges, with the body when known', () => {
    expect(operatorBadge(ac(JCG))).toEqual(['pub', '海上保安庁']);
    expect(operatorBadge(ac(MPD))).toEqual(['pub', '警視庁']);
    expect(operatorBadge(ac(DOCTOR))).toEqual(['pub', 'ドクターヘリ']);
    expect(operatorBadge(ac(GSDF))).toEqual(['mil', '陸上自衛隊']);
    expect(operatorBadge(ac({ hex: '87c002' }))).toEqual(['mil', '政府専用機']);
    expect(operatorBadge(ac({ hex: '440123', dbFlags: 1 }))?.[0]).toBe('mil');
    expect(operatorBadge(ac({ flight: 'JAL915' }))).toBeNull();
    expect(operatorLabel({ kind: 'fire', unit: 'tfd' })).toBe('東京消防庁');
    expect(operatorShort({ kind: 'jasdf' })).toBe('空自');
  });

  it('names the airline in the UI language', () => {
    expect(airlineLabel(ac({ flight: 'JJP7' }))).toBe('ジェットスター・ジャパン');
    setLang('en');
    expect(airlineLabel(ac({ flight: 'JJP7' }))).toMatch(/Jetstar Japan/);
    expect(airlineLabel(ac({ reg: 'JA722A' }))).toBeUndefined();
  });
});
