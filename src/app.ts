import { countByFilter, matchesFilter } from './data/classify';
import { DemoTraffic } from './data/demo';
import { Feed, type FeedStatus } from './data/fetcher';
import { MAX_RADIUS_NM, PROVIDERS } from './data/providers';
import { TrackStore } from './data/tracks';
import { FT_TO_M, haversine, NM_TO_M, normDeg } from './geo/geo';
import { declinationDeg } from './geo/magnetic';
import { getLang, setLang, t, type Lang } from './i18n';
import { distUnitM, fmtCoord, fmtNum, fmtRange, setUnitOverride, UNIT_LABEL, units } from './i18n/format';
import { RadarView } from './radar/RadarView';
import { ringStep, snapRange, stepRange } from './radar/scale';
import { buildScene, targetInfo, type SceneItem } from './radar/scene';
import { CompassService } from './sensors/compass';
import { GpsService, type GpsFix } from './sensors/location';
import { presetById } from './state/presets';
import { effectiveRelayUrl, loadAdsbxKey, loadSettings, saveAdsbxKey, saveSettings, type Settings } from './state/settings';
import type { FilterId, Observer } from './types';
import { Corners } from './ui/corners';
import { el, translateTree } from './ui/dom';
import { FilterBar } from './ui/filters';
import { Footer } from './ui/footer';
import { SettingsSheet } from './ui/settingsSheet';
import { TargetCard } from './ui/targetCard';
import { Banner, Toaster } from './ui/toast';
import { TopBar, type LiveState } from './ui/topbar';

/** Overrides from the URL (?demo=1&lat=…&lon=…&heading=…); they are not saved. */
interface SessionOverrides {
  demo?: boolean;
  loc?: { lat: number; lon: number; altM: number };
  /** Fixed compass heading (true north), for testing without a phone. */
  heading?: number;
}

const LAST_FIX_KEY = 'skyradar.lastFix';
const FRAME_MS = 1000 / 30;
const UI_MS = 250;
const FILTERS: readonly FilterId[] = ['all', 'heli', 'mil', 'low', 'emg'];

function num(v: string | null): number | undefined {
  if (v === null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function loadLastFix(): GpsFix | null {
  try {
    const f = JSON.parse(localStorage.getItem(LAST_FIX_KEY) ?? 'null') as GpsFix | null;
    if (f && Number.isFinite(f.lat) && Number.isFinite(f.lon)) return f;
  } catch {
    /* ignore */
  }
  return null;
}

export class App {
  private s: Settings;
  private adsbxKey: string;
  private readonly session: SessionOverrides = {};
  private readonly tracks = new TrackStore();
  private readonly demo = new DemoTraffic();
  private readonly feed: Feed;
  private readonly gps: GpsService;
  private readonly compass: CompassService;
  private compassOn = false;
  private compassTimer: ReturnType<typeof setTimeout> | undefined;
  private lastFix: GpsFix | null;
  private lastFixSaved = 0;
  private lockedHex: string | null = null;
  private highlightHex: string | null = null;
  /** Aircraft within 1.05 × range, nearest first (unfiltered). */
  private scene: SceneItem[] = [];
  private visible: SceneItem[] = [];
  private lastFrame = 0;
  private lastUi = 0;
  private lastRateToast = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  private readonly radar: RadarView;
  private readonly topbar: TopBar;
  private readonly corners: Corners;
  private readonly filters: FilterBar;
  private readonly card: TargetCard;
  private readonly footer: Footer;
  private readonly toaster = new Toaster();
  private readonly banner = new Banner();
  private readonly sheet: SettingsSheet;

  constructor(root: HTMLElement) {
    this.s = loadSettings();
    this.adsbxKey = loadAdsbxKey();
    this.lastFix = loadLastFix();
    this.applyUrl(new URLSearchParams(location.search));
    setLang(this.s.lang);
    document.documentElement.lang = this.s.lang;
    document.title = t('app.title');
    setUnitOverride(this.s.units ?? {});
    const unitM = distUnitM();
    this.s.rangeM = snapRange(this.s.rangeM / unitM, units().dist) * unitM;

    // --- layout
    this.topbar = new TopBar({
      onLang: () => this.update({ lang: getLang() === 'ja' ? 'en' : 'ja' }),
      onSettings: () => this.sheet.open(),
    });
    this.filters = new FilterBar((f) => this.update({ filter: f }));
    this.filters.setActive(this.s.filter);
    const stageWrap = el('main', { class: 'stage-wrap' });
    this.radar = new RadarView(stageWrap, (hex) => this.onTap(hex));
    this.radar.root.dataset.i18nAria = 'a11y.scope';
    this.radar.root.setAttribute('aria-label', t('a11y.scope'));
    this.corners = new Corners(this.radar.overlay, {
      onZoomIn: () => this.zoom(-1),
      onZoomOut: () => this.zoom(1),
      onCompass: () => void this.toggleCompass(),
      onMap: () => this.toaster.show(t('mode.mapSoon')),
    });
    stageWrap.append(this.banner.root, this.toaster.root);
    this.card = new TargetCard(() => this.onTap(null));
    this.footer = new Footer();
    this.sheet = new SettingsSheet({
      settings: () => this.s,
      update: (p) => this.update(p),
      adsbxKey: () => this.adsbxKey,
      setAdsbxKey: (k) => {
        this.adsbxKey = k;
        saveAdsbxKey(k);
        this.feed.resetProviders();
        this.feed.refresh(300);
      },
      feedStatus: () => this.feed.getStatus(),
      observer: () => this.observer(),
      gpsInfo: () => this.gpsDetail(),
      toast: (m) => this.toaster.show(m),
    });
    root.append(this.topbar.root, this.filters.root, stageWrap, this.card.root, this.footer.root);
    document.body.append(this.sheet.root);

    // --- sensors and data
    this.gps = new GpsService(
      (fix) => this.onFix(fix),
      () => (this.lastUi = 0),
    );
    this.compass = new CompassService(() => undefined);
    if (this.session.heading !== undefined) {
      this.compassOn = true;
      this.corners.setCompass(true);
    }
    this.feed = new Feed({
      tracks: this.tracks,
      demo: this.demo,
      query: () => {
        const o = this.observer();
        return { lat: o.lat, lon: o.lon, radiusNm: this.fetchRadiusNm() };
      },
      settings: () => ({
        source: this.s.source,
        intervalSec: this.s.intervalSec,
        demo: this.isDemo(),
        relayUrl: effectiveRelayUrl(this.s),
        adsbxKey: this.adsbxKey,
      }),
      onStatus: (st) => this.onStatus(st),
      onData: () => (this.lastUi = 0),
    });

    if (this.s.locMode === 'gps' && !this.session.loc) this.gps.start();
    this.feed.start();

    // Canvas text needs the web fonts: load them explicitly, then redraw.
    const fonts = ['500 9px "Chakra Petch"', '600 10px "Chakra Petch"', '600 11px "Chakra Petch"', '700 13px "Chakra Petch"'];
    void Promise.all(fonts.map((f) => document.fonts.load(f)))
      .catch(() => undefined)
      .then(() => this.radar.invalidate());
    this.reducedMotion.addEventListener('change', () => this.radar.invalidate());
    document.addEventListener('visibilitychange', () => (this.lastUi = 0));

    this.updateUi(Date.now(), this.observer());
    requestAnimationFrame(this.loop);
  }

  // ----------------------------------------------------------------- state

  private applyUrl(q: URLSearchParams): void {
    const lang = q.get('lang');
    if (lang === 'ja' || lang === 'en') this.s.lang = lang;
    const demo = q.get('demo');
    if (demo !== null) this.session.demo = demo !== '0' && demo !== 'false';
    const lat = num(q.get('lat'));
    const lon = num(q.get('lon'));
    if (lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      this.session.loc = { lat, lon, altM: num(q.get('alt')) ?? 0 };
    }
    const range = num(q.get('range'));
    if (range !== undefined && range >= 0.5 && range <= 400) this.s.rangeM = range * 1000;
    const heading = num(q.get('heading'));
    if (heading !== undefined) this.session.heading = normDeg(heading);
    const sel = q.get('select');
    if (sel) this.lockedHex = sel.toLowerCase();
    const filter = q.get('filter') as FilterId | null;
    if (filter && FILTERS.includes(filter)) this.s.filter = filter;
  }

  private isDemo(): boolean {
    return this.session.demo ?? this.s.demo;
  }

  observer(): Observer {
    const loc = this.session.loc;
    if (loc) return { ...loc, mode: 'manual' };
    switch (this.s.locMode) {
      case 'gps': {
        const live = this.gps?.last ?? null;
        const f = live ?? this.lastFix;
        if (f) return { lat: f.lat, lon: f.lon, altM: f.altM ?? 0, accuracyM: live?.accuracyM, mode: 'gps' };
        const p = presetById(this.s.presetId);
        return { lat: p.lat, lon: p.lon, altM: p.altM, mode: 'gps' };
      }
      case 'preset': {
        const p = presetById(this.s.presetId);
        return { lat: p.lat, lon: p.lon, altM: p.altM, mode: 'preset' };
      }
      case 'manual':
        return { ...this.s.manual, mode: 'manual' };
    }
  }

  /** Fetch radius: display range plus a margin, at most 250 nm. */
  private fetchRadiusNm(): number {
    return Math.min(MAX_RADIUS_NM, Math.ceil((this.s.rangeM * 1.15 + 3000) / NM_TO_M));
  }

  private update(patch: Partial<Settings>): void {
    const prev = this.s;
    this.s = { ...prev, ...patch };
    let unitsChanged = false;
    if (patch.lang !== undefined && patch.lang !== prev.lang) {
      setLang(patch.lang as Lang);
      unitsChanged = true;
    }
    if ('units' in patch) {
      setUnitOverride(this.s.units ?? {});
      unitsChanged = true;
    }
    if (unitsChanged) {
      // Keep the range on a preset of the (possibly new) distance unit.
      const unitM = distUnitM();
      this.s.rangeM = snapRange(this.s.rangeM / unitM, units().dist) * unitM;
      translateTree(document.body);
      this.radar.invalidate();
    }
    if (patch.locMode !== undefined || patch.presetId !== undefined || patch.manual !== undefined) {
      this.session.loc = undefined;
      if (this.s.locMode === 'gps') this.gps.start();
      else this.gps.stop();
      this.feed.refresh(300);
    }
    if (patch.demo !== undefined) {
      this.session.demo = undefined;
      this.tracks.clear();
      this.lockedHex = null;
      this.feed.resetProviders();
      this.feed.refresh(0);
    }
    if (patch.source !== undefined || patch.relayUrl !== undefined) {
      this.feed.resetProviders();
      this.feed.refresh(300);
    }
    if (patch.intervalSec !== undefined) this.feed.refresh(500);
    if (patch.rangeM !== undefined || unitsChanged) {
      const last = this.feed.lastQuery;
      if (!last || this.fetchRadiusNm() > last.radiusNm) this.feed.refresh(500);
    }
    if (patch.filter !== undefined) this.filters.setActive(this.s.filter);
    saveSettings(this.s);
    this.lastUi = 0;
    this.sheet.sync();
  }

  private zoom(dir: 1 | -1): void {
    const unitM = distUnitM();
    this.update({ rangeM: stepRange(this.s.rangeM / unitM, dir, units().dist) * unitM });
  }

  private onTap(hex: string | null): void {
    this.lockedHex = hex;
    this.lastUi = 0;
  }

  private onFix(fix: GpsFix): void {
    const prev = this.lastFix;
    this.lastFix = fix;
    const now = Date.now();
    if (!prev || now - this.lastFixSaved > 30_000 || haversine(prev.lat, prev.lon, fix.lat, fix.lon) > 200) {
      this.lastFixSaved = now;
      try {
        localStorage.setItem(LAST_FIX_KEY, JSON.stringify({ ...fix, accuracyM: 0 }));
      } catch {
        /* ignore */
      }
    }
    const q = this.feed.lastQuery;
    if (!q || haversine(q.lat, q.lon, fix.lat, fix.lon) > Math.max(500, this.s.rangeM * 0.05)) this.feed.refresh(500);
    this.lastUi = 0;
  }

  private onStatus(st: FeedStatus): void {
    if (st.rateLimited && Date.now() - this.lastRateToast > 60_000) {
      this.lastRateToast = Date.now();
      this.toaster.show(t('msg.rateLimited', { p: PROVIDERS[st.rateLimited].label }));
    }
    this.lastUi = 0;
  }

  // --------------------------------------------------------------- compass

  private async toggleCompass(): Promise<void> {
    clearTimeout(this.compassTimer);
    if (this.compassOn) {
      this.compassOn = false;
      this.session.heading = undefined;
      this.compass.disable();
      this.corners.setCompass(false);
      return;
    }
    const r = await this.compass.enable();
    if (r !== 'granted') {
      this.toaster.show(t(r === 'denied' ? 'msg.compassDenied' : 'msg.compassUnavailable'));
      return;
    }
    this.compassOn = true;
    this.corners.setCompass(true);
    // Desktop browsers accept the request but never deliver a heading.
    this.compassTimer = setTimeout(() => {
      if (this.compassOn && this.compass.heading === null && this.session.heading === undefined) {
        this.compassOn = false;
        this.compass.disable();
        this.corners.setCompass(false);
        this.toaster.show(t('msg.compassUnavailable'));
      }
    }, 3000);
  }

  /** Phone heading relative to true north, or null. */
  private headingTrue(obs: Observer): number | null {
    if (!this.compassOn) return null;
    if (this.session.heading !== undefined) return this.session.heading;
    const m = this.compass.heading;
    if (m === null) return null;
    return this.s.declination ? normDeg(m + declinationDeg(obs.lat, obs.lon)) : m;
  }

  // ---------------------------------------------------------------- frames

  private loop = (ts: number): void => {
    requestAnimationFrame(this.loop);
    if (ts - this.lastFrame < FRAME_MS - 3) return;
    this.lastFrame = ts;
    this.frame();
  };

  private frame(): void {
    const now = Date.now();
    const obs = this.observer();
    const rangeM = this.s.rangeM;
    this.scene = buildScene(this.tracks.active(), this.tracks, obs, now, rangeM * 1.05);
    const f = this.s.filter;
    this.visible = f === 'all' ? this.scene : this.scene.filter((it) => matchesFilter(it.tr.ac, f));
    this.highlightHex = this.resolveSelection(rangeM);
    const heading = this.headingTrue(obs);
    this.radar.render(
      this.visible,
      {
        lat: obs.lat,
        lon: obs.lon,
        rangeM,
        rotationDeg: heading ?? 0,
        compassOn: heading !== null,
        highlightHex: this.highlightHex,
        reducedMotion: this.reducedMotion.matches,
      },
      now,
    );
    if (now - this.lastUi >= UI_MS) {
      this.lastUi = now;
      this.updateUi(now, obs, heading);
    }
  }

  /** The tapped aircraft while it stays in the feed, else the nearest airborne one in range. */
  private resolveSelection(rangeM: number): string | null {
    if (this.lockedHex) {
      const tr = this.tracks.get(this.lockedHex);
      if (tr?.active) return this.lockedHex;
      if (this.tracks.version > 0) this.lockedHex = null;
    }
    let best: SceneItem | undefined;
    for (const it of this.visible) {
      if (it.distM > rangeM) break;
      if (!it.tr.ac.onGround) {
        best = it;
        break;
      }
      best ??= it;
    }
    return best ? best.tr.hex : null;
  }

  // -------------------------------------------------------------------- UI

  private liveState(now: number): LiveState {
    if (this.isDemo()) return 'sample';
    const st = this.feed.getStatus();
    if (st.state === 'paused') return 'paused';
    const interval = Math.max(this.s.intervalSec, st.provider && st.provider !== 'demo' ? PROVIDERS[st.provider].minPollSec : 5);
    const fresh = st.lastOk !== undefined && now - st.lastOk < Math.max(20_000, interval * 2500);
    if (st.state === 'ok') return fresh ? 'live' : 'stale';
    if (st.state === 'error') return fresh ? 'stale' : 'error';
    return 'loading';
  }

  private gpsDetail(): string {
    switch (this.gps.state) {
      case 'ok': {
        const acc = this.gps.last?.accuracyM;
        if (acc === undefined) return t('corner.none');
        const v = units().alt === 'm' ? `${fmtNum(Math.round(acc))} m` : `${fmtNum(Math.round(acc / FT_TO_M))} ft`;
        return t('corner.accuracy', { v });
      }
      case 'locating':
        return t('corner.locating');
      case 'denied':
        return t('corner.denied');
      case 'unavailable':
        return t('corner.unavailable');
      default:
        return t('corner.none');
    }
  }

  private updateUi(now: number, obs: Observer, heading: number | null = this.headingTrue(obs)): void {
    const st = this.feed.getStatus();
    const demo = this.isDemo();
    const live = this.liveState(now);
    const rangeM = this.s.rangeM;

    this.topbar.setCoord(fmtCoord(obs.lat, obs.lon));
    this.topbar.setLive(live);

    // Corners.
    const unitM = distUnitM();
    const r = rangeM / unitM;
    this.corners.setRange(fmtNum(r, r < 1 ? 1 : 0), UNIT_LABEL[units().dist], fmtRange(ringStep(r) * unitM));
    if (this.session.loc || this.s.locMode === 'manual') {
      this.corners.setLocation(t('corner.manual'), `${obs.lat.toFixed(3)}, ${obs.lon.toFixed(3)}`, false);
    } else if (this.s.locMode === 'preset') {
      this.corners.setLocation(t('corner.preset'), t(presetById(this.s.presetId).name), false);
    } else {
      const g = this.gps.state;
      this.corners.setLocation(t('corner.gps'), this.gpsDetail(), g === 'denied' || g === 'unavailable');
    }
    const srcName = demo ? t('status.sample') : st.provider && st.provider !== 'demo' ? PROVIDERS[st.provider].label : t('corner.none');
    let updated = t('corner.none');
    if (st.lastOk !== undefined) {
      const ago = Math.max(0, Math.round((now - st.lastOk) / 1000));
      updated = `${t('corner.updated')} ${t('corner.ago', { s: ago })}`;
    }
    this.corners.setSource(srcName, updated, live);

    // Filter counts (aircraft inside the range).
    const inRange = this.scene.filter((it) => it.distM <= rangeM).map((it) => it.tr.ac);
    this.filters.setCounts(countByFilter(inRange));

    // Target card.
    const hex = this.highlightHex;
    let item = hex ? this.scene.find((it) => it.tr.hex === hex) : undefined;
    if (!item && hex) {
      const tr = this.tracks.get(hex);
      if (tr?.active) item = buildScene([tr], this.tracks, obs, now, Infinity)[0];
    }
    this.card.update({
      item: item ?? null,
      info: item ? targetInfo(item, obs) : null,
      locked: this.lockedHex !== null && this.lockedHex === hex,
      inRange: item ? item.distM <= rangeM : true,
      headingDeg: heading,
      compassOn: this.compassOn,
      now,
    });

    this.footer.set(st.provider && st.provider !== 'demo' ? st.provider : undefined, demo);

    // Problems worth a banner.
    const openSettings = (): void => this.sheet.open();
    if (!demo && st.error === 'noRelay') this.banner.set(t('msg.noRelay'), openSettings);
    else if (!demo && live === 'error' && st.error === 'allFailed') this.banner.set(t('msg.allFailed'), openSettings);
    else if (!this.session.loc && this.s.locMode === 'gps' && this.gps.state === 'denied') this.banner.set(t('msg.gpsDenied'), openSettings);
    else if (!this.session.loc && this.s.locMode === 'gps' && this.gps.state === 'unavailable' && !this.lastFix)
      this.banner.set(t('msg.gpsUnavailable'), openSettings);
    else this.banner.set(null);
  }
}
