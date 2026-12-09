import { AIRPORTS, airportByIcao } from './data/airportsJp';
import { insideArea } from './data/area';
import { countByFilter, inAltRange, matchesFilter } from './data/classify';
import { callsignOf } from './data/identity';
import { demoRoute, DemoTraffic } from './data/demo';
import { Feed, type FeedQuery, type FeedStatus } from './data/fetcher';
import { fetchHex, lookupWorld, matchLocal, type LookupContext } from './data/lookup';
import { MAX_RADIUS_NM, PROVIDERS } from './data/providers';
import { RouteStore, type FlightRoute } from './data/routes';
import { TrackStore } from './data/tracks';
import { FT_TO_M, haversine, NM_TO_M, normDeg } from './geo/geo';
import { declinationDeg } from './geo/magnetic';
import { zoomForScale } from './geo/mercator';
import { getLang, setLang, t, type Lang } from './i18n';
import { distUnitM, fmtCoord, fmtNum, fmtRange, fmtRangeValue, fmtWait, setUnitOverride, UNIT_LABEL, units } from './i18n/format';
import { BackgroundMap, type MapFailure, type MapView } from './map/BackgroundMap';
import { MapMode, type MapModeHost } from './map/mapMode';
import { RadarView } from './radar/RadarView';
import { clampRange, ringStep, scaleBar, snapRange, stepRange } from './radar/scale';
import { buildScene, targetInfo, type SceneItem } from './radar/scene';
import { CompassService } from './sensors/compass';
import { GpsService, type GpsFix } from './sensors/location';
import { presetById } from './state/presets';
import { effectiveRelayUrl, loadAdsbxKey, loadSettings, saveAdsbxKey, saveSettings, type AppMode, type Settings } from './state/settings';
import type { Aircraft, FilterId, Observer } from './types';
import { AirportPanel } from './ui/airportPanel';
import { AltSlider } from './ui/altSlider';
import { Corners } from './ui/corners';
import { DetailSheet } from './ui/detailSheet';
import { el, translateTree } from './ui/dom';
import { FilterBar } from './ui/filters';
import { Footer } from './ui/footer';
import { MapCorners } from './ui/mapCorners';
import { SearchPanel, type SearchResult } from './ui/search';
import { SettingsSheet } from './ui/settingsSheet';
import { sourceLines } from './ui/sourceStatus';
import { TargetCard, type CardProblem } from './ui/targetCard';
import { Banner, Toaster } from './ui/toast';
import { TopBar, type LiveState } from './ui/topbar';

/** Overrides from the URL (?demo=1&lat=…&lon=…&heading=…); they are not saved. */
interface SessionOverrides {
  demo?: boolean;
  loc?: { lat: number; lon: number; altM: number };
  /** Fixed compass heading (true north), for testing without a phone. */
  heading?: number;
  /** Background map on/off. */
  map?: boolean;
}

const LAST_FIX_KEY = 'skyradar.lastFix';
const FRAME_MS = 1000 / 30;
const UI_MS = 250;
const FILTERS: readonly FilterId[] = ['all', 'heli', 'mil', 'low', 'emg'];
/** The map is asked for data this long after it stopped moving. */
const VIEW_SETTLE_MS = 500;
/** A selected aircraft outside the fetched area is looked up by its address this often. */
const HEX_POLL_MS = 5000;
/** Search results are shown at least at this zoom (callsigns and altitudes visible). */
const PICK_ZOOM = 9;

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
  /** Departure and arrival by callsign, fetched when an aircraft is shown. */
  private readonly routes = new RouteStore(() => {
    this.lastUi = 0;
    this.mapMode?.invalidate();
  });
  private readonly feed: Feed;
  private readonly gps: GpsService;
  private readonly compass: CompassService;
  private compassOn = false;
  private compassTimer: ReturnType<typeof setTimeout> | undefined;
  private lastFix: GpsFix | null;
  private lastFixSaved = 0;
  /** Aircraft the user selected (kept across modes), or null. */
  private lockedHex: string | null = null;
  /** Name of the selected aircraft, for the notice when it is lost. */
  private lockedLabel = '';
  private highlightHex: string | null = null;
  /** Aircraft within 1.05 × range, nearest first (unfiltered). */
  private scene: SceneItem[] = [];
  private visible: SceneItem[] = [];
  private lastFrame = 0;
  private lastUi = 0;
  private lastRateToast = 0;
  /** Range change by pinch / wheel not yet committed (saved, refetched). */
  private zooming = false;
  /** The one map of the app, under the radar and in map mode. */
  private bgMap: BackgroundMap | null = null;
  private mapMode: MapMode | null = null;
  /** MapLibre could not start in this browser: stay without a map this session. */
  private mapBroken = false;
  private mapErrorShown = false;
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  private hexPollAt = 0;
  private hexPollBusy = false;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  private readonly root: HTMLElement;
  private readonly stageWrap: HTMLElement;
  private readonly radar: RadarView;
  private readonly topbar: TopBar;
  private readonly corners: Corners;
  private readonly filters: FilterBar;
  private readonly card: TargetCard;
  private readonly footer: Footer;
  private readonly toaster = new Toaster();
  private readonly banner = new Banner();
  private readonly sheet: SettingsSheet;
  private readonly mapCorners: MapCorners;
  private readonly altSlider: AltSlider;
  private readonly detail: DetailSheet;
  private readonly aptPanel: AirportPanel;
  private readonly search: SearchPanel;
  private readonly limitNote: HTMLElement;
  private readonly mapLoading: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.s = loadSettings();
    this.adsbxKey = loadAdsbxKey();
    this.lastFix = loadLastFix();
    this.applyUrl(new URLSearchParams(location.search));
    setLang(this.s.lang);
    document.documentElement.lang = this.s.lang;
    document.title = t('app.title');
    setUnitOverride(this.s.units ?? {});
    this.s.rangeM = clampRange(this.s.rangeM);

    // --- layout
    this.topbar = new TopBar({
      onLang: () => this.update({ lang: getLang() === 'ja' ? 'en' : 'ja' }),
      onSettings: () => this.sheet.open(),
      onSource: () => this.sheet.open('source'),
      onMode: (m) => this.setMode(m),
    });
    this.filters = new FilterBar((f) => this.update({ filter: f }));
    this.filters.setActive(this.s.filter);
    this.stageWrap = el('main', { class: 'stage-wrap' });
    this.radar = new RadarView(this.stageWrap, {
      onTap: (hex) => this.onRadarTap(hex),
      onAirportTap: (icao) => this.onAirportTap(icao),
      onZoom: (f) => this.onPinch(f),
      onZoomEnd: () => this.onPinchEnd(),
    });
    this.corners = new Corners(this.radar.overlay, {
      onZoomIn: () => this.zoom(-1),
      onZoomOut: () => this.zoom(1),
      onCompass: () => void this.toggleCompass(),
      onMap: () => (this.mapBroken ? this.toaster.show(t('msg.mapFailed')) : this.update({ map: !(this.session.map ?? this.s.map) })),
    });

    // Map mode: instruments over the map, altitude range, notes.
    const mapUi = el('div', { class: 'map-ui' });
    this.mapCorners = new MapCorners(mapUi, {
      onSearch: () => this.search.open(),
      onZoomIn: () => this.mapMode?.zoomBy(1),
      onZoomOut: () => this.mapMode?.zoomBy(-1),
      onColor: () => {
        const next = this.s.colorMode === 'alt' ? 'type' : 'alt';
        this.update({ colorMode: next });
        this.toaster.show(t(next === 'alt' ? 'map.colorAlt' : 'map.colorType'));
      },
      onNorth: () => this.mapMode?.resetNorth(),
      onLocate: () => {
        const o = this.observer();
        this.mapMode?.centerOn(o.lat, o.lon);
      },
    });
    this.mapCorners.setColorMode(this.s.colorMode);
    this.altSlider = new AltSlider({
      onChange: (minFt, maxFt, final) => {
        this.s.altMinFt = minFt;
        this.s.altMaxFt = maxFt;
        this.mapMode?.invalidate();
        this.lastUi = 0;
        if (final) saveSettings(this.s);
      },
    });
    this.altSlider.setColorMode(this.s.colorMode);
    this.altSlider.set(this.s.altMinFt, this.s.altMaxFt);
    this.limitNote = el('div', { class: 'map-note limit', i18n: 'map.limit', attrs: { hidden: '' } });
    this.mapLoading = el('div', { class: 'map-note loading', i18n: 'map.loading', attrs: { hidden: '' } });
    mapUi.append(this.altSlider.root, this.limitNote, this.mapLoading);
    this.radar.root.append(mapUi);

    this.detail = new DetailSheet({
      onClose: () => this.select(null),
      onFollow: (on) => this.mapMode?.setFollow(on),
      onHeight: () => this.onSheetHeight(),
    });
    this.aptPanel = new AirportPanel({
      onClose: () => this.closeAirport(),
      onHeight: () => this.onSheetHeight(),
    });
    this.search = new SearchPanel({
      local: (q) => this.searchLocal(q),
      worldOff: () => (this.isDemo() ? t('search.demo') : effectiveRelayUrl(this.s) ? null : t('search.noRelay')),
      world: (q, signal) => this.searchWorld(q, signal),
      pick: (r) => this.pick(r),
      onToggle: () => (this.lastUi = 0),
    });
    this.stageWrap.append(this.banner.root, this.detail.root, this.aptPanel.root, this.search.root, this.toaster.root);

    this.card = new TargetCard({
      onRelease: () => this.select(null),
      onSettings: () => this.sheet.open('source'),
      onSample: () => this.update({ demo: true }),
    });
    this.footer = new Footer();
    this.sheet = new SettingsSheet({
      settings: () => this.s,
      update: (p) => this.update(p),
      adsbxKey: () => this.adsbxKey,
      relayUrl: () => effectiveRelayUrl(this.s),
      demo: () => this.isDemo(),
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
    root.append(this.topbar.root, this.filters.root, this.stageWrap, this.card.root, this.footer.root);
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
      query: () => this.feedQuery(),
      demoAnchor: () => {
        const o = this.observer();
        return { lat: o.lat, lon: o.lon };
      },
      settings: () => ({
        source: this.s.source,
        intervalSec: this.s.intervalSec,
        demo: this.isDemo(),
        relayUrl: effectiveRelayUrl(this.s),
        adsbxKey: this.adsbxKey,
      }),
      onStatus: (st) => this.onStatus(st),
      onData: () => {
        this.lastUi = 0;
        this.mapMode?.invalidate();
      },
    });

    if (this.s.locMode === 'gps' && !this.session.loc) this.gps.start();
    this.feed.start();
    this.applyMode();

    // Canvas text needs the web fonts: load them explicitly, then redraw.
    const fonts = ['500 9px "Chakra Petch"', '600 10px "Chakra Petch"', '600 11px "Chakra Petch"', '700 13px "Chakra Petch"'];
    void Promise.all(fonts.map((f) => document.fonts.load(f)))
      .catch(() => undefined)
      .then(() => {
        this.radar.invalidate();
        this.mapMode?.invalidate();
      });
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
    if (range !== undefined && range > 0) this.s.rangeM = clampRange(range * 1000);
    const map = q.get('map');
    if (map !== null) this.session.map = map !== '0' && map !== 'false';
    const mode = q.get('mode');
    if (mode === 'radar' || mode === 'map') this.s.mode = mode;
    const heading = num(q.get('heading'));
    if (heading !== undefined) this.session.heading = normDeg(heading);
    // Load test with sample data: ?demo=1&mode=map&stress=1500 adds that many aircraft.
    const stress = num(q.get('stress'));
    if (stress !== undefined) this.demo.setStress(stress);
    const sel = q.get('select');
    if (sel) this.lockedHex = sel.toLowerCase();
    const filter = q.get('filter') as FilterId | null;
    if (filter && FILTERS.includes(filter)) this.s.filter = filter;
  }

  private isDemo(): boolean {
    return this.session.demo ?? this.s.demo;
  }

  /** Background map under the radar (setting, or ?map= for this session). */
  private mapWanted(): boolean {
    return (this.session.map ?? this.s.map) && !this.mapBroken;
  }

  /** The map is on screen: always in map mode, under the radar when the background map is on. */
  private mapShown(): boolean {
    return !this.mapBroken && (this.s.mode === 'map' || this.mapWanted());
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

  /** Fetch radius of the radar: display range plus a margin, at most 250 nm. */
  private fetchRadiusNm(): number {
    return Math.min(MAX_RADIUS_NM, Math.ceil((this.s.rangeM * 1.15 + 3000) / NM_TO_M));
  }

  /** Area to fetch: around the observer for the radar, the whole view (up to 250 nm) for the map. */
  private feedQuery(): FeedQuery {
    const mm = this.mapMode;
    if (this.s.mode === 'map' && mm?.isActive) return mm.viewArea().area;
    const o = this.observer();
    return { lat: o.lat, lon: o.lon, radiusNm: this.fetchRadiusNm() };
  }

  /** Fetch soon when what the current mode shows is not inside the area fetched last. */
  private refetchIfOutside(delayMs: number): void {
    if (this.isDemo()) return;
    if (!insideArea(this.feed.lastQuery, this.feedQuery())) this.feed.refresh(delayMs);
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
      // Put the range on a preset of the (possibly new) distance unit.
      const unitM = distUnitM();
      this.s.rangeM = clampRange(snapRange(this.s.rangeM / unitM, units().dist) * unitM);
      translateTree(document.body);
      this.radar.invalidate();
      this.bgMap?.setLang(getLang());
      this.altSlider.refresh();
      this.mapMode?.invalidate();
    }
    if (patch.map !== undefined) {
      this.session.map = undefined;
      this.syncMap();
    }
    if (patch.airports !== undefined) {
      this.mapMode?.setAirports(this.s.airports);
      this.bgMap?.setAirports(this.s.airports);
      if (!this.s.airports) this.closeAirport();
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
      this.feed.resetProviders(true);
      this.feed.refresh(0);
    }
    if (patch.source !== undefined || patch.relayUrl !== undefined) {
      this.feed.resetProviders();
      this.feed.refresh(300);
    }
    if (patch.intervalSec !== undefined) this.feed.refresh(500);
    if ((patch.rangeM !== undefined || unitsChanged) && this.s.mode === 'radar') this.refetchIfOutside(500);
    if (patch.filter !== undefined) {
      this.filters.setActive(this.s.filter);
      this.mapMode?.invalidate();
    }
    if (patch.colorMode !== undefined) {
      this.mapCorners.setColorMode(this.s.colorMode);
      this.altSlider.setColorMode(this.s.colorMode);
      this.mapMode?.invalidate();
    }
    if (patch.mode !== undefined && patch.mode !== prev.mode) this.applyMode();
    saveSettings(this.s);
    this.lastUi = 0;
    this.sheet.sync();
  }

  private zoom(dir: 1 | -1): void {
    const unitM = distUnitM();
    this.zooming = false;
    this.update({ rangeM: clampRange(stepRange(this.s.rangeM / unitM, dir, units().dist) * unitM) });
  }

  /** Pinch / wheel: follow the fingers live; save and refetch once the gesture ends. */
  private onPinch(factor: number): void {
    const next = clampRange(this.s.rangeM * factor);
    if (next === this.s.rangeM) return;
    this.s.rangeM = next;
    this.zooming = true;
    this.showRange();
  }

  private onPinchEnd(): void {
    if (!this.zooming) return;
    this.zooming = false;
    // update() saves it and refetches (after 500 ms) only if the fetched area is too small.
    this.update({ rangeM: this.s.rangeM });
  }

  // ------------------------------------------------------------------ modes

  private setMode(mode: AppMode): void {
    if (mode === this.s.mode) return;
    if (mode === 'map' && this.mapBroken) {
      this.toaster.show(t('msg.mapFailed'));
      return;
    }
    this.update({ mode });
  }

  /** Lay out the current mode: what is shown, the map's role, the detail sheet. */
  private applyMode(): void {
    const map = this.s.mode === 'map';
    this.root.dataset.mode = this.s.mode;
    this.topbar.setMode(this.s.mode);
    const aria = map ? 'a11y.map' : 'a11y.scope';
    this.radar.root.dataset.i18nAria = aria;
    this.radar.root.setAttribute('aria-label', t(aria));
    if (!map) this.search.close();
    this.closeAirport();
    this.syncMap();
    this.syncMapMode();
    this.syncDetail();
    this.lastUi = 0;
  }

  /**
   * Create the map when a mode needs it. Once made it is kept, so switching is
   * instant; with the background map off it is only hidden under the radar.
   */
  private syncMap(): void {
    const radarMap = this.mapWanted();
    const need = this.mapShown();
    if (need && !this.bgMap) {
      const obs = this.observer();
      this.bgMap = new BackgroundMap(this.radar.mapHost, getLang(), this.mapView(obs, this.radarRotation(obs)), this.s.mode, {
        onReady: () => this.onMapReady(),
        onError: (kind) => this.onMapError(kind),
      });
      this.bgMap.setAirports(this.s.airports);
    } else if (this.mapBroken && this.bgMap) {
      this.bgMap.destroy();
      this.bgMap = null;
      this.mapMode = null;
    }
    this.bgMap?.setShown(need);
    this.radar.setProjection(this.s.mode === 'radar' && radarMap ? (this.bgMap?.projection ?? null) : null);
    this.corners.setMap(radarMap);
    this.mapLoading.hidden = !this.bgMap || this.bgMap.isReady;
    this.lastUi = 0;
  }

  private onMapReady(): void {
    const map = this.bgMap?.instance;
    if (!map) return;
    if (!this.mapMode) {
      this.mapMode = new MapMode(map, this.radar.mapHost, this.mapModeHost());
      this.mapMode.setAirports(this.s.airports);
    }
    this.syncMap();
    this.syncMapMode();
  }

  /** Hand the map to the current mode: following the radar, or free with the aircraft layer. */
  private syncMapMode(): void {
    const bg = this.bgMap;
    if (!bg?.isReady) return;
    const obs = this.observer();
    const view = this.mapView(obs, this.radarRotation(obs));
    const mm = this.mapMode;
    if (this.s.mode === 'map') {
      bg.setMode('map', view);
      if (mm && !mm.isActive) {
        // Start where the radar is: observer in the middle, same scale and rotation.
        mm.startView({ lat: obs.lat, lon: obs.lon, zoom: zoomForScale(view.radiusPx / view.rangeM, obs.lat), bearing: view.rotationDeg });
        mm.setActive(true);
        this.checkView();
      }
    } else {
      if (mm?.isActive) {
        mm.setActive(false);
        clearTimeout(this.viewTimer);
        this.viewTimer = undefined;
        this.limitNote.hidden = true;
        this.refetchIfOutside(0);
      }
      bg.setMode('radar', view);
    }
  }

  private mapModeHost(): MapModeHost {
    return {
      tracks: this.tracks,
      matchesCategory: (a) => matchesFilter(a, this.s.filter),
      inAltRange: (a) => inAltRange(a, this.s.altMinFt, this.s.altMaxFt),
      colorMode: () => this.s.colorMode,
      reducedMotion: () => this.reducedMotion.matches,
      routeOf: (a, lat, lon) => this.routeOf(a, lat, lon),
      observer: () => this.observer(),
      onTap: (hex) => this.onMapTap(hex),
      onAirportTap: (icao) => this.onAirportTap(icao),
      onViewSettled: () => this.onViewSettled(),
      onFollowChange: (on) => this.detail.setFollowing(on),
    };
  }

  private onMapError(kind: MapFailure): void {
    if (kind === 'init') {
      this.mapBroken = true;
      if (this.s.mode === 'map') this.update({ mode: 'radar' });
      else this.syncMap();
    }
    if (!this.mapErrorShown) {
      this.mapErrorShown = true;
      this.toaster.show(t('msg.mapFailed'), 5000);
    }
  }

  private mapView(obs: Observer, heading: number | null): MapView {
    const g = this.radar.geometry;
    return {
      lat: obs.lat,
      lon: obs.lon,
      rangeM: this.s.rangeM,
      rotationDeg: heading ?? 0,
      w: g.w,
      h: g.h,
      cx: g.cx,
      cy: g.cy,
      radiusPx: g.r,
    };
  }

  /** Height of whichever sheet covers the bottom of the stage (aircraft details or airport details). */
  private sheetPx(): number {
    return Math.max(this.detail.height, this.aptPanel.height);
  }

  private onSheetHeight(): void {
    const px = this.sheetPx();
    this.stageWrap.style.setProperty('--sheet-h', `${px}px`);
    this.mapMode?.setSheetHeight(px);
    this.fitSlider();
  }

  /** The altitude range (and the bottom corners) need some height between the top corners and the sheet. */
  private fitSlider(): void {
    const px = this.sheetPx();
    const free = this.stageWrap.clientHeight - px - 148;
    this.altSlider.root.classList.toggle('cramped', free < 130);
    this.mapCorners.fitSheet(px);
  }

  /** The map stopped moving: check the 250 nm limit and fetch the new area if needed (throttled). */
  private onViewSettled(): void {
    this.lastUi = 0;
    if (this.viewTimer !== undefined) return;
    this.viewTimer = setTimeout(() => {
      this.viewTimer = undefined;
      this.checkView();
    }, VIEW_SETTLE_MS);
  }

  private checkView(): void {
    const mm = this.mapMode;
    if (!mm?.isActive) return;
    const v = mm.viewArea();
    mm.setLimit(v.limited ? v.area : null);
    this.limitNote.hidden = !v.limited;
    if (!this.isDemo() && !insideArea(this.feed.lastQuery, v.area)) this.feed.refresh(0);
  }

  // ------------------------------------------------------------- selection

  /** Select an aircraft (null releases it). The selection is shared by both modes. */
  private select(hex: string | null): void {
    if (hex) this.closeAirport();
    if (hex !== this.lockedHex) {
      this.lockedHex = hex;
      this.lockedLabel = '';
      this.hexPollAt = 0;
      if (!hex) this.mapMode?.setFollow(false);
    }
    this.lastUi = 0;
    this.syncDetail();
  }

  /** Radar tap on an aircraft (hex) or on empty scope (null); the first empty tap only closes airport details. */
  private onRadarTap(hex: string | null): void {
    if (hex === null && this.aptPanel.isOpen) {
      this.closeAirport();
      return;
    }
    this.select(hex);
  }

  private onMapTap(hex: string | null): void {
    if (this.search.isOpen) {
      this.search.close();
      return;
    }
    if (hex === null && this.aptPanel.isOpen) {
      this.closeAirport();
      return;
    }
    this.select(hex);
    const tr = hex ? this.tracks.get(hex) : undefined;
    if (tr?.active) {
      const p = this.tracks.positionAt(tr, Date.now());
      this.mapMode?.reveal(p.lat, p.lon);
    }
  }

  /**
   * Details of a tapped airport. On the map they take the bottom of the screen
   * from the aircraft sheet, so the aircraft is released; the radar keeps it.
   */
  private onAirportTap(icao: string): void {
    if (this.search.isOpen) {
      this.search.close();
      return;
    }
    const a = airportByIcao(icao);
    if (!a) return;
    if (this.s.mode === 'map') this.select(null);
    this.aptPanel.show(a, this.observer());
    this.mapMode?.setSelectedAirport(icao);
    this.lastUi = 0;
  }

  private closeAirport(): void {
    if (!this.aptPanel.isOpen) return;
    this.aptPanel.close();
    this.mapMode?.setSelectedAirport(null);
  }

  /** Release an aircraft that dropped out of the data, with a notice. */
  private checkLost(): void {
    const hex = this.lockedHex;
    if (!hex) return;
    const tr = this.tracks.get(hex);
    if (tr?.active) {
      this.lockedLabel = callsignOf(tr.ac);
      return;
    }
    if (this.tracks.version === 0) return;
    const name = this.lockedLabel || (tr ? callsignOf(tr.ac) : '');
    // (An address from ?select= that never showed up is released silently.)
    if (name) this.toaster.show(t('detail.lost', { c: name }), 4000);
    this.select(null);
  }

  /** The detail sheet shows the selected aircraft in map mode. */
  private syncDetail(now = Date.now()): void {
    const hex = this.s.mode === 'map' ? this.lockedHex : null;
    const tr = hex ? this.tracks.get(hex) : undefined;
    if (!tr?.active) {
      this.detail.close();
      return;
    }
    const p = this.tracks.positionAt(tr, now);
    this.detail.update({ ac: tr.ac, lat: p.lat, lon: p.lon, obs: this.observer(), route: this.routeOf(tr.ac, p.lat, p.lon) });
    if (!this.detail.isOpen) {
      this.detail.open();
      this.detail.setFollowing(this.mapMode?.isFollowing ?? false);
    }
  }

  /** Estimated departure and arrival of an aircraft at (lat, lon). Sample flights have fixed routes. */
  private routeOf(a: Aircraft, lat: number, lon: number): FlightRoute | null {
    return this.isDemo() ? demoRoute(a, lat, lon) : this.routes.routeFor(a, lat, lon);
  }

  private lookupCtx(signal?: AbortSignal): LookupContext {
    const fi = this.feed.getStatus().health.adsbfi;
    // adsb.fi refuses the relay or is out of requests for now: go straight to adsb.lol.
    const skipFi = !!fi && !fi.ok && (fi.problem === 'blocked' || fi.problem === 'quota' || fi.problem === 'rate') && (fi.retryAt ?? 0) > Date.now();
    return {
      relayUrl: effectiveRelayUrl(this.s),
      skipFi,
      signal,
      pace: (p, sig) => this.feed.pace(p === 'fi' ? 'adsbfi' : 'adsblol', sig),
    };
  }

  /**
   * A selected aircraft outside the area being fetched (far away on the radar,
   * or the map moved away from it) is looked up by its address every few seconds.
   */
  private pollSelected(now: number): void {
    const hex = this.lockedHex;
    if (!hex || this.hexPollBusy || this.isDemo() || now - this.hexPollAt < HEX_POLL_MS) return;
    const tr = this.tracks.get(hex);
    const q = this.feed.lastQuery;
    if (!tr?.active || !q || !effectiveRelayUrl(this.s)) return;
    const p = this.tracks.positionAt(tr, now);
    if (haversine(q.lat, q.lon, p.lat, p.lon) < Math.max(0, q.radiusNm - 2) * NM_TO_M) return;
    this.hexPollAt = now;
    this.hexPollBusy = true;
    void fetchHex(hex, this.lookupCtx())
      .then((ac) => {
        if (!ac || this.lockedHex !== hex) return;
        const at = Date.now();
        this.tracks.ingest({ aircraft: [ac], serverNow: at, receivedAt: at }, at, true);
        this.mapMode?.invalidate();
        this.lastUi = 0;
      })
      .catch(() => undefined)
      .finally(() => (this.hexPollBusy = false));
  }

  // ---------------------------------------------------------------- search

  /** Where search distances are measured from: the middle of the map. */
  private mapCenter(): { lat: number; lon: number } {
    const map = this.bgMap?.instance;
    if (map && this.s.mode === 'map') {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng };
    }
    const o = this.observer();
    return { lat: o.lat, lon: o.lon };
  }

  private searchLocal(q: string): SearchResult[] {
    const c = this.mapCenter();
    const now = Date.now();
    return matchLocal(this.tracks.active(), q, c).map((tr) => {
      const p = this.tracks.positionAt(tr, now);
      return { ac: tr.ac, lat: p.lat, lon: p.lon, world: false, distM: haversine(c.lat, c.lon, p.lat, p.lon) };
    });
  }

  private async searchWorld(q: string, signal: AbortSignal): Promise<{ results: SearchResult[]; failed: boolean }> {
    const r = await lookupWorld(q, this.lookupCtx(signal));
    const c = this.mapCenter();
    const results = r.aircraft
      .map((a) => ({ ac: a, lat: a.lat, lon: a.lon, world: true, distM: haversine(c.lat, c.lon, a.lat, a.lon) }))
      .sort((x, y) => x.distM - y.distM);
    return { results, failed: r.failed };
  }

  /** Fly to a search result and select it. */
  private pick(r: SearchResult): void {
    const now = Date.now();
    if (r.world) this.tracks.ingest({ aircraft: [r.ac], serverNow: now, receivedAt: now }, now, true);
    const tr = this.tracks.get(r.ac.hex);
    if (!tr?.active) {
      this.toaster.show(t('search.none'));
      return;
    }
    this.mapMode?.invalidate();
    this.select(tr.hex);
    const p = this.tracks.positionAt(tr, now);
    this.mapMode?.flyTo(p.lat, p.lon, PICK_ZOOM);
  }

  // --------------------------------------------------------------- sensors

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
    // The map fetches around its own centre; the radar around the observer.
    if (this.s.mode === 'radar') {
      const q = this.feed.lastQuery;
      if (!q || haversine(q.lat, q.lon, fix.lat, fix.lon) > Math.max(500, this.s.rangeM * 0.05)) this.feed.refresh(500);
    }
    this.lastUi = 0;
  }

  private onStatus(st: FeedStatus): void {
    // Only when another source took over; a failure with no fallback shows in the card.
    const fellBack = st.state === 'ok' && st.rateLimited !== undefined && st.rateLimited !== st.provider;
    if (fellBack && st.rateLimited && Date.now() - this.lastRateToast > 60_000) {
      this.lastRateToast = Date.now();
      this.toaster.show(t('msg.rateLimited', { p: PROVIDERS[st.rateLimited].label }));
    }
    this.lastUi = 0;
  }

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

  /** Radar rotation in 0.2° steps: a phone held still does not redraw the map every frame. */
  private radarRotation(obs: Observer): number | null {
    const heading = this.headingTrue(obs);
    return heading === null ? null : Math.round(heading * 5) / 5;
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
    this.checkLost();
    if (this.s.mode === 'map') this.frameMap(now);
    else this.frameRadar(now, obs);
    if (now - this.lastUi >= UI_MS) {
      this.lastUi = now;
      this.updateUi(now, obs);
    }
  }

  private frameRadar(now: number, obs: Observer): void {
    const rangeM = this.s.rangeM;
    this.scene = buildScene(this.tracks.active(), this.tracks, obs, now, rangeM * 1.05);
    const f = this.s.filter;
    this.visible = f === 'all' ? this.scene : this.scene.filter((it) => matchesFilter(it.tr.ac, f));
    this.highlightHex = this.resolveSelection(rangeM);
    const rotation = this.radarRotation(obs);
    // The map moves first, so the overlay is drawn with the same camera.
    if (this.mapWanted()) this.bgMap?.sync(this.mapView(obs, rotation));
    this.radar.render(
      this.visible,
      {
        lat: obs.lat,
        lon: obs.lon,
        rangeM,
        rotationDeg: rotation ?? 0,
        compassOn: rotation !== null,
        highlightHex: this.highlightHex,
        reducedMotion: this.reducedMotion.matches,
        airports: this.s.airports ? AIRPORTS : null,
        selectedAirport: this.aptPanel.icao,
      },
      now,
    );
  }

  private frameMap(now: number): void {
    const mm = this.mapMode;
    if (!mm?.isActive) return;
    mm.frame(now, this.lockedHex);
    this.mapCorners.setBearing(mm.bearing());
    const unitM = distUnitM();
    const bar = scaleBar(mm.pxPerM(), unitM);
    this.mapCorners.setScale(bar.px, fmtRange(bar.m));
  }

  /** The selected aircraft while it stays in the feed, else the nearest airborne one in range. */
  private resolveSelection(rangeM: number): string | null {
    if (this.lockedHex && this.tracks.get(this.lockedHex)?.active) return this.lockedHex;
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

  /** Range and ring spacing in the top-left corner. */
  private showRange(): void {
    const unitM = distUnitM();
    const r = this.s.rangeM / unitM;
    this.corners.setRange(fmtRangeValue(r), UNIT_LABEL[units().dist], fmtRange(ringStep(r) * unitM));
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

  /** Bottom-left corner text: how the location is set and how good it is. */
  private locationText(obs: Observer): [string, string, boolean] {
    if (this.session.loc || this.s.locMode === 'manual') return [t('corner.manual'), `${obs.lat.toFixed(3)}, ${obs.lon.toFixed(3)}`, false];
    if (this.s.locMode === 'preset') return [t('corner.preset'), t(presetById(this.s.presetId).name), false];
    const g = this.gps.state;
    return [t('corner.gps'), this.gpsDetail(), g === 'denied' || g === 'unavailable'];
  }

  /** Why no live data can be shown (none in demo mode or while data arrives). */
  private cardProblem(st: FeedStatus, demo: boolean, live: LiveState, now: number): CardProblem | null {
    if (demo) return null;
    if (st.error === 'noRelay') {
      return { title: t('card.noRelay'), detail: t('card.noRelayHint'), lines: [], sample: true };
    }
    if (live !== 'error') return null;
    return {
      title: t('card.noData'),
      detail: t('card.noDataRetry'),
      lines: sourceLines(this.s.source, effectiveRelayUrl(this.s), this.adsbxKey, st.health, now),
      sample: true,
    };
  }

  private updateUi(now: number, obs: Observer): void {
    const st = this.feed.getStatus();
    const demo = this.isDemo();
    const live = this.liveState(now);
    const mapMode = this.s.mode === 'map';

    this.topbar.setCoord(fmtCoord(obs.lat, obs.lon));
    this.topbar.setLive(live);

    // Corners (the radar's and the map's show the same location and source).
    const [locMode, locDetail, locWarn] = this.locationText(obs);
    const problem = this.cardProblem(st, demo, live, now);
    const provider = st.provider && st.provider !== 'demo' ? st.provider : undefined;
    const srcName = demo
      ? t('status.sample')
      : problem
        ? t('corner.failed')
        : provider
          ? PROVIDERS[provider].label
          : t('corner.none');
    let updated = t('corner.none');
    if (st.lastOk !== undefined && (demo || provider)) {
      const ms = Math.max(0, now - st.lastOk);
      const ago = ms < 60_000 ? t('corner.ago', { s: Math.round(ms / 1000) }) : t('corner.agoLong', { t: fmtWait(ms) });
      updated = `${t('corner.updated')} ${ago}`;
    }
    const srcState = problem ? 'error' : live;
    const loading = !demo && (st.state === 'idle' || st.state === 'loading') && st.lastOk === undefined;

    if (mapMode) {
      this.mapCorners.setLocation(locMode, locDetail, locWarn);
      this.mapCorners.setSource(srcName, updated, srcState);
      // Counts of the aircraft in view.
      const stats = this.mapMode?.isActive ? this.mapMode.stats : null;
      this.mapCorners.setCount(stats?.inView ?? 0);
      this.filters.setCounts(stats?.counts ?? countByFilter([]));
      this.altSlider.setTicks(stats?.ticks ?? []);
      this.fitSlider();
      this.syncDetail(now);
      // The card stays hidden in map mode unless it has a data problem to explain.
      this.card.update({
        item: null,
        info: null,
        loading,
        problem,
        locked: false,
        route: null,
        inRange: true,
        headingDeg: null,
        compassOn: false,
        now,
      });
    } else {
      this.showRange();
      this.corners.setLocation(locMode, locDetail, locWarn);
      this.corners.setSource(srcName, updated, srcState);
      // Filter counts (aircraft inside the range).
      const rangeM = this.s.rangeM;
      const inRange = this.scene.filter((it) => it.distM <= rangeM).map((it) => it.tr.ac);
      this.filters.setCounts(countByFilter(inRange));

      // Target card.
      const hex = this.highlightHex;
      let item = hex ? this.scene.find((it) => it.tr.hex === hex) : undefined;
      if (!item && hex) {
        const tr = this.tracks.get(hex);
        if (tr?.active) item = buildScene([tr], this.tracks, obs, now, Infinity)[0];
      }
      const heading = this.headingTrue(obs);
      this.card.update({
        item: item ?? null,
        info: item ? targetInfo(item, obs) : null,
        loading,
        problem,
        locked: this.lockedHex !== null && this.lockedHex === hex,
        route: item ? this.routeOf(item.tr.ac, item.lat, item.lon) : null,
        inRange: item ? item.distM <= rangeM : true,
        headingDeg: heading,
        compassOn: this.compassOn,
        now,
      });
    }
    this.pollSelected(now);
    this.aptPanel.update(obs);

    this.footer.set(provider, demo, this.mapShown());
    this.sheet.tick(now);

    // Location problems get a banner; data problems are shown in the card.
    const openSettings = (): void => this.sheet.open();
    if (!this.session.loc && this.s.locMode === 'gps' && this.gps.state === 'denied') this.banner.set(t('msg.gpsDenied'), openSettings);
    else if (!this.session.loc && this.s.locMode === 'gps' && this.gps.state === 'unavailable' && !this.lastFix)
      this.banner.set(t('msg.gpsUnavailable'), openSettings);
    else this.banner.set(null);
  }
}
