import type { ProviderHealth, ProviderProblem } from '../data/fetcher';
import { PROVIDERS, type LiveProviderId } from '../data/providers';
import { t, type MsgKey } from '../i18n';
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

const PROBLEM_KEY: Record<ProviderProblem, MsgKey> = {
  blocked: 'src.blocked',
  quota: 'src.quota',
  rate: 'src.rate',
  auth: 'src.auth',
  http: 'src.http',
  timeout: 'src.timeout',
  network: 'src.network',
  data: 'src.data',
};

/** One provider's state in words, e.g. "今日の利用上限に達しました · 9分後に再試行". */
export function healthText(h: ProviderHealth | undefined, now: number): string {
  if (!h) return t('src.untried');
  if (h.ok) return t('src.ok', { t: fmtWait(now - (h.lastOk ?? now)) });
  const text = t(PROBLEM_KEY[h.problem ?? 'network'], { s: h.httpStatus ?? '?' });
  return h.retryAt !== undefined && h.retryAt > now ? `${text} · ${t('src.retry', { t: fmtWait(h.retryAt - now) })}` : text;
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
