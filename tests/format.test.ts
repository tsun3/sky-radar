import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n';
import { fmtRange, fmtRangeValue, setUnitOverride } from '../src/i18n/format';

describe('range formatting', () => {
  afterEach(() => setUnitOverride({}));

  it('ring labels keep 1-2-5 fractions exact', () => {
    setLang('ja');
    setUnitOverride({ dist: 'km' });
    expect(fmtRange(1500)).toBe('1.5 km');
    expect(fmtRange(2000)).toBe('2 km');
    expect(fmtRange(250)).toBe('0.25 km');
    expect(fmtRange(200)).toBe('0.2 km');
    expect(fmtRange(150_000)).toBe('150 km');
  });

  it('nautical miles', () => {
    setLang('en');
    setUnitOverride({ dist: 'nm' });
    expect(fmtRange(1852 * 2.5)).toBe('2.5 nm');
    expect(fmtRange(1852 * 10)).toBe('10 nm');
  });

  it('free ranges show two to three significant digits', () => {
    setLang('en');
    expect(fmtRangeValue(37.4)).toBe('37');
    expect(fmtRangeValue(125.2)).toBe('125');
    expect(fmtRangeValue(4.62)).toBe('4.6');
    expect(fmtRangeValue(5)).toBe('5');
    expect(fmtRangeValue(0.54)).toBe('0.54');
  });
});
