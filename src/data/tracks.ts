import { destination, KT_TO_MS, type LatLon } from '../geo/geo';
import type { Aircraft } from '../types';
import { isSurfaceObject } from './classify';
import type { FeedSnapshot } from './normalize';

export interface TrackPoint {
  t: number;
  lat: number;
  lon: number;
  altFt?: number;
}

export interface Track {
  hex: string;
  /** Latest report. */
  ac: Aircraft;
  /** Reported positions, oldest first, kept for HISTORY_MS (used for trails, graphs and replay). */
  points: TrackPoint[];
  firstSeen: number;
  lastIngest: number;
  /** False once the aircraft has dropped out of the feed; history is still kept. */
  active: boolean;
  /** Smoothing offset added to the extrapolated position, decaying to zero after an update. */
  offLat: number;
  offLon: number;
  offAt: number;
}

/** How long position history is kept in memory (15 min, for replay in a later phase). */
export const HISTORY_MS = 15 * 60_000;
/** An aircraft missing from the feed for this long is hidden. */
const INACTIVE_AFTER_MS = 25_000;
/** Duration over which a position correction is blended in. */
const SMOOTH_MS = 900;
/** Dead reckoning stops after this many seconds without a new position. */
const MAX_EXTRAPOLATE_S = 25;

/** Position by dead reckoning along the reported track at the reported ground speed. */
export function extrapolate(ac: Aircraft, t: number): LatLon {
  if (ac.gsKt === undefined || ac.trackDeg === undefined || ac.gsKt < 1) return { lat: ac.lat, lon: ac.lon };
  const dt = Math.min(MAX_EXTRAPOLATE_S, Math.max(0, (t - ac.posTime) / 1000));
  if (dt === 0) return { lat: ac.lat, lon: ac.lon };
  return destination(ac.lat, ac.lon, ac.trackDeg, ac.gsKt * KT_TO_MS * dt);
}

export class TrackStore {
  readonly tracks = new Map<string, Track>();
  /** Incremented on every ingest. */
  version = 0;
  private activeList: Track[] = [];

  /**
   * Add a snapshot. A `partial` one (a lookup of single aircraft) updates only
   * the aircraft in it: the others are not taken as gone from the feed.
   */
  ingest(snap: FeedSnapshot, now: number = Date.now(), partial = false): void {
    const seen = new Set<string>();
    for (const ac of snap.aircraft) {
      if (isSurfaceObject(ac)) continue;
      seen.add(ac.hex);
      let tr = this.tracks.get(ac.hex);
      if (!tr) {
        tr = { hex: ac.hex, ac, points: [], firstSeen: now, lastIngest: now, active: true, offLat: 0, offLon: 0, offAt: 0 };
        this.tracks.set(ac.hex, tr);
        addPoint(tr, ac);
        continue;
      }
      const before = tr.active ? this.positionAt(tr, now) : null;
      tr.ac = ac;
      addPoint(tr, ac);
      tr.lastIngest = now;
      tr.active = true;
      tr.offLat = 0;
      tr.offLon = 0;
      tr.offAt = 0;
      if (before) {
        const after = extrapolate(ac, now);
        const dLat = before.lat - after.lat;
        const dLon = before.lon - after.lon;
        // Blend small corrections (< ~3 km) smoothly; jump for larger ones.
        if (Math.abs(dLat) < 0.03 && Math.abs(dLon) < 0.03) {
          tr.offLat = dLat;
          tr.offLon = dLon;
          tr.offAt = now;
        }
      }
    }

    const cutoff = now - HISTORY_MS;
    for (const tr of this.tracks.values()) {
      if (!partial && tr.active && !seen.has(tr.hex) && now - tr.lastIngest > INACTIVE_AFTER_MS) tr.active = false;
      let i = 0;
      while (i < tr.points.length && tr.points[i].t < cutoff) i++;
      if (i > 0) tr.points.splice(0, i);
      if (!tr.active && (tr.points.length === 0 || now - tr.lastIngest > HISTORY_MS)) this.tracks.delete(tr.hex);
    }
    this.activeList = [...this.tracks.values()].filter((t) => t.active);
    this.version++;
  }

  /** Aircraft currently in the feed. */
  active(): readonly Track[] {
    return this.activeList;
  }

  get(hex: string): Track | undefined {
    return this.tracks.get(hex);
  }

  clear(): void {
    this.tracks.clear();
    this.activeList = [];
    this.version++;
  }

  /** Display position at time t: dead reckoning plus a decaying smoothing offset. */
  positionAt(tr: Track, t: number): LatLon {
    const p = extrapolate(tr.ac, t);
    if (tr.offAt) {
      const k = 1 - (t - tr.offAt) / SMOOTH_MS;
      if (k > 0) {
        const e = k * k;
        return { lat: p.lat + tr.offLat * e, lon: p.lon + tr.offLon * e };
      }
    }
    return p;
  }
}

function addPoint(tr: Track, ac: Aircraft): void {
  const last = tr.points[tr.points.length - 1];
  if (last && ac.posTime <= last.t + 500) return; // same position report
  tr.points.push({ t: ac.posTime, lat: ac.lat, lon: ac.lon, altFt: ac.onGround ? 0 : ac.altFt });
}

/** Points newer than `sinceMs` (epoch ms). */
export function pointsSince(tr: Track, sinceMs: number): TrackPoint[] {
  const pts = tr.points;
  let lo = 0;
  let hi = pts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t < sinceMs) lo = mid + 1;
    else hi = mid;
  }
  return pts.slice(lo);
}
