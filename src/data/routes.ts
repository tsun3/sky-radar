import { haversine, initialBearing, signedDelta, toDeg, toRad, type LatLon } from '../geo/geo';
import { getLang } from '../i18n';
import type { Aircraft } from '../types';
import { splitCallsign } from './airlines';
import { airportByIcao } from './airportsJp';

/**
 * Departure and arrival airports by callsign, from Virtual Radar Server's
 * standing data (https://github.com/vradarserver/standing-data, CC0). Routes
 * are filed per callsign by volunteers, so they are an estimate: the leg the
 * aircraft flies is picked by its position and track, and nothing is shown
 * when no leg fits.
 */
export const STANDING_DATA = 'https://raw.githubusercontent.com/vradarserver/standing-data/main';

export interface RouteAirport {
  /** Code used by the route data (ICAO, else IATA). */
  code: string;
  icao?: string;
  iata?: string;
  ja: string;
  en: string;
  lat: number;
  lon: number;
}

export interface FlightRoute {
  from: RouteAirport;
  to: RouteAirport;
  /** Great-circle distance left to the arrival airport (m). */
  remainM: number;
}

/** Japanese names of airports abroad that flights from Japan often serve, by IATA code. */
const FOREIGN_JA: Readonly<Record<string, string>> = {
  ICN: 'ソウル仁川', GMP: 'ソウル金浦', PUS: '釜山', CJU: '済州', TAE: '大邱', CJJ: '清州', MWX: '務安',
  PEK: '北京首都', PKX: '北京大興', PVG: '上海浦東', SHA: '上海虹橋', CAN: '広州', SZX: '深圳', TAO: '青島',
  DLC: '大連', SHE: '瀋陽', HGH: '杭州', NKG: '南京', CTU: '成都双流', TFU: '成都天府', XMN: '厦門',
  TSN: '天津', WUH: '武漢', CKG: '重慶', XIY: '西安', NGB: '寧波', FOC: '福州', HRB: 'ハルビン', CGO: '鄭州',
  TPE: '台北桃園', TSA: '台北松山', KHH: '高雄', RMQ: '台中', HKG: '香港', MFM: 'マカオ',
  MNL: 'マニラ', CEB: 'セブ', CRK: 'クラーク', BKK: 'バンコク', DMK: 'バンコク・ドンムアン', HKT: 'プーケット',
  CNX: 'チェンマイ', SIN: 'シンガポール', KUL: 'クアラルンプール', BKI: 'コタキナバル', CGK: 'ジャカルタ',
  DPS: 'デンパサール', HAN: 'ハノイ', SGN: 'ホーチミン', DAD: 'ダナン', PNH: 'プノンペン', RGN: 'ヤンゴン',
  DEL: 'デリー', BOM: 'ムンバイ', BLR: 'ベンガルール', CMB: 'コロンボ', UBN: 'ウランバートル',
  VVO: 'ウラジオストク', UUS: 'ユジノサハリンスク', GUM: 'グアム', SPN: 'サイパン', ROR: 'パラオ',
  HNL: 'ホノルル', KOA: 'コナ', SYD: 'シドニー', MEL: 'メルボルン', BNE: 'ブリスベン', CNS: 'ケアンズ',
  PER: 'パース', DRW: 'ダーウィン', AKL: 'オークランド', NAN: 'ナンディ', NOU: 'ヌメア', PPT: 'パペーテ',
  LAX: 'ロサンゼルス', SFO: 'サンフランシスコ', SEA: 'シアトル', SAN: 'サンディエゴ', LAS: 'ラスベガス',
  PDX: 'ポートランド', DFW: 'ダラス', ORD: 'シカゴ', IAH: 'ヒューストン', ATL: 'アトランタ', DTW: 'デトロイト',
  MSP: 'ミネアポリス', JFK: 'ニューヨーク', EWR: 'ニューアーク', BOS: 'ボストン', IAD: 'ワシントン',
  ANC: 'アンカレッジ', CVG: 'シンシナティ', SDF: 'ルイビル', MEM: 'メンフィス', ONT: 'オンタリオ',
  YVR: 'バンクーバー', YYZ: 'トロント', YYC: 'カルガリー', YUL: 'モントリオール', MEX: 'メキシコシティ',
  LHR: 'ロンドン', CDG: 'パリ', FRA: 'フランクフルト', MUC: 'ミュンヘン', AMS: 'アムステルダム',
  HEL: 'ヘルシンキ', ZRH: 'チューリッヒ', VIE: 'ウィーン', FCO: 'ローマ', MXP: 'ミラノ', MAD: 'マドリード',
  CPH: 'コペンハーゲン', WAW: 'ワルシャワ', IST: 'イスタンブール', LUX: 'ルクセンブルク', LEJ: 'ライプツィヒ',
  DXB: 'ドバイ', DWC: 'ドバイ・ワールドセントラル', DOH: 'ドーハ', AUH: 'アブダビ', TLV: 'テルアビブ',
};

interface AirportRec {
  icao?: string;
  iata?: string;
  name: string;
  lat: number;
  lon: number;
}

/** One CSV line, with double-quoted fields ("a, b" and "" for a quote). */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function csvRows(text: string): string[][] {
  return text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .slice(1)
    .filter((l) => l.trim() !== '')
    .map(parseCsvLine);
}

/** Callsign as the route data stores it: leading zeros of the number dropped (JAL0915 → JAL915). */
export function routeCallsign(flight: string | undefined): string | null {
  const s = splitCallsign(flight);
  if (!s) return null;
  let n = s.number.replace(/^0+/, '');
  if (!/^\d/.test(n)) n = `0${n}`;
  return `${s.code}${n}`;
}

/** Routes file: callsign → airport codes in the order flown. */
export function parseRoutes(text: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of csvRows(text)) {
    const call = r[0]?.trim();
    const codes = r[4]?.trim();
    if (call && codes) m.set(call, codes.split('-').filter(Boolean));
  }
  return m;
}

/** Airports file: code → airport. */
export function parseAirports(text: string): Map<string, AirportRec> {
  const m = new Map<string, AirportRec>();
  for (const r of csvRows(text)) {
    const [code, name, icao, iata, , , lat, lon] = r;
    const la = Number(lat);
    const lo = Number(lon);
    if (!code || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
    m.set(code, { ...(icao ? { icao } : {}), ...(iata ? { iata } : {}), name: name ?? code, lat: la, lon: lo });
  }
  return m;
}

/** "Incheon International Airport" → "Incheon". */
function shortEnglish(name: string): string {
  return name.replace(/\s+(International\s+)?(Airport|Airfield|Air Base|Aerodrome)$/i, '').trim() || name;
}

function fromJapan(code: string): RouteAirport | null {
  const a = airportByIcao(code);
  if (!a) return null;
  return { code, icao: a.icao, ...(a.iata ? { iata: a.iata } : {}), ja: a.ja, en: a.en, lat: a.lat, lon: a.lon };
}

function fromRecord(code: string, r: AirportRec): RouteAirport {
  const en = shortEnglish(r.name);
  return {
    code,
    ...(r.icao ? { icao: r.icao } : {}),
    ...(r.iata ? { iata: r.iata } : {}),
    ja: (r.iata && FOREIGN_JA[r.iata]) || en,
    en,
    lat: r.lat,
    lon: r.lon,
  };
}

/** A route between two airports of the built-in table, without the leg check (sample data). */
export function fixedRoute(from: string, to: string, lat: number, lon: number): FlightRoute | null {
  const a = fromJapan(from);
  const b = fromJapan(to);
  if (!a || !b) return null;
  return { from: a, to: b, remainM: haversine(lat, lon, b.lat, b.lon) };
}

/** Airport name in the UI language. */
export function routeAirportName(a: RouteAirport): string {
  return getLang() === 'ja' ? a.ja : a.en;
}

/** Code shown with the name: IATA, else ICAO. */
export function routeAirportCode(a: RouteAirport): string {
  return a.iata ?? a.icao ?? a.code;
}

/** Largest detour (m) from a leg for the aircraft to still be on it: 80 km, or a quarter of a long leg. */
function detourLimit(legM: number): number {
  return Math.max(80_000, legM * 0.25);
}

/**
 * Index of the leg (points[i] → points[i + 1]) an aircraft at `pos` is flying,
 * or null. A leg fits when going through the aircraft adds little to its
 * length; an airborne aircraft must also head roughly towards the leg's end.
 * The best fitting leg wins.
 */
export function pickLeg(points: readonly LatLon[], pos: LatLon, trackDeg: number | undefined, onGround: boolean): number | null {
  let best: number | null = null;
  let bestDetour = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const leg = haversine(a.lat, a.lon, b.lat, b.lon);
    if (leg < 1000) continue;
    const toB = haversine(pos.lat, pos.lon, b.lat, b.lon);
    const detour = haversine(a.lat, a.lon, pos.lat, pos.lon) + toB - leg;
    if (detour > detourLimit(leg)) continue;
    if (!onGround && trackDeg !== undefined && toB > 40_000) {
      const off = Math.abs(signedDelta(trackDeg, initialBearing(pos.lat, pos.lon, b.lat, b.lon)));
      if (off > 100) continue;
    }
    if (detour < bestDetour) {
      bestDetour = detour;
      best = i;
    }
  }
  return best;
}

/** Points along the great circle from a to b, about every `stepM` (for drawing a route). */
export function greatCircle(a: LatLon, b: LatLon, stepM = 50_000): Array<[lon: number, lat: number]> {
  const d = haversine(a.lat, a.lon, b.lat, b.lon);
  const n = Math.max(1, Math.ceil(d / stepM));
  const φ1 = toRad(a.lat);
  const λ1 = toRad(a.lon);
  const φ2 = toRad(b.lat);
  const λ2 = toRad(b.lon);
  const δ = d / 6371008.8;
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    if (δ < 1e-9) {
      out.push([a.lon, a.lat]);
      continue;
    }
    const A = Math.sin((1 - f) * δ) / Math.sin(δ);
    const B = Math.sin(f * δ) / Math.sin(δ);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    out.push([toDeg(Math.atan2(y, x)), toDeg(Math.atan2(z, Math.hypot(x, y)))]);
  }
  // Keep longitudes continuous across the antimeridian, as MapLibre draws them.
  for (let i = 1; i < out.length; i++) {
    while (out[i][0] - out[i - 1][0] > 180) out[i][0] -= 360;
    while (out[i][0] - out[i - 1][0] < -180) out[i][0] += 360;
  }
  return out;
}

type Slot<T> = { state: 'loading' } | { state: 'ok'; value: T } | { state: 'failed'; at: number };

/** Wait this long before asking again for a file that could not be fetched (missing files are not asked again). */
const RETRY_MS = 10 * 60_000;

/**
 * Route and airport files fetched on demand (one per airline, one per
 * two-letter airport prefix) and kept for the session.
 */
export class RouteStore {
  private readonly routes = new Map<string, Slot<Map<string, string[]>>>();
  private readonly airports = new Map<string, Slot<Map<string, AirportRec>>>();

  constructor(
    private readonly onLoad: () => void = () => {},
    private readonly base: string = STANDING_DATA,
    private readonly fetchFn: (url: string) => Promise<Response> = (url) => fetch(url),
  ) {}

  private load<T>(cache: Map<string, Slot<T>>, key: string, url: string, parse: (text: string) => T): Slot<T> {
    const slot = cache.get(key);
    if (slot && (slot.state !== 'failed' || Date.now() - slot.at < RETRY_MS)) return slot;
    const loading: Slot<T> = { state: 'loading' };
    cache.set(key, loading);
    Promise.resolve()
      .then(() => this.fetchFn(url))
      .then(async (res) => {
        if (res.status === 404) return new Map() as T;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return parse(await res.text());
      })
      .then(
        (value) => cache.set(key, { state: 'ok', value }),
        () => cache.set(key, { state: 'failed', at: Date.now() }),
      )
      .finally(() => this.onLoad());
    return loading;
  }

  /** Airport codes of a callsign's route: undefined while loading, null when there is none. */
  codesFor(flight: string | undefined): string[] | null | undefined {
    const call = routeCallsign(flight);
    if (!call) return null;
    const code = call.slice(0, 3);
    const slot = this.load(this.routes, code, `${this.base}/routes/schema-01/${code[0]}/${code}-all.csv`, parseRoutes);
    if (slot.state === 'loading') return undefined;
    if (slot.state === 'failed') return null;
    return slot.value.get(call) ?? null;
  }

  /** Airport by route code: Japanese ones from the built-in table, others fetched. Undefined while loading. */
  airport(code: string): RouteAirport | null | undefined {
    const jp = fromJapan(code);
    if (jp) return jp;
    if (!/^[A-Z0-9]{3,4}$/.test(code)) return null;
    const key = code.slice(0, 2);
    const slot = this.load(this.airports, key, `${this.base}/airports/schema-01/${code[0]}/${key}.csv`, parseAirports);
    if (slot.state === 'loading') return undefined;
    if (slot.state === 'failed') return null;
    const rec = slot.value.get(code);
    return rec ? fromRecord(code, rec) : null;
  }

  /** Route of an aircraft at (lat, lon): the leg it is believed to fly, or null (also while loading). */
  routeFor(a: Aircraft, lat: number, lon: number): FlightRoute | null {
    const codes = this.codesFor(a.flight);
    if (!codes || codes.length < 2) return null;
    const pts: RouteAirport[] = [];
    let waiting = false;
    for (const c of codes) {
      const ap = this.airport(c);
      if (ap === undefined) waiting = true;
      else if (ap === null) return null;
      else pts.push(ap);
    }
    if (waiting) return null;
    const leg = pickLeg(pts, { lat, lon }, a.trackDeg ?? a.trueHeadingDeg, a.onGround);
    if (leg === null) return null;
    const to = pts[leg + 1];
    return { from: pts[leg], to, remainM: haversine(lat, lon, to.lat, to.lon) };
  }
}
