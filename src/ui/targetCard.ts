import { colorRole, isEmergency, isHeli, isLow } from '../data/classify';
import { airlineLabel, callsignOf, operatorBadge, routeLong, routeShort } from '../data/identity';
import type { FlightRoute } from '../data/routes';
import { pointsSince } from '../data/tracks';
import { typeName } from '../data/typeNames';
import { signedDelta } from '../geo/geo';
import { compass16, getLang, t, type MsgKey } from '../i18n';
import { fmtAlt, fmtAngle, fmtDeg, fmtDist, fmtDuration, fmtNum, fmtSpeed, fmtVRate } from '../i18n/format';
import { COLORS } from '../radar/RadarView';
import type { SceneItem, TargetInfo } from '../radar/scene';
import type { Aircraft } from '../types';
import { el, setTabular, setText } from './dom';
import type { SourceLine } from './sourceStatus';

/** Why there is nothing to show, when it is not simply an empty sky. */
export interface CardProblem {
  title: string;
  /** Smaller line under the title, e.g. "自動で再試行しています". */
  detail: string;
  /** State of each data source. */
  lines: SourceLine[];
  /** Offer the sample data (not in demo mode). */
  sample: boolean;
}

export interface CardHandlers {
  /** Release the tapped aircraft. */
  onRelease(): void;
  onSettings(): void;
  /** Switch to the sample data. */
  onSample(): void;
}

export interface CardData {
  item: SceneItem | null;
  info: TargetInfo | null;
  /** No aircraft yet because the first answer is still on its way. */
  loading: boolean;
  /** Data cannot be fetched: shown instead of "no aircraft in range". */
  problem: CardProblem | null;
  /** Picked by a tap (true) or the automatic nearest aircraft (false). */
  locked: boolean;
  /** Departure and arrival (estimated), when known. */
  route: FlightRoute | null;
  /** Inside the radar range. */
  inRange: boolean;
  /** True heading of the phone, when the compass is on and has a reading. */
  headingDeg: number | null;
  compassOn: boolean;
  now: number;
}

type CellId = 'brg' | 'elv' | 'rng' | 'rel' | 'alt' | 'vs' | 'gs' | 'cpa';

const CELLS: Array<[CellId, MsgKey, MsgKey]> = [
  ['brg', 'code.brg', 'card.brg'],
  ['elv', 'code.elv', 'card.elv'],
  ['rng', 'code.rng', 'card.rng'],
  ['rel', 'code.rel', 'card.rel'],
  ['alt', 'code.alt', 'card.alt'],
  ['vs', 'code.vs', 'card.vs'],
  ['gs', 'code.gs', 'card.gs'],
  ['cpa', 'code.cpa', 'card.cpa'],
];

type MetaId = 'hex' | 'sqk' | 'trk' | 'rssi';
const META: Array<[MetaId, MsgKey]> = [
  ['hex', 'meta.hex'],
  ['sqk', 'meta.sqk'],
  ['trk', 'meta.trk'],
  ['rssi', 'meta.rssi'],
];

const EMG_KEYS: Record<string, MsgKey> = {
  '7500': 'emg.7500',
  '7600': 'emg.7600',
  '7700': 'emg.7700',
  general: 'emg.general',
  lifeguard: 'emg.lifeguard',
  minfuel: 'emg.minfuel',
  nordo: 'emg.nordo',
  unlawful: 'emg.unlawful',
  downed: 'emg.downed',
};

const SPARK_W = 112;
const SPARK_H = 40;
const SPARK_MS = 120_000;

/** "BOEING 787-9 Dreamliner" → "Boeing 787-9 Dreamliner". */
export function prettyDesc(desc: string | undefined): string | undefined {
  if (!desc) return undefined;
  return desc
    .split(' ')
    .map((w) => (/^[A-Z]{3,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w))
    .join(' ');
}

export function emergencyText(a: Aircraft): string {
  const k = (a.squawk && EMG_KEYS[a.squawk]) || (a.emergency && EMG_KEYS[a.emergency]);
  return t(k || 'badge.emg');
}

/** Selected (or nearest) aircraft: identity, badges, 2-minute altitude graph and the 4×2 read-out grid. */
export class TargetCard {
  readonly root: HTMLElement;
  private readonly tag: HTMLButtonElement;
  private readonly tagText: HTMLElement;
  private readonly call: HTMLElement;
  private readonly type: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly spark: HTMLCanvasElement;
  private readonly sparkCtx: CanvasRenderingContext2D;
  private readonly sparkAlt: HTMLElement;
  private readonly meta = new Map<MetaId, HTMLElement>();
  private readonly cells = new Map<CellId, { val: HTMLElement; sub: HTMLElement }>();
  private readonly emptyTitle: HTMLElement;
  private readonly emptyHint: HTMLElement;
  private readonly probTitle: HTMLElement;
  private readonly probDetail: HTMLElement;
  private readonly probList: HTMLElement;
  private readonly probSample: HTMLButtonElement;
  private badgeKey = '';
  private sparkKey = '';
  private probKey = '';
  private dpr = 1;

  constructor(h: CardHandlers) {
    this.tagText = el('span');
    this.tag = el('button', { class: 'card-tag', attrs: { type: 'button' } }, this.tagText);
    this.tag.addEventListener('click', () => {
      if (this.root.classList.contains('locked')) h.onRelease();
    });
    this.call = el('span', { class: 'card-call' });
    this.type = el('div', { class: 'card-type' });
    this.badges = el('div', { class: 'card-badges' });

    this.spark = el('canvas', { attrs: { 'aria-hidden': 'true' } });
    this.sparkCtx = this.spark.getContext('2d')!;
    this.sparkAlt = el('span', { class: 'v' });
    const sparkBox = el(
      'div',
      { class: 'card-spark' },
      el('div', { class: 'cap' }, el('span', { i18n: 'card.alt2min' }), this.sparkAlt),
      this.spark,
    );

    const meta = el('div', { class: 'card-meta' });
    for (const [id, key] of META) {
      const v = el('span', { class: 'mv' });
      this.meta.set(id, v);
      meta.append(el('span', { class: 'mi' }, el('b', { i18n: key }), v));
    }

    const grid = el('div', { class: 'card-grid' });
    for (const [id, code, name] of CELLS) {
      const val = el('div', { class: 'val' });
      const sub = el('div', { class: 'sub' });
      this.cells.set(id, { val, sub });
      grid.append(
        el(
          'div',
          { class: `cell c-${id}` },
          el('div', { class: 'lab' }, el('b', { i18n: code }), el('span', { i18n: name })),
          val,
          sub,
        ),
      );
    }

    this.emptyTitle = el('p', { class: 'e1' });
    this.emptyHint = el('p', { class: 'e2' });
    const empty = el('div', { class: 'card-empty' }, this.emptyTitle, this.emptyHint);

    // No data: what is wrong with each source, and a way out.
    this.probTitle = el('p', { class: 'p1' });
    this.probDetail = el('span', { class: 'p2' });
    this.probList = el('ul', { class: 'p-list' });
    const settings = el('button', { class: 'btn', i18n: 'msg.openSettings', attrs: { type: 'button' } });
    settings.addEventListener('click', () => h.onSettings());
    this.probSample = el('button', { class: 'btn ghost', i18n: 'card.showSample', attrs: { type: 'button' } });
    this.probSample.addEventListener('click', () => h.onSample());
    const problem = el(
      'div',
      { class: 'card-problem', attrs: { role: 'alert' } },
      el('div', { class: 'p-head' }, this.probTitle, this.probDetail),
      this.probList,
      el('div', { class: 'p-act' }, settings, this.probSample),
    );

    this.root = el(
      'section',
      { class: 'card is-empty', attrs: { 'aria-live': 'off' } },
      el(
        'div',
        { class: 'card-main' },
        el('div', { class: 'card-id' }, el('div', { class: 'card-top' }, this.tag, this.call), this.type, this.badges),
        sparkBox,
      ),
      meta,
      grid,
      empty,
      problem,
    );
  }

  update(d: CardData): void {
    const { item, info } = d;
    const none = !item || !info;
    const problem = none ? d.problem : null;
    this.root.classList.toggle('is-empty', none && !problem);
    this.root.classList.toggle('is-problem', !!problem);
    if (problem) this.showProblem(problem);
    else if (none) {
      setText(this.emptyTitle, t(d.loading ? 'card.loading' : 'card.empty'));
      setText(this.emptyHint, d.loading ? '' : t('card.emptyHint'));
    }
    if (!item || !info) {
      this.root.classList.remove('locked');
      return;
    }
    const a = item.tr.ac;
    const role = colorRole(a);
    if (this.root.dataset.role !== role) this.root.dataset.role = role;
    this.root.classList.toggle('locked', d.locked);

    // Identity.
    setText(this.tagText, d.locked ? `${t('card.locked')} ✕` : t('card.nearest'));
    this.tag.title = d.locked ? t('card.release') : '';
    this.tag.setAttribute('aria-label', d.locked ? `${t('card.locked')} — ${t('card.release')}` : t('card.nearest'));
    setText(this.call, callsignOf(a));
    // Airline first (全日空 · Boeing 777-300ER · JA791A).
    const model = typeName(a.typeCode) ?? prettyDesc(a.desc) ?? a.typeCode ?? t('card.unknownType');
    const airline = airlineLabel(a);
    const parts = airline ? [airline, model] : [model];
    // (Coast guard and police aircraft often send their registration as the callsign.)
    if (a.flight && a.reg && a.reg !== a.flight) parts.push(a.reg);
    if (a.ownOp) parts.push(a.ownOp);
    setText(this.type, parts.join(' · '));

    // Badges, with the route after an emergency (it is what people look for).
    const badges: Array<[string, string]> = [];
    if (isEmergency(a)) badges.push(['emg', emergencyText(a)]);
    if (d.route) badges.push(['route', routeShort(d.route, getLang())]);
    const op = operatorBadge(a);
    if (op) badges.push(op);
    if (isHeli(a)) badges.push(['heli', t('badge.heli')]);
    if (isLow(a)) badges.push(['low', t('badge.low')]);
    if (a.onGround) badges.push(['ground', t('badge.ground')]);
    if (!d.inRange) badges.push(['out', t('badge.outside')]);
    badges.push(['src', t(`source.${a.source}` as MsgKey)]);
    const bk = badges.map((b) => b.join(':')).join('|');
    if (bk !== this.badgeKey) {
      this.badgeKey = bk;
      this.badges.replaceChildren(
        ...badges.map(([k, text]) =>
          k === 'route' && d.route
            ? el(
                'span',
                { class: 'route', attrs: { title: routeLong(d.route) } },
                el('span', { text }),
                el('small', { text: t('route.estimated') }),
              )
            : el('span', { class: `badge b-${k}`, text }),
        ),
      );
    }

    // Meta line.
    setTabular(this.meta.get('hex')!, a.hex.toUpperCase());
    setTabular(this.meta.get('sqk')!, a.squawk ?? '—');
    setTabular(this.meta.get('trk')!, a.trackDeg !== undefined ? fmtDeg(a.trackDeg) : '—');
    setTabular(this.meta.get('rssi')!, a.rssi !== undefined ? fmtNum(a.rssi, 1, 1) : '—');

    // Grid.
    this.cell('brg', fmtDeg(info.brgDeg), compass16(info.brgDeg));
    this.cell('elv', info.elevDeg !== undefined ? fmtAngle(info.elevDeg, 1) : '—', '');
    this.cell('rng', fmtDist(info.distM), info.slantM !== undefined ? `↗ ${fmtDist(info.slantM)}` : '');
    this.relCell(d, info.brgDeg);
    this.cell('alt', a.onGround ? t('tag.ground') : fmtAlt(a.altFt), '');
    this.vsCell(a);
    this.cell('gs', fmtSpeed(a.gsKt), '');
    this.cpaCell(info);

    this.drawSpark(item, role, d.now);
  }

  private showProblem(p: CardProblem): void {
    const key = JSON.stringify(p);
    if (key === this.probKey) return;
    this.probKey = key;
    setText(this.probTitle, p.title);
    setText(this.probDetail, p.detail);
    this.probList.replaceChildren(
      ...p.lines.map((l) =>
        el('li', { class: `p-${l.state}` }, el('b', { text: l.label }), el('span', { text: l.text })),
      ),
    );
    this.probList.classList.toggle('long', p.lines.some((l) => l.id === 'adsbx'));
    this.probSample.hidden = !p.sample;
  }

  private cell(id: CellId, val: string, sub: string, dim = false): void {
    const c = this.cells.get(id)!;
    setTabular(c.val, val);
    c.val.classList.toggle('dim', dim);
    setTabular(c.sub, sub);
  }

  private relCell(d: CardData, brg: number): void {
    if (!d.compassOn) return this.cell('rel', t('card.compassOff'), '', true);
    if (d.headingDeg === null) return this.cell('rel', '—', '');
    const delta = signedDelta(d.headingDeg, brg);
    const abs = Math.round(Math.abs(delta));
    let text: string;
    if (abs <= 5) text = t('card.ahead');
    else if (abs >= 175) text = t('card.behind');
    else text = t(delta > 0 ? 'card.right' : 'card.left', { d: abs });
    this.cell('rel', text, '');
  }

  private vsCell(a: Aircraft): void {
    const v = a.vRateFpm;
    if (v === undefined || a.onGround) return this.cell('vs', '—', '');
    if (Math.abs(v) < 100) return this.cell('vs', t('card.level'), '');
    this.cell('vs', `${v > 0 ? '▲' : '▼'} ${fmtVRate(v)}`, '');
  }

  private cpaCell(info: TargetInfo): void {
    const c = info.cpa;
    if (!c) return this.cell('cpa', '—', '');
    if (c.receding) return this.cell('cpa', t('card.receding'), '', true);
    this.cell('cpa', fmtDist(c.distM), fmtDuration(c.tSec));
  }

  /** Altitude over the last 2 minutes. */
  private drawSpark(item: SceneItem, role: keyof typeof COLORS, now: number): void {
    const tr = item.tr;
    const a = tr.ac;
    setTabular(this.sparkAlt, a.onGround ? t('tag.ground') : fmtAlt(a.altFt));
    const pts = pointsSince(tr, now - SPARK_MS);
    const last = pts[pts.length - 1];
    const key = `${tr.hex}|${pts.length}|${last?.t}|${role}|${Math.floor(now / 5000)}`;
    if (key === this.sparkKey) return;
    this.sparkKey = key;

    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (dpr !== this.dpr || this.spark.width !== Math.round(SPARK_W * dpr)) {
      this.dpr = dpr;
      this.spark.width = Math.round(SPARK_W * dpr);
      this.spark.height = Math.round(SPARK_H * dpr);
      this.spark.style.width = `${SPARK_W}px`;
      this.spark.style.height = `${SPARK_H}px`;
    }
    const ctx = this.sparkCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SPARK_W, SPARK_H);

    // Base grid.
    ctx.strokeStyle = 'rgba(54,226,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.moveTo(0, Math.round(SPARK_H * f) + 0.5);
      ctx.lineTo(SPARK_W, Math.round(SPARK_H * f) + 0.5);
    }
    ctx.stroke();

    const series = pts.filter((p) => p.altFt !== undefined).map((p) => ({ t: p.t, v: p.altFt! }));
    if (a.altFt !== undefined || a.onGround) series.push({ t: now, v: a.onGround ? 0 : a.altFt! });
    if (series.length < 2) return;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of series) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    const minSpan = 600;
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const pad = 4;
    const x = (tm: number): number => ((tm - (now - SPARK_MS)) / SPARK_MS) * SPARK_W;
    const y = (v: number): number => pad + (1 - (v - lo) / (hi - lo)) * (SPARK_H - 2 * pad);

    const color = COLORS[role];
    const grad = ctx.createLinearGradient(0, 0, 0, SPARK_H);
    grad.addColorStop(0, `${color}55`);
    grad.addColorStop(1, `${color}00`);
    ctx.beginPath();
    ctx.moveTo(x(series[0].t), SPARK_H);
    for (const p of series) ctx.lineTo(x(p.t), y(p.v));
    ctx.lineTo(x(series[series.length - 1].t), SPARK_H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    series.forEach((p, i) => (i === 0 ? ctx.moveTo(x(p.t), y(p.v)) : ctx.lineTo(x(p.t), y(p.v))));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke();

    const end = series[series.length - 1];
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x(end.t) - 1.5, y(end.v), 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}
