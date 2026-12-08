import { beforeEach, describe, expect, it } from 'vitest';
import { loadSettings, saveSettings } from '../src/state/settings';

const store = new Map<string, string>();
(globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }).localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
};

describe('settings', () => {
  beforeEach(() => store.clear());

  it('shows the map by default', () => {
    expect(loadSettings().map).toBe(true);
  });

  it('remembers the map switch', () => {
    saveSettings({ ...loadSettings(), map: false });
    expect(loadSettings().map).toBe(false);
  });

  it('ignores a malformed map value', () => {
    store.set('skyradar.settings.v1', JSON.stringify({ map: 'yes' }));
    expect(loadSettings().map).toBe(true);
  });

  it('keeps a pinch-zoomed range', () => {
    saveSettings({ ...loadSettings(), rangeM: 37_412 });
    expect(loadSettings().rangeM).toBe(37_412);
    store.set('skyradar.settings.v1', JSON.stringify({ rangeM: -5 }));
    expect(loadSettings().rangeM).toBe(20_000);
  });
});
