import type { ProviderHealth } from '../data/fetcher';
import { PROVIDERS, type LiveProviderId } from '../data/providers';
import { t } from '../i18n';
import { fmtWait } from '../i18n/format';
import type { SourceSetting } from '../types';

export interface SourceLine {
  id: LiveProviderId;
  label: string;
  text: string;
  state: 'ok' | 'bad' | 'idle';
}

/** Providers the current setting would use, in order (ADS-B Exchange only with a key in "auto"). */
export function providersShown(source: SourceSetting, adsbxKey: string): LiveProviderId[] {
  if (source !== 'auto') return [source];
  return adsbxKey.trim() ? ['adsbfi', 'adsblol', 'adsbx'] : ['adsbfi', 'adsblol'];
}

/** One provider's state in words, e.g. "今日の利用上限に達しました（13時間後に回復）". */
export function healthText(h: ProviderHealth | undefined, now: number): string {
  if (!h) return t('src.untried');
  if (h.ok) return t('src.ok', { t: fmtWait(now - (h.lastOk ?? now)) });
  const wait = h.retryAt !== undefined && h.retryAt > now ? fmtWait(h.retryAt - now) : null;
  switch (h.problem) {
    case 'quota':
      return t('src.quota', { t: wait ?? fmtWait(0) });
    case 'rate':
      return t('src.rate', { t: wait ?? fmtWait(0) });
    default: {
      const text =
        h.problem === 'blocked'
          ? t('src.blocked')
          : h.problem === 'auth'
            ? t('src.auth')
            : h.problem === 'http'
              ? t('src.http', { s: h.httpStatus ?? '?' })
              : h.problem === 'timeout'
                ? t('src.timeout')
                : h.problem === 'data'
                  ? t('src.data')
                  : t('src.network');
      return wait ? `${text} · ${t('src.retry', { t: wait })}` : text;
    }
  }
}

/** Status of every provider in use, for the settings sheet and the no-data card. */
export function sourceLines(
  source: SourceSetting,
  relayUrl: string,
  adsbxKey: string,
  health: Partial<Record<LiveProviderId, ProviderHealth>>,
  now: number,
): SourceLine[] {
  return providersShown(source, adsbxKey).map((id) => {
    const label = PROVIDERS[id].label;
    if (id === 'adsbx' && !adsbxKey.trim()) return { id, label, text: t('src.noKey'), state: 'idle' };
    if (id !== 'adsbx' && !relayUrl.trim()) return { id, label, text: t('src.noRelay'), state: 'bad' };
    const h = health[id];
    return { id, label, text: healthText(h, now), state: !h ? 'idle' : h.ok ? 'ok' : 'bad' };
  });
}
