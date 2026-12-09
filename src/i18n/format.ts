import { FT_TO_M, KT_TO_MS, NM_TO_M } from '../geo/geo';
import { getLang, locale, t, type Lang } from './index';

export type AltUnit = 'm' | 'ft';
export type SpeedUnit = 'kmh' | 'kt';
export type DistUnit = 'km' | 'nm';

export interface Units {
  alt: AltUnit;
  speed: SpeedUnit;
  dist: DistUnit;
}

export const UNIT_LABEL: Record<AltUnit | SpeedUnit | DistUnit, string> = {
  m: 'm',
  ft: 'ft',
  kmh: 'km/h',
  kt: 'kt',
  km: 'km',
  nm: 'nm',
};

/** Defaults follow the language: ja = m, km/h, km / en = ft, kt, nm. */
export function defaultUnits(lang: Lang): Units {
  return lang === 'ja' ? { alt: 'm', speed: 'kmh', dist: 'km' } : { alt: 'ft', speed: 'kt', dist: 'nm' };
}

let override: Partial<Units> = {};

/** Units chosen independently of the language (settings UI arrives in phase 2). */
export function setUnitOverride(u: Partial<Units>): void {
  override = { ...u };
}

export function units(): Units {
  return { ...defaultUnits(getLang()), ...override };
}

/** Metres per display unit of distance. */
export function distUnitM(u: DistUnit = units().dist): number {
  return u === 'km' ? 1000 : NM_TO_M;
}

const nfCache = new Map<string, Intl.NumberFormat>();

export function fmtNum(v: number, maxFrac = 0, minFrac = 0): string {
  const key = `${locale()}|${minFrac}|${maxFrac}`;
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale(), { maximumFractionDigits: maxFrac, minimumFractionDigits: minFrac });
    nfCache.set(key, f);
  }
  // Avoid "-0"
  const out = f.format(Object.is(v, -0) ? 0 : v);
  return out === '-0' ? '0' : out;
}

/** Altitude in the display unit (number). */
export function altInUnit(ft: number): number {
  return units().alt === 'm' ? ft * FT_TO_M : ft;
}

export function fmtAlt(ft: number | undefined, withUnit = true): string {
  if (ft === undefined) return '—';
  const u = units().alt;
  const v = u === 'm' ? Math.round((ft * FT_TO_M) / 10) * 10 : Math.round(ft / 25) * 25;
  return withUnit ? `${fmtNum(v)} ${UNIT_LABEL[u]}` : fmtNum(v);
}

/** Field elevation, unrounded: "35 ft", "11 m". */
export function fmtElev(ft: number): string {
  const u = units().alt;
  const v = u === 'm' ? Math.round(ft * FT_TO_M) : Math.round(ft);
  return `${fmtNum(v)} ${UNIT_LABEL[u]}`;
}

/** Compact altitude for radar tags, e.g. "3250m" / "10650ft". */
export function fmtAltTag(ft: number): string {
  const u = units().alt;
  const v = u === 'm' ? Math.round((ft * FT_TO_M) / 10) * 10 : Math.round(ft / 25) * 25;
  return `${v}${UNIT_LABEL[u]}`;
}

export function fmtSpeed(kt: number | undefined, withUnit = true): string {
  if (kt === undefined) return '—';
  const u = units().speed;
  const v = u === 'kmh' ? kt * KT_TO_MS * 3.6 : kt;
  return withUnit ? `${fmtNum(Math.round(v))} ${UNIT_LABEL[u]}` : fmtNum(Math.round(v));
}

export function fmtSpeedTag(kt: number): string {
  const u = units().speed;
  const v = u === 'kmh' ? kt * KT_TO_MS * 3.6 : kt;
  return `${Math.round(v)}${UNIT_LABEL[u]}`;
}

/** Distance with sensible precision: 0.85 km, 5.2 km, 52 km. */
export function fmtDist(m: number, withUnit = true): string {
  const u = units().dist;
  const v = m / distUnitM(u);
  const digits = v < 1 ? 2 : v < 10 ? 1 : 0;
  const s = fmtNum(v, digits, digits);
  return withUnit ? `${s} ${UNIT_LABEL[u]}` : s;
}

/** Range / ring label: integers without decimals, small values with as many as needed. */
export function fmtRange(m: number): string {
  const u = units().dist;
  const v = m / distUnitM(u);
  // Ring distances are 1-2-5 multiples: keep "1.5" and "0.25" exact, whole numbers plain.
  const whole = Math.abs(v - Math.round(v)) < 1e-6;
  const digits = whole || v >= 100 ? 0 : v >= 1 ? 1 : 2;
  return `${fmtNum(v, digits)} ${UNIT_LABEL[u]}`;
}

/** A free (pinch-zoomed) range in display units: "37", "4.6", "0.54". */
export function fmtRangeValue(v: number): string {
  if (v >= 10) return fmtNum(Math.round(v));
  return fmtNum(v, v >= 1 ? 1 : 2);
}

/** Vertical rate: m/s (1 decimal) for metric altitude, ft/min otherwise. */
export function fmtVRate(fpm: number | undefined): string {
  if (fpm === undefined) return '—';
  if (units().alt === 'm') {
    const ms = (fpm * FT_TO_M) / 60;
    return `${fmtNum(Math.abs(ms), 1, 1)} m/s`;
  }
  return `${fmtNum(Math.abs(Math.round(fpm / 50) * 50))} ft/min`;
}

export function fmtDeg(deg: number, pad = true): string {
  const d = Math.round(deg) % 360;
  return `${pad ? String(d).padStart(3, '0') : String(d)}°`;
}

export function fmtAngle(deg: number, digits = 1): string {
  return `${fmtNum(deg, digits, digits)}°`;
}

/** Seconds → "45秒" / "2分05秒" (ja), "45 s" / "2 min 05 s" (en). */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 100) return getLang() === 'ja' ? `${s}${t('unit.s')}` : `${s} ${t('unit.s')}`;
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, '0');
  return getLang() === 'ja' ? `${m}${t('unit.min')}${r}${t('unit.s')}` : `${m} ${t('unit.min')} ${r} ${t('unit.s')}`;
}

/** A wait or an age, coarse: "40秒", "12分", "13時間" / "40 s", "12 min", "13 h" (rounded up). */
export function fmtWait(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  const [n, unit] = s < 60 ? [s, t('unit.s')] : s < 3600 ? [Math.ceil(s / 60), t('unit.min')] : [Math.ceil(s / 3600), t('unit.h')];
  return getLang() === 'ja' ? `${n}${unit}` : `${n} ${unit}`;
}

export function fmtCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${ns} ${Math.abs(lon).toFixed(4)}°${ew}`;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

export function fmtClock(ms: number): string {
  const key = locale();
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(key, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    dtfCache.set(key, f);
  }
  return f.format(ms);
}
