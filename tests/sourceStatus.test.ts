import { afterEach, describe, expect, it } from 'vitest';
import { classifyFailure, rateLimitWaitMs, type ProviderHealth } from '../src/data/fetcher';
import { setLang } from '../src/i18n';
import { fmtWait } from '../src/i18n/format';
import { healthText, providersShown, sourceLines } from '../src/ui/sourceStatus';

const NOW = Date.UTC(2026, 11, 8, 3, 0, 0);
const MIN = 60_000;
const HOUR = 3_600_000;

function headers(h: Record<string, string>): Headers {
  return new Headers(h);
}

describe('rate limit wait', () => {
  it('reads Retry-After in seconds or as a date', () => {
    expect(rateLimitWaitMs(headers({ 'Retry-After': '120' }), NOW)).toBe(120_000);
    const date = new Date(NOW + 90_000).toUTCString();
    expect(rateLimitWaitMs(headers({ 'Retry-After': date }), NOW)).toBe(90_000);
  });

  it('falls back to X-RateLimit-Reset (seconds from now, or epoch seconds)', () => {
    expect(rateLimitWaitMs(headers({ 'X-RateLimit-Reset': '46440' }), NOW)).toBe(46_440_000);
    const epoch = String((NOW + 2 * HOUR) / 1000);
    expect(rateLimitWaitMs(headers({ 'X-RateLimit-Reset': epoch }), NOW)).toBe(2 * HOUR);
    expect(rateLimitWaitMs(headers({}), NOW)).toBeUndefined();
  });
});

describe('failure classification', () => {
  it('an HTML block page means the provider refuses the relay', () => {
    const relay = classifyFailure('adsbfi', 403, headers({ 'X-Relay-Error': 'blocked', 'Content-Type': 'application/json' }), NOW);
    expect(relay).toEqual({ problem: 'blocked', waitMs: 30 * MIN });
    // An older relay passes the page on as it is.
    const page = classifyFailure('adsbfi', 403, headers({ 'Content-Type': 'text/html; charset=UTF-8' }), NOW);
    expect(page.problem).toBe('blocked');
  });

  it('a used-up quota is asked again within 10 minutes (the relay address may change)', () => {
    const h = headers({ 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '46440' });
    expect(classifyFailure('adsblol', 429, h, NOW)).toEqual({ problem: 'quota', waitMs: 10 * MIN });
    const soon = headers({ 'X-RateLimit-Remaining': '0', 'Retry-After': '120' });
    expect(classifyFailure('adsblol', 429, soon, NOW)).toEqual({ problem: 'quota', waitMs: 2 * MIN });
    expect(classifyFailure('adsblol', 429, headers({ 'X-RateLimit-Remaining': '0' }), NOW)).toEqual({ problem: 'quota', waitMs: 10 * MIN });
  });

  it('a short rate limit waits at least 30 s', () => {
    expect(classifyFailure('adsbfi', 429, headers({ 'Retry-After': '1' }), NOW)).toEqual({ problem: 'rate', waitMs: 30_000 });
    expect(classifyFailure('adsbfi', 429, headers({}), NOW)).toEqual({ problem: 'rate', waitMs: 2 * MIN });
  });

  it('relay connection errors, refused keys and other statuses', () => {
    expect(classifyFailure('adsbfi', 504, headers({ 'X-Relay-Error': 'timeout' }), NOW)).toEqual({ problem: 'timeout' });
    expect(classifyFailure('adsbfi', 502, headers({ 'X-Relay-Error': 'unreachable' }), NOW)).toEqual({ problem: 'network' });
    expect(classifyFailure('adsbx', 403, headers({}), NOW)).toEqual({ problem: 'auth', waitMs: 30 * MIN });
    expect(classifyFailure('adsblol', 403, headers({ 'Content-Type': 'application/json' }), NOW)).toEqual({ problem: 'http' });
    expect(classifyFailure('adsbfi', 500, headers({}), NOW)).toEqual({ problem: 'http' });
  });
});

describe('source status text', () => {
  afterEach(() => setLang('ja'));

  it('formats waits coarsely, rounding up', () => {
    setLang('ja');
    expect(fmtWait(0)).toBe('1秒');
    expect(fmtWait(40_000)).toBe('40秒');
    expect(fmtWait(61_000)).toBe('2分');
    expect(fmtWait(12.9 * HOUR)).toBe('13時間');
    setLang('en');
    expect(fmtWait(12 * MIN)).toBe('12 min');
    expect(fmtWait(3 * HOUR)).toBe('3 h');
  });

  it('describes each state', () => {
    setLang('ja');
    expect(healthText(undefined, NOW)).toBe('まだ使っていません');
    expect(healthText({ ok: true, lastTry: NOW - 5000, lastOk: NOW - 5000 }, NOW)).toBe('正常（5秒前に取得）');
    const blocked: ProviderHealth = { ok: false, lastTry: NOW, problem: 'blocked', httpStatus: 403, retryAt: NOW + 28 * MIN };
    expect(healthText(blocked, NOW)).toBe('中継からの接続を拒否されています · 28分後に再試行');
    const quota: ProviderHealth = { ok: false, lastTry: NOW, problem: 'quota', httpStatus: 429, retryAt: NOW + 9.5 * MIN };
    expect(healthText(quota, NOW)).toBe('今日の利用上限に達しました · 10分後に再試行');
    const rate: ProviderHealth = { ok: false, lastTry: NOW, problem: 'rate', httpStatus: 429, retryAt: NOW + 40_000 };
    expect(healthText(rate, NOW)).toBe('回数制限中です · 40秒後に再試行');
    expect(healthText({ ok: false, lastTry: NOW, problem: 'http', httpStatus: 500 }, NOW)).toBe('エラー（HTTP 500）');
    setLang('en');
    expect(healthText(quota, NOW)).toBe('Daily quota used up · retry in 10 min');
  });

  it('lists the sources the setting uses', () => {
    expect(providersShown('auto', '')).toEqual(['adsbfi', 'adsblol']);
    expect(providersShown('auto', 'key')).toEqual(['adsbfi', 'adsblol', 'adsbx']);
    expect(providersShown('adsblol', '')).toEqual(['adsblol']);
  });

  it('marks missing relay and key, and each provider state', () => {
    setLang('ja');
    const noRelay = sourceLines('auto', '', '', {}, NOW);
    expect(noRelay.map((l) => [l.label, l.state, l.text])).toEqual([
      ['adsb.fi', 'bad', '中継URLが未設定です'],
      ['adsb.lol', 'bad', '中継URLが未設定です'],
    ]);
    expect(sourceLines('adsbx', 'https://relay.example', '', {}, NOW)).toEqual([
      { id: 'adsbx', label: 'ADS-B Exchange', text: 'APIキー未設定', state: 'idle' },
    ]);
    const lines = sourceLines(
      'auto',
      'https://relay.example',
      '',
      {
        adsbfi: { ok: false, lastTry: NOW, problem: 'blocked', retryAt: NOW + 30 * MIN },
        adsblol: { ok: true, lastTry: NOW - 3000, lastOk: NOW - 3000 },
      },
      NOW,
    );
    expect(lines.map((l) => l.state)).toEqual(['bad', 'ok']);
  });
});
