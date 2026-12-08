import { describe, expect, it } from 'vitest';
import {
  colorRole,
  countByFilter,
  inAltRange,
  isEmergency,
  isHeli,
  isLow,
  isMil,
  isProp,
  isSurfaceObject,
  matchesFilter,
  PROP_TYPES,
  shapeKind,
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

describe('symbol shapes', () => {
  it('propeller aircraft by type list or light-aircraft category', () => {
    expect(PROP_TYPES.size).toBeGreaterThanOrEqual(140);
    for (const t of ['AT76', 'DH8D', 'C172', 'PC12', 'C130', 'SF34']) expect(isProp(ac({ typeCode: t })), t).toBe(true);
    for (const t of ['B789', 'A320', 'E190', 'C25A', 'GLF6']) expect(isProp(ac({ typeCode: t })), t).toBe(false);
    expect(isProp(ac({ category: 'A1' }))).toBe(true);
    // A very light jet stays a jet even in category A1.
    expect(isProp(ac({ typeCode: 'SF50', category: 'A1' }))).toBe(false);
  });

  it('heli > military > prop > unknown > jet', () => {
    const moving = { trackDeg: 90 };
    expect(shapeKind(ac({ ...moving, category: 'A7', dbFlags: 1 }))).toBe('heli');
    expect(shapeKind(ac({ ...moving, typeCode: 'C130', dbFlags: 1 }))).toBe('mil');
    expect(shapeKind(ac({ ...moving, typeCode: 'AT76' }))).toBe('prop');
    expect(shapeKind(ac({ ...moving }))).toBe('unknown');
    expect(shapeKind(ac({ ...moving, typeCode: 'B789' }))).toBe('jet');
    expect(shapeKind(ac({ ...moving, category: 'A3' }))).toBe('jet');
    // Nothing to point the symbol with.
    expect(shapeKind(ac({ typeCode: 'B789' }))).toBe('unknown');
  });
});

describe('altitude range of the map', () => {
  it('lets everything through when not narrowed (unknown altitude too)', () => {
    expect(inAltRange(ac({}), 0, null)).toBe(true);
    expect(inAltRange(ac({ onGround: true }), 0, null)).toBe(true);
  });

  it('includes the ground only from the bottom, and both ends', () => {
    expect(inAltRange(ac({ onGround: true, altFt: 0 }), 0, 10_000)).toBe(true);
    expect(inAltRange(ac({ onGround: true, altFt: 0 }), 500, null)).toBe(false);
    expect(inAltRange(ac({ altFt: 10_000 }), 0, 10_000)).toBe(true);
    expect(inAltRange(ac({ altFt: 10_001 }), 0, 10_000)).toBe(false);
    expect(inAltRange(ac({ altFt: 2_000 }), 2_000, null)).toBe(true);
    expect(inAltRange(ac({ altFt: 45_000 }), 2_000, null)).toBe(true);
  });

  it('hides an unknown altitude while narrowed', () => {
    expect(inAltRange(ac({}), 0, 30_000)).toBe(false);
    expect(inAltRange(ac({}), 1_000, null)).toBe(false);
  });
});
