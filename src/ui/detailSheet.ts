import { colorRole, isEmergency, isHeli, isLow } from '../data/classify';
import { airlineLabel, callsignOf, operatorBadge, routeLong } from '../data/identity';
import { routeAirportCode, routeAirportName, type FlightRoute, type RouteAirport } from '../data/routes';
import { typeName } from '../data/typeNames';
import { haversine, initialBearing } from '../geo/geo';
import { compass16, t, type MsgKey } from '../i18n';
import { fmtAlt, fmtDeg, fmtDist, fmtSpeed, fmtVRate } from '../i18n/format';
import type { Aircraft, Observer } from '../types';
import { el, icon, ICONS, setTabular, setText } from './dom';
import { emergencyText, prettyDesc } from './targetCard';

export interface DetailHandlers {
  /** × or swipe down: release the aircraft. */
  onClose(): void;
  onFollow(on: boolean): void;
  /** Height of the sheet over the bottom of the map changed (0 = closed). */
  onHeight(px: number): void;
}

export interface DetailData {
  ac: Aircraft;
  /** Display position. */
  lat: number;
  lon: number;
  obs: Observer;
  /** Departure and arrival (estimated), when known. */
  route: FlightRoute | null;
}

type KeyId = 'alt' | 'gs' | 'dist' | 'brg';
type MoreId = 'flight' | 'airline' | 'reg' | 'type' | 'op' | 'from' | 'to' | 'remain' | 'vs' | 'sqk' | 'src' | 'trk' | 'hex';

/** Rows left out when they have nothing to say (no airline, no operator, no route). */
const OPTIONAL: ReadonlySet<MoreId> = new Set(['airline', 'op', 'from', 'to', 'remain']);

const KEYS: Array<[KeyId, MsgKey]> = [
  ['alt', 'detail.alt'],
  ['gs', 'detail.gs'],
  ['dist', 'detail.dist'],
  ['brg', 'detail.brg'],
];

const MORE: Array<[MoreId, MsgKey]> = [
  ['flight', 'detail.flight'],
  ['airline', 'detail.airline'],
  ['reg', 'detail.reg'],
  ['type', 'detail.type'],
  ['op', 'detail.operator'],
  ['from', 'detail.from'],
  ['to', 'detail.to'],
  ['remain', 'detail.remain'],
  ['vs', 'detail.vs'],
  ['sqk', 'detail.sqk'],
  ['src', 'detail.src'],
  ['trk', 'detail.trk'],
  ['hex', 'detail.hex'],
];

/** Drag distance (px) that switches between the low and the full sheet, or closes it. */
const SNAP_PX = 36;
const CLOSE_PX = 90;

/**
 * Bottom sheet for the aircraft tapped on the map. It opens low (identity
 * and four key values) and shows every field after a swipe up; 追跡 keeps the
 * aircraft centred above it. Room is left for Phase 4 (photo, route, 「見た！」).
 */
export class DetailSheet {
  readonly root: HTMLElement;
  private readonly grab: HTMLButtonElement;
  private readonly call: HTMLElement;
  private readonly type: HTMLElement;
  private readonly route: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly follow: HTMLButtonElement;
  private readonly followText: HTMLElement;
  private readonly more: HTMLElement;
  private readonly keys = new Map<KeyId, { val: HTMLElement; sub: HTMLElement }>();
  private readonly fields = new Map<MoreId, HTMLElement>();
  private readonly rows = new Map<MoreId, HTMLElement>();
  private shown = false;
  private expanded = false;
  private following = false;
  private badgeKey = '';
  /** Visible height over the bottom of the map (0 = closed). */
  height = 0;
  private drag: { id: number; y0: number; base: number; moved: boolean } | null = null;
  /** When the last drag ended: the click that follows it is not a tap. */
  private dragEndedAt = 0;

  constructor(private readonly h: DetailHandlers) {
    this.grab = el('button', { class: 'ds-grab', i18nAria: 'detail.toggle', attrs: { type: 'button', 'aria-expanded': 'false' } }, el('i'));
    this.grab.removeAttribute('title');
    this.call = el('h2', { class: 'ds-call' });
    this.type = el('div', { class: 'ds-type' });
    this.followText = el('span', { i18n: 'detail.follow' });
    this.follow = el(
      'button',
      { class: 'btn ds-follow', attrs: { type: 'button', 'aria-pressed': 'false' } },
      icon(ICONS.follow, 18),
      this.followText,
    );
    this.follow.addEventListener('click', () => this.h.onFollow(!this.following));
    const close = el('button', { class: 'ib ds-close', i18nAria: 'btn.close', attrs: { type: 'button' } }, icon(ICONS.close, 20));
    close.addEventListener('click', () => this.h.onClose());
    this.badges = el('div', { class: 'ds-badges', attrs: { hidden: '' } });
    this.route = el('div', { class: 'ds-route', attrs: { hidden: '' } });

    const keyRow = el('div', { class: 'ds-keys' });
    for (const [id, label] of KEYS) {
      const val = el('div', { class: 'val' });
      const sub = el('div', { class: 'sub' });
      this.keys.set(id, { val, sub });
      keyRow.append(el('div', { class: `ds-k k-${id}` }, el('div', { class: 'lab', i18n: label }), val, sub));
    }

    const grid = el('dl', { class: 'ds-grid' });
    for (const [id, label] of MORE) {
      const dd = el('dd');
      this.fields.set(id, dd);
      const row = el('div', { class: `ds-f f-${id}` }, el('dt', { i18n: label }), dd);
      this.rows.set(id, row);
      grid.append(row);
    }
    // Later: photo and 「見た！」 go here.
    const extra = el('div', { class: 'ds-extra', attrs: { hidden: '' } });
    this.more = el('div', { class: 'ds-more' }, grid, extra);

    this.root = el(
      'section',
      { class: 'dsheet', attrs: { hidden: '', 'aria-live': 'off' } },
      this.grab,
      el('div', { class: 'ds-head' }, el('div', { class: 'ds-id' }, this.call, this.type), this.follow, close),
      this.route,
      this.badges,
      keyRow,
      this.more,
    );

    this.grab.addEventListener('click', () => {
      if (performance.now() - this.dragEndedAt > 400) this.setExpanded(!this.expanded);
    });
    for (const target of [this.grab, this.root.querySelector<HTMLElement>('.ds-head')!]) {
      target.addEventListener('pointerdown', this.down);
    }
    this.root.addEventListener('pointermove', this.move);
    this.root.addEventListener('pointerup', this.up);
    this.root.addEventListener('pointercancel', this.up);
    new ResizeObserver(() => this.layout()).observe(this.root);
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** Open low (or keep the current height when already open). */
  open(): void {
    if (this.shown) return;
    this.shown = true;
    this.expanded = false;
    this.root.hidden = false;
    this.root.classList.add('entering');
    requestAnimationFrame(() => this.root.classList.remove('entering'));
    this.layout();
  }

  close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
    this.setFollowing(false);
    this.report(0);
  }

  setFollowing(on: boolean): void {
    this.following = on;
    this.follow.classList.toggle('on', on);
    this.follow.setAttribute('aria-pressed', String(on));
    this.followText.dataset.i18n = on ? 'detail.following' : 'detail.follow';
    setText(this.followText, t(on ? 'detail.following' : 'detail.follow'));
  }

  private setExpanded(on: boolean): void {
    this.expanded = on;
    this.grab.setAttribute('aria-expanded', String(on));
    this.layout();
  }

  /** Heights of the low and the full sheet (px). */
  private heights(): { peek: number; full: number } {
    const full = this.root.offsetHeight;
    const peek = Math.min(full, this.more.offsetTop + 4);
    return { peek, full };
  }

  private layout(): void {
    if (!this.shown) return;
    const { peek, full } = this.heights();
    const visible = this.expanded ? full : peek;
    this.root.style.transform = `translateY(${full - visible}px)`;
    this.report(visible);
  }

  private report(px: number): void {
    if (px === this.height) return;
    this.height = px;
    this.h.onHeight(px);
  }

  private down = (e: PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button:not(.ds-grab)')) return;
    const { peek, full } = this.heights();
    this.drag = { id: e.pointerId, y0: e.clientY, base: full - (this.expanded ? full : peek), moved: false };
  };

  private move = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      // Captured only once it is a drag, so that a tap still clicks the handle.
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        /* optional */
      }
    }
    this.root.classList.add('dragging');
    const { full } = this.heights();
    const y = Math.max(0, Math.min(full, d.base + dy));
    this.root.style.transform = `translateY(${y}px)`;
  };

  private up = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.root.classList.remove('dragging');
    this.drag = null;
    if (!d.moved) return;
    this.dragEndedAt = performance.now();
    const dy = e.clientY - d.y0;
    if (dy < -SNAP_PX) this.setExpanded(true);
    else if (dy > SNAP_PX && this.expanded) this.setExpanded(false);
    else if (dy > CLOSE_PX && !this.expanded) this.h.onClose();
    else this.layout();
  };

  update(d: DetailData): void {
    const a = d.ac;
    const role = colorRole(a);
    if (this.root.dataset.role !== role) this.root.dataset.role = role;
    setText(this.call, callsignOf(a));
    const model = typeName(a.typeCode) ?? prettyDesc(a.desc);
    const airline = airlineLabel(a);
    setText(this.type, [airline, a.typeCode, model].filter(Boolean).join(' · ') || t('card.unknownType'));
    this.showRoute(d.route);

    const badges: Array<[string, string]> = [];
    if (isEmergency(a)) badges.push(['emg', emergencyText(a)]);
    const opBadge = operatorBadge(a);
    if (opBadge) badges.push(opBadge);
    if (isHeli(a)) badges.push(['heli', t('badge.heli')]);
    if (isLow(a)) badges.push(['low', t('badge.low')]);
    if (a.onGround) badges.push(['ground', t('badge.ground')]);
    const bk = badges.map((b) => b.join(':')).join('|');
    if (bk !== this.badgeKey) {
      this.badgeKey = bk;
      this.badges.replaceChildren(...badges.map(([k, text]) => el('span', { class: `badge b-${k}`, text })));
      this.badges.hidden = badges.length === 0;
    }

    const distM = haversine(d.obs.lat, d.obs.lon, d.lat, d.lon);
    const brg = initialBearing(d.obs.lat, d.obs.lon, d.lat, d.lon);
    this.key('alt', a.onGround ? t('tag.ground') : fmtAlt(a.altFt), this.vsShort(a));
    this.key('gs', fmtSpeed(a.gsKt), '');
    this.key('dist', fmtDist(distM), '');
    this.key('brg', fmtDeg(brg), compass16(brg));

    this.field('flight', a.flight ?? '—');
    this.field('airline', airline ?? '');
    this.field('reg', a.reg ?? '—');
    const desc = prettyDesc(a.desc);
    this.field('type', [a.typeCode, typeName(a.typeCode) ?? desc].filter(Boolean).join(' · ') || '—');
    this.field('op', opBadge ? opBadge[1] : '');
    const r = d.route;
    const place = (x: RouteAirport): string => `${routeAirportName(x)}（${[x.iata, x.icao].filter(Boolean).join(' / ') || routeAirportCode(x)}）`;
    this.field('from', r ? place(r.from) : '');
    this.field('to', r ? place(r.to) : '');
    this.field('remain', r ? `${fmtDist(r.remainM)}（${t('route.estimated')}）` : '');
    this.field('vs', this.vsLong(a));
    this.field('sqk', a.squawk ?? '—');
    this.field('src', t(`source.${a.source}` as MsgKey));
    this.field('trk', a.trackDeg !== undefined ? `${fmtDeg(a.trackDeg)} ${compass16(a.trackDeg)}` : '—');
    this.field('hex', a.hex.toUpperCase());
  }

  private vsShort(a: Aircraft): string {
    const v = a.vRateFpm;
    if (v === undefined || a.onGround || Math.abs(v) < 100) return '';
    return `${v > 0 ? '▲' : '▼'} ${fmtVRate(v)}`;
  }

  private vsLong(a: Aircraft): string {
    const v = a.vRateFpm;
    if (v === undefined || a.onGround) return '—';
    if (Math.abs(v) < 100) return t('card.level');
    return t(v > 0 ? 'detail.climb' : 'detail.descend', { v: fmtVRate(v) });
  }

  private key(id: KeyId, val: string, sub: string): void {
    const k = this.keys.get(id)!;
    setTabular(k.val, val);
    setTabular(k.sub, sub);
  }

  /** Departure → arrival under the callsign (hidden when unknown). */
  private showRoute(r: FlightRoute | null): void {
    const text = r ? routeLong(r) : '';
    if (this.route.dataset.text === text) return;
    this.route.dataset.text = text;
    this.route.hidden = !r;
    if (r) {
      this.route.replaceChildren(el('span', { text }), el('small', { text: t('route.estimated') }));
      this.route.setAttribute('aria-label', t('route.label', { from: routeAirportName(r.from), to: routeAirportName(r.to) }));
    } else this.route.replaceChildren();
  }

  private field(id: MoreId, val: string): void {
    setTabular(this.fields.get(id)!, val);
    if (OPTIONAL.has(id)) {
      const row = this.rows.get(id)!;
      if (row.hidden !== (val === '')) row.hidden = val === '';
    }
  }
}
