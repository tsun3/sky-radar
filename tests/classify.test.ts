import { describe, expect, it } from 'vitest';
import {
  colorRole,
  countByFilter,
  isEmergency,
  isHeli,
  isLow,
  isMil,
  isSurfaceObject,
  matchesFilter,
} from '../src/data/classify';
import type { Aircraft } from '../src/types';

function ac(p: Partial<Aircraft>): Aircraft {
  return {
    hex: 'abc123',
    dbFlags: 0,
    lat: 35,
    lon: 139,
    posTime: 0,
    seenTime: 0,
    onGround: false,
    source: 'adsb',
    ...p,
  };
}

describe('classification', () => {
  it('helicopter by emitter category A7 or by type list', () => {
    expect(isHeli(ac({ category: 'A7' }))).toBe(true);
    expect(isHeli(ac({ typeCode: 'EC35' }))).toBe(true);
    expect(isHeli(ac({ typeCode: 'H60' }))).toBe(true);
    expect(isHeli(ac({ typeCode: 'B789', category: 'A5' }))).toBe(false);
  });

  it('military by dbFlags bit 0', () => {
    expect(isMil(ac({ dbFlags: 1 }))).toBe(true);
    expect(isMil(ac({ dbFlags: 3 }))).toBe(true);
    expect(isMil(ac({ dbFlags: 2 }))).toBe(false);
  });

  it('emergency by squawk or emergency field', () => {
    expect(isEmergency(ac({ squawk: '7700' }))).toBe(true);
    expect(isEmergency(ac({ squawk: '7600' }))).toBe(true);
    expect(isEmergency(ac({ squawk: '7500' }))).toBe(true);
    expect(isEmergency(ac({ squawk: '1200' }))).toBe(false);
    expect(isEmergency(ac({ emergency: 'minfuel' }))).toBe(true);
    expect(isEmergency(ac({ emergency: 'none' }))).toBe(false);
  });

  it('low = airborne below 1000 m; ground is not low', () => {
    expect(isLow(ac({ altFt: 3000 }))).toBe(true); // 914 m
    expect(isLow(ac({ altFt: 3300 }))).toBe(false); // 1006 m
    expect(isLow(ac({ onGround: true, altFt: 0 }))).toBe(false);
    expect(isLow(ac({ altFt: undefined }))).toBe(false);
  });

  it('surface vehicles are recognised', () => {
    expect(isSurfaceObject(ac({ category: 'C2' }))).toBe(true);
    expect(isSurfaceObject(ac({ typeCode: 'GND' }))).toBe(true);
    expect(isSurfaceObject(ac({ category: 'A3' }))).toBe(false);
  });

  it('colour role priority: emergency > military > heli', () => {
    expect(colorRole(ac({ dbFlags: 1, category: 'A7', squawk: '7700' }))).toBe('emg');
    expect(colorRole(ac({ dbFlags: 1, category: 'A7' }))).toBe('mil');
    expect(colorRole(ac({ category: 'A7' }))).toBe('heli');
    expect(colorRole(ac({ onGround: true }))).toBe('ground');
    expect(colorRole(ac({}))).toBe('normal');
  });

  it('filters and counts', () => {
    const list = [
      ac({ category: 'A7', altFt: 1000 }),
      ac({ dbFlags: 1, altFt: 20_000 }),
      ac({ squawk: '7700', altFt: 9000 }),
      ac({ altFt: 35_000 }),
    ];
    expect(countByFilter(list)).toEqual({ all: 4, heli: 1, mil: 1, low: 1, emg: 1 });
    expect(list.filter((a) => matchesFilter(a, 'low'))).toHaveLength(1);
    expect(list.filter((a) => matchesFilter(a, 'all'))).toHaveLength(4);
  });
});
