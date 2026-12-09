import { beforeEach, describe, expect, it } from 'vitest';
import { cleanRelayUrl, loadSettings, saveSettings } from '../src/state/settings';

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

  it('shows airports by default and remembers the switch', () => {
    expect(loadSettings().airports).toBe(true);
    saveSettings({ ...loadSettings(), airports: false });
    expect(loadSettings().airports).toBe(false);
    store.set('skyradar.settings.v1', JSON.stringify({ airports: 0 }));
    expect(loadSettings().airports).toBe(true);
  });

  it('keeps a pinch-zoomed range', () => {
    saveSettings({ ...loadSettings(), rangeM: 37_412 });
    expect(loadSettings().rangeM).toBe(37_412);
    store.set('skyradar.settings.v1', JSON.stringify({ rangeM: -5 }));
    expect(loadSettings().rangeM).toBe(20_000);
  });

  it('starts in radar mode with altitude colours and no altitude limit', () => {
    const s = loadSettings();
    expect(s.mode).toBe('radar');
    expect(s.colorMode).toBe('alt');
    expect([s.altMinFt, s.altMaxFt]).toEqual([0, null]);
  });

  it('remembers the last mode, the colour mode and the altitude range', () => {
    saveSettings({ ...loadSettings(), mode: 'map', colorMode: 'type', altMinFt: 1_000, altMaxFt: 20_000 });
    const s = loadSettings();
    expect([s.mode, s.colorMode, s.altMinFt, s.altMaxFt]).toEqual(['map', 'type', 1_000, 20_000]);
  });

  it('rejects malformed modes and altitude ranges', () => {
    store.set('skyradar.settings.v1', JSON.stringify({ mode: 'globe', colorMode: 'rainbow', altMinFt: -5, altMaxFt: 'high' }));
    let s = loadSettings();
    expect([s.mode, s.colorMode, s.altMinFt, s.altMaxFt]).toEqual(['radar', 'alt', 0, null]);
    // The upper end must lie above the lower one.
    store.set('skyradar.settings.v1', JSON.stringify({ altMinFt: 20_000, altMaxFt: 10_000 }));
    s = loadSettings();
    expect([s.altMinFt, s.altMaxFt]).toEqual([20_000, null]);
    store.set('skyradar.settings.v1', JSON.stringify({ altMinFt: 1e9, altMaxFt: 1e9 }));
    s = loadSettings();
    expect([s.altMinFt, s.altMaxFt]).toEqual([0, null]);
  });
});

describe('cleanRelayUrl', () => {
  it('drops spaces, trailing slashes and the /health page', () => {
    expect(cleanRelayUrl('  https://sky-radar-ab12.vercel.app/  ')).toBe('https://sky-radar-ab12.vercel.app');
    expect(cleanRelayUrl('https://sky-radar-ab12.vercel.app/health')).toBe('https://sky-radar-ab12.vercel.app');
    expect(cleanRelayUrl('https://sky-radar-ab12.vercel.app/Health/')).toBe('https://sky-radar-ab12.vercel.app');
    expect(cleanRelayUrl('https://relay.example.com/sub/health')).toBe('https://relay.example.com/sub');
  });

  it('adds https:// to a bare host name only', () => {
    expect(cleanRelayUrl('sky-radar-ab12.vercel.app')).toBe('https://sky-radar-ab12.vercel.app');
    expect(cleanRelayUrl('localhost:8787')).toBe('localhost:8787');
    expect(cleanRelayUrl('http://localhost:8787/')).toBe('http://localhost:8787');
    expect(cleanRelayUrl('/relay')).toBe('/relay');
    expect(cleanRelayUrl('   ')).toBe('');
  });
});
