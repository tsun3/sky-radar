import { destination, KT_TO_MS, normDeg } from '../geo/geo';
import type { Aircraft } from '../types';
import { parseFeed, type FeedSnapshot } from './normalize';
import { fixedRoute, type FlightRoute } from './routes';

/**
 * Synthetic traffic around the observer for demo mode. Every record is a
 * readsb-style object, so it goes through the same parser as live data.
 */

interface Base {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  desc?: string;
  category?: string;
  dbFlags?: number;
  squawk?: string;
  emergency?: string;
  type?: string;
  /** Altitude (ft) at the start of each loop; 'ground' for taxiing aircraft. */
  alt: number | 'ground';
  /** Vertical rate (ft/min). */
  vr?: number;
  gs: number;
}

interface LineDef extends Base {
  kind: 'line';
  /** Start point relative to the observer. */
  startBrg: number;
  startKm: number;
  track: number;
  /** Loop length (km); the aircraft restarts after flying this far. */
  loopKm: number;
}

interface OrbitDef extends Base {
  kind: 'orbit';
  centerBrg: number;
  centerKm: number;
  radiusKm: number;
}

type DemoDef = LineDef | OrbitDef;

const FIXED: DemoDef[] = [
  { kind: 'line', hex: '86e4a1', flight: 'JAL915', r: 'JA861J', t: 'B789', desc: 'BOEING 787-9 Dreamliner', category: 'A5', alt: 37000, gs: 470, startBrg: 230, startKm: 55, track: 47, loopKm: 110 },
  { kind: 'line', hex: '84c2f0', flight: 'ANA208', r: 'JA791A', t: 'B77W', desc: 'BOEING 777-300ER', category: 'A5', alt: 31000, gs: 450, startBrg: 15, startKm: 65, track: 203, loopKm: 130 },
  { kind: 'line', hex: '8478d2', flight: 'SKY711', r: 'JA73NR', t: 'B738', desc: 'BOEING 737-800', category: 'A3', alt: 9000, vr: -1100, gs: 270, startBrg: 300, startKm: 24, track: 118, loopKm: 46 },
  { kind: 'line', hex: '85d0e3', flight: 'APJ312', r: 'JA820P', t: 'A320', desc: 'AIRBUS A-320', category: 'A3', alt: 5200, vr: -800, gs: 210, startBrg: 95, startKm: 16, track: 262, loopKm: 32 },
  { kind: 'line', hex: '780a3b', flight: 'CPA521', r: 'B-LXA', t: 'A35K', desc: 'AIRBUS A-350-1000', category: 'A5', alt: 39000, gs: 490, startBrg: 165, startKm: 85, track: 352, loopKm: 170 },
  { kind: 'line', hex: '71be12', flight: 'KAL703', r: 'HL7720', t: 'A333', desc: 'AIRBUS A-330-300', category: 'A5', alt: 35000, gs: 460, startBrg: 268, startKm: 110, track: 84, loopKm: 220 },
  { kind: 'line', hex: 'a8f2c4', flight: 'UAL837', r: 'N29961', t: 'B789', desc: 'BOEING 787-9 Dreamliner', category: 'A5', alt: 41000, gs: 505, startBrg: 58, startKm: 140, track: 247, loopKm: 280 },
  { kind: 'line', hex: '86d1a7', flight: 'JJP7', r: 'JA25JJ', t: 'A21N', desc: 'AIRBUS A-321neo', category: 'A3', alt: 7000, vr: 1800, gs: 290, startBrg: 160, startKm: 6, track: 330, loopKm: 60 },
  // Helicopters
  { kind: 'orbit', hex: '8500c1', r: 'JA02DH', t: 'EC35', desc: 'EUROCOPTER EC-135', category: 'A7', alt: 1000, gs: 85, centerBrg: 40, centerKm: 2.6, radiusKm: 1.1 },
  { kind: 'line', hex: '8501d4', flight: 'MH966', r: 'JA966A', t: 'AS65', desc: 'AEROSPATIALE AS-365 Dauphin', category: 'A7', alt: 1500, gs: 120, startBrg: 195, startKm: 12, track: 18, loopKm: 24 },
  // Public: coast guard, police (警視庁) and an air ambulance (ドクターヘリ)
  { kind: 'line', hex: '867bee', flight: 'JA722A', r: 'JA722A', t: 'DH8C', desc: 'DE HAVILLAND DHC-8-300', category: 'A2', alt: 3000, gs: 200, startBrg: 115, startKm: 30, track: 225, loopKm: 60 },
  { kind: 'orbit', hex: '845fc5', r: 'JA11MP', t: 'EC55', desc: 'EUROCOPTER EC-155', category: 'A7', alt: 1500, gs: 90, centerBrg: 340, centerKm: 12, radiusKm: 2.4 },
  { kind: 'line', hex: '863aec', r: 'JA6908', t: 'EXPL', desc: 'MD HELICOPTERS MD-900 Explorer', category: 'A7', alt: 1300, gs: 120, startBrg: 62, startKm: 26, track: 235, loopKm: 52 },
  // Military
  { kind: 'line', hex: '87c40c', r: '91701', t: 'V22', desc: 'BELL-BOEING V-22 Osprey', dbFlags: 1, alt: 4500, gs: 240, startBrg: 215, startKm: 38, track: 35, loopKm: 76 },
  { kind: 'line', hex: '87c31d', r: '9906', t: 'US2', desc: 'SHINMAYWA US-2', category: 'A4', dbFlags: 1, alt: 6000, gs: 250, startBrg: 175, startKm: 44, track: 5, loopKm: 88 },
  { kind: 'line', hex: 'ae1462', flight: 'RCH851', r: '08-8604', t: 'C30J', desc: 'LOCKHEED MARTIN C-130J', category: 'A4', dbFlags: 1, alt: 8000, gs: 280, startBrg: 352, startKm: 28, track: 172, loopKm: 56 },
  { kind: 'orbit', hex: 'ae2f31', flight: 'VV60', r: '18-6610', t: 'H60', desc: 'SIKORSKY UH-60 Black Hawk', category: 'A7', dbFlags: 1, alt: 1200, gs: 110, centerBrg: 250, centerKm: 6, radiusKm: 2.2 },
  { kind: 'line', hex: '87c0f5', flight: 'EAGLE01', r: '52-8850', t: 'F15', desc: 'BOEING F-15 Eagle', category: 'A6', dbFlags: 1, alt: 22000, gs: 520, startBrg: 120, startKm: 48, track: 300, loopKm: 96 },
  // Low general aviation
  { kind: 'line', hex: '8521f0', flight: 'JA4123', r: 'JA4123', t: 'C172', desc: 'CESSNA 172 Skyhawk', category: 'A1', alt: 1800, gs: 95, startBrg: 78, startKm: 8, track: 300, loopKm: 16 },
  // Regional turboprop
  { kind: 'line', hex: '84a3d6', flight: 'JAC3741', r: 'JA06JC', t: 'AT76', desc: 'ATR 72-600', category: 'A2', alt: 13000, vr: -700, gs: 250, startBrg: 320, startKm: 42, track: 128, loopKm: 84 },
  // Neither type nor category known: drawn with the "unknown" symbol
  { kind: 'line', hex: '85f3c2', alt: 4300, gs: 135, startBrg: 30, startKm: 18, track: 250, loopKm: 36 },
  // Emergency
  { kind: 'line', hex: '8463b2', flight: 'ADO53', r: 'JA01HD', t: 'B763', desc: 'BOEING 767-300', category: 'A5', squawk: '7700', emergency: 'general', alt: 11000, vr: -1500, gs: 260, startBrg: 208, startKm: 34, track: 32, loopKm: 60 },
  // MLAT position
  { kind: 'line', hex: '8522aa', flight: 'JA21PC', r: 'JA21PC', t: 'PC12', desc: 'PILATUS PC-12', category: 'A1', type: 'mlat', alt: 14000, gs: 230, startBrg: 138, startKm: 20, track: 322, loopKm: 40 },
  // Taxiing
  { kind: 'line', hex: '84f001', flight: 'SKY102', r: 'JA737L', t: 'B738', desc: 'BOEING 737-800', category: 'A3', alt: 'ground', gs: 12, startBrg: 150, startKm: 9, track: 340, loopKm: 1.5 },
];

/** Routes of the sample flights (ICAO codes of Japanese airports). */
const DEMO_ROUTES: Readonly<Record<string, readonly [string, string]>> = {
  JAL915: ['RJTT', 'ROAH'],
  ANA208: ['RJCC', 'RJTT'],
  SKY711: ['RJFF', 'RJTT'],
  APJ312: ['RJBB', 'RJCC'],
  JJP7: ['RJAA', 'RJFF'],
  JAC3741: ['RJFK', 'RJKA'],
  ADO53: ['RJCC', 'RJTT'],
  SKY102: ['RJTT', 'RJCC'],
};

/** Route of a sample flight: the sample aircraft fly near the observer, so there is no leg check. */
export function demoRoute(a: Aircraft, lat: number, lon: number): FlightRoute | null {
  const r = a.flight ? DEMO_ROUTES[a.flight] : undefined;
  return r ? fixedRoute(r[0], r[1], lat, lon) : null;
}

/** Deterministic pseudo-random generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AIRLINES = ['JAL', 'ANA', 'SKY', 'ADO', 'SNJ', 'JJP', 'APJ', 'CPA', 'KAL', 'EVA', 'CAL', 'DAL', 'UAL', 'SIA', 'THA', 'QFA'];
const TYPES: Array<[string, string, string]> = [
  ['B788', 'BOEING 787-8 Dreamliner', 'A5'],
  ['B38M', 'BOEING 737 MAX 8', 'A3'],
  ['A20N', 'AIRBUS A-320neo', 'A3'],
  ['A359', 'AIRBUS A-350-900', 'A5'],
  ['B763', 'BOEING 767-300', 'A5'],
  ['E190', 'EMBRAER ERJ-190', 'A3'],
  ['DH8D', 'DE HAVILLAND DHC-8-400', 'A2'],
];

interface FleetOptions {
  count: number;
  seed: number;
  /** Start distance from the observer (km). */
  minKm: number;
  maxKm: number;
  /** Altitude range (ft). */
  minAlt: number;
  maxAlt: number;
  /** First ICAO address, for numbered addresses that cannot clash (load test). */
  hexBase?: number;
}

function randomFleet(o: FleetOptions): DemoDef[] {
  const r = rng(o.seed);
  const out: DemoDef[] = [];
  for (let i = 0; i < o.count; i++) {
    const [t, desc, category] = TYPES[Math.floor(r() * TYPES.length)];
    const startKm = o.minKm + r() * (o.maxKm - o.minKm);
    const startBrg = r() * 360;
    out.push({
      kind: 'line',
      hex: (o.hexBase !== undefined ? o.hexBase + i : 0x840000 + Math.floor(r() * 0xffff)).toString(16),
      flight: `${AIRLINES[Math.floor(r() * AIRLINES.length)]}${100 + Math.floor(r() * 899)}`,
      r: `JA${String(100 + Math.floor(r() * 899))}${String.fromCharCode(65 + Math.floor(r() * 26))}`,
      t,
      desc,
      category,
      alt: o.minAlt + Math.round((r() * (o.maxAlt - o.minAlt)) / 1000) * 1000,
      gs: 380 + Math.round(r() * 120),
      startBrg,
      startKm,
      track: normDeg(startBrg + 180 + (r() - 0.5) * 70),
      loopKm: startKm * 2,
    });
  }
  return out;
}

const ALL: DemoDef[] = [...FIXED, ...randomFleet({ count: 22, seed: 20261207, minKm: 60, maxKm: 200, minAlt: 18_000, maxAlt: 40_000 })];
/** Most extra aircraft a load test may ask for. */
export const MAX_STRESS = 5000;
/** Offset so the scene does not start with every aircraft at its start point. */
const T0 = 150;

function record(def: DemoDef, lat0: number, lon0: number, tSec: number, idx: number): Record<string, unknown> {
  let lat: number;
  let lon: number;
  let track: number;
  let loopT = tSec;
  if (def.kind === 'line') {
    const start = destination(lat0, lon0, def.startBrg, def.startKm * 1000);
    const loopSec = (def.loopKm * 1000) / (def.gs * KT_TO_MS);
    loopT = tSec % loopSec;
    const p = destination(start.lat, start.lon, def.track, def.gs * KT_TO_MS * loopT);
    lat = p.lat;
    lon = p.lon;
    track = def.track;
  } else {
    const c = destination(lat0, lon0, def.centerBrg, def.centerKm * 1000);
    const omega = (def.gs * KT_TO_MS) / (def.radiusKm * 1000); // rad/s
    const ang = normDeg(idx * 37 + (omega * tSec * 180) / Math.PI);
    const p = destination(c.lat, c.lon, ang, def.radiusKm * 1000);
    lat = p.lat;
    lon = p.lon;
    track = normDeg(ang + 90);
  }
  const alt =
    def.alt === 'ground' ? 'ground' : Math.max(600, Math.round(def.alt + ((def.vr ?? 0) * loopT) / 60));
  const rec: Record<string, unknown> = {
    hex: def.hex,
    type: def.type ?? 'adsb_icao',
    flight: def.flight,
    r: def.r,
    t: def.t,
    desc: def.desc,
    category: def.category,
    dbFlags: def.dbFlags ?? 0,
    lat,
    lon,
    alt_baro: alt,
    gs: def.gs,
    track,
    baro_rate: def.alt === 'ground' ? 0 : (def.vr ?? 0),
    squawk: def.squawk ?? String(1000 + ((idx * 2711) % 6000)).padStart(4, '0'),
    emergency: def.emergency ?? 'none',
    seen_pos: 0.4,
    seen: 0.2,
    rssi: -6 - ((idx * 7) % 20),
  };
  if (typeof alt === 'number') rec.alt_geom = alt + 125;
  return rec;
}

export class DemoTraffic {
  private readonly start = Date.now();
  private defs: DemoDef[] = ALL;

  /** Add `count` random aircraft within 400 km, to try the map with a busy sky (?demo=1&stress=1500). */
  setStress(count: number): void {
    const n = Math.max(0, Math.min(MAX_STRESS, Math.round(count)));
    this.defs = n ? [...ALL, ...randomFleet({ count: n, seed: 7, minKm: 5, maxKm: 400, minAlt: 1_000, maxAlt: 41_000, hexBase: 0x900000 })] : ALL;
  }

  snapshot(lat0: number, lon0: number, now: number = Date.now()): FeedSnapshot {
    const tSec = T0 + (now - this.start) / 1000;
    const ac = this.defs.map((d, i) => record(d, lat0, lon0, tSec, i));
    return parseFeed({ now, ac }, now);
  }
}
