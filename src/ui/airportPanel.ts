import { airportFullName, type Airport } from '../data/airportsJp';
import { haversine, initialBearing } from '../geo/geo';
import { compass16, t, type MsgKey } from '../i18n';
import { fmtDist, fmtElev } from '../i18n/format';
import { airportRadius, drawAirportSymbol } from '../radar/airportSymbol';
import type { Observer } from '../types';
import { el, icon, ICONS, setTabular, setText } from './dom';

export interface AirportPanelHandlers {
  /** × was tapped. */
  onClose(): void;
  /** Height over the bottom of the stage changed (0 = closed). */
  onHeight(px: number): void;
}

/**
 * What the airport is, in one line: kind (民間空港 / 基地 / 共用飛行場,
 * heliports), military operators and a coast guard air station.
 */
export function airportKindText(a: Airport): string {
  const parts: string[] = [];
  if (a.heliport && a.kind === 'civil') parts.push(t('apt.heliport'));
  else {
    parts.push(t(`apt.${a.kind}` as MsgKey));
    if (a.heliport) parts.push(t('apt.heliport'));
  }
  if (a.ops.length) parts.push(a.ops.map((o) => t(`op.${o}` as MsgKey)).join('・'));
  if (a.jcg) parts.push(t('apt.jcg'));
  return parts.join(' · ');
}

/** Codes as "HND / RJTT" (ICAO alone when there is no IATA code). */
export function airportCodesText(a: Airport): string {
  return a.iata ? `${a.iata} / ${a.icao}` : a.icao;
}

const SYM_PX = 24;

/**
 * Details of a tapped airport or base, kept low over the bottom of the radar
 * or the map: name, kind and operators, codes, elevation and the distance
 * and direction from the observer.
 */
export class AirportPanel {
  readonly root: HTMLElement;
  private readonly sym: HTMLCanvasElement;
  private readonly name: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly codes: HTMLElement;
  private readonly elev: HTMLElement;
  private readonly elevItem: HTMLElement;
  private readonly dist: HTMLElement;
  private current: Airport | null = null;
  /** Visible height over the bottom of the stage (0 = closed). */
  height = 0;

  constructor(private readonly h: AirportPanelHandlers) {
    this.sym = el('canvas', { class: 'ap-sym', attrs: { 'aria-hidden': 'true' } });
    this.name = el('h2', { class: 'ap-name' });
    this.kind = el('div', { class: 'ap-kind' });
    const close = el('button', { class: 'ib ap-close', i18nAria: 'btn.close', attrs: { type: 'button' } }, icon(ICONS.close, 20));
    close.addEventListener('click', () => this.h.onClose());
    this.codes = el('span', { class: 'ap-code' });
    this.elev = el('b');
    this.dist = el('b');
    this.elevItem = el('span', { class: 'ap-fact' }, el('small', { i18n: 'apt.elev' }), this.elev);
    this.root = el(
      'section',
      { class: 'apanel', i18nAria: 'apt.title', attrs: { hidden: '', role: 'region' } },
      el('div', { class: 'ap-head' }, this.sym, el('div', { class: 'ap-id' }, this.name, this.kind), close),
      el('div', { class: 'ap-facts' }, this.codes, this.elevItem, el('span', { class: 'ap-fact' }, el('small', { i18n: 'apt.dist' }), this.dist)),
    );
    new ResizeObserver(() => this.report()).observe(this.root);
  }

  get isOpen(): boolean {
    return this.current !== null;
  }

  /** ICAO code of the airport shown, or null. */
  get icao(): string | null {
    return this.current?.icao ?? null;
  }

  show(a: Airport, obs: Observer): void {
    const opening = this.current === null;
    this.current = a;
    this.root.dataset.kind = a.kind;
    this.render(obs);
    this.drawSymbol(a);
    if (opening) {
      this.root.hidden = false;
      this.root.classList.add('entering');
      requestAnimationFrame(() => this.root.classList.remove('entering'));
    }
    this.report();
  }

  /** Refresh what depends on the observer, the language and the units. */
  update(obs: Observer): void {
    if (this.current) this.render(obs);
  }

  close(): void {
    if (!this.current) return;
    this.current = null;
    this.root.hidden = true;
    this.report();
  }

  private render(obs: Observer): void {
    const a = this.current!;
    setText(this.name, airportFullName(a));
    setText(this.kind, airportKindText(a));
    setTabular(this.codes, airportCodesText(a));
    this.elevItem.hidden = a.elevFt === undefined;
    setTabular(this.elev, a.elevFt !== undefined ? fmtElev(a.elevFt) : '');
    const d = haversine(obs.lat, obs.lon, a.lat, a.lon);
    const brg = initialBearing(obs.lat, obs.lon, a.lat, a.lon);
    setTabular(this.dist, d < 50 ? fmtDist(d) : `${fmtDist(d)} ${compass16(brg)}`);
  }

  private drawSymbol(a: Airport): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const c = this.sym;
    c.width = Math.round(SYM_PX * dpr);
    c.height = Math.round(SYM_PX * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SYM_PX, SYM_PX);
    drawAirportSymbol(ctx, SYM_PX / 2, SYM_PX / 2, a, airportRadius(1) + 1.6);
  }

  private report(): void {
    const px = this.current ? this.root.offsetHeight : 0;
    if (px === this.height) return;
    this.height = px;
    this.h.onHeight(px);
  }
}
