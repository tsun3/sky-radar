import { normDeg } from '../geo/geo';
import { en, enCardinals, enDirs16 } from './en';
import { ja, jaCardinals, jaDirs16 } from './ja';

export type Lang = 'ja' | 'en';
export type MsgKey = keyof typeof ja;

interface Pack {
  strings: Record<MsgKey, string>;
  dirs16: readonly string[];
  cardinals: readonly string[];
  locale: string;
}

const PACKS: Record<Lang, Pack> = {
  ja: { strings: ja, dirs16: jaDirs16, cardinals: jaCardinals, locale: 'ja-JP' },
  en: { strings: en, dirs16: enDirs16, cardinals: enCardinals, locale: 'en-US' },
};

export function detectLang(): Lang {
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const l of langs) {
    if (!l) continue;
    if (l.toLowerCase().startsWith('ja')) return 'ja';
    if (l.toLowerCase().startsWith('en')) return 'en';
  }
  return 'en';
}

let current: Lang = 'ja';
const listeners = new Set<(lang: Lang) => void>();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title = t('app.title');
  }
  for (const fn of listeners) fn(lang);
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function locale(): string {
  return PACKS[current].locale;
}

/** Translate a key, replacing {name} placeholders. */
export function t(key: MsgKey, vars?: Record<string, string | number>): string {
  let s = PACKS[current].strings[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

/** 16-point compass name for a bearing. */
export function compass16(deg: number): string {
  const i = Math.round(normDeg(deg) / 22.5) % 16;
  return PACKS[current].dirs16[i];
}

export function cardinals(): readonly string[] {
  return PACKS[current].cardinals;
}
