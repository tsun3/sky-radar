import { FT_TO_M } from '../geo/geo';
import { t, type MsgKey } from '../i18n';
import { fmtAlt, units } from '../i18n/format';
import { altGradientCss, type ColorMode } from '../map/colors';
import type { AltTick } from '../map/mapMode';
import { el, setText } from './dom';

export interface AltSliderHandlers {
  /** The range changed; `final` once the thumb is let go (save then). */
  onChange(minFt: number, maxFt: number | null, final: boolean): void;
}

type Thumb = 'min' | 'max';

/** Top of the scale (ft) and the step thumbs move in: 12,000 m by 100 m, or 40,000 ft by 500 ft. */
export function altScale(): { topFt: number; stepFt: number; metric: boolean } {
  const metric = units().alt === 'm';
  return metric ? { topFt: 12_000 / FT_TO_M, stepFt: 100 / FT_TO_M, metric } : { topFt: 40_000, stepFt: 500, metric };
}

/** Thumb value (ft) for a position on the scale (0 bottom … 1 top), on the step grid. */
export function altAt(fraction: number): number {
  const { topFt, stepFt } = altScale();
  const f = Math.min(1, Math.max(0, fraction));
  return Math.min(topFt, Math.round((f * topFt) / stepFt) * stepFt);
}

/**
 * Vertical altitude range on the left edge of the map. Two thumbs: the lower
 * one at the bottom includes aircraft on the ground, the upper one at the top
 * means "and above". The bar doubles as the altitude colour legend and shows
 * a tick for every aircraft in view, like the radar's altitude tape.
 */
export class AltSlider {
  readonly root: HTMLElement;
  private readonly rail: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly dimTop: HTMLElement;
  private readonly dimBottom: HTMLElement;
  private readonly labels: HTMLElement;
  private readonly ticks: HTMLCanvasElement;
  private readonly ticksCtx: CanvasRenderingContext2D;
  private readonly thumbs: Record<Thumb, { el: HTMLElement; val: HTMLElement }>;
  private minFt = 0;
  private maxFt: number | null = null;
  private drag: { thumb: Thumb; id: number } | null = null;
  private tickData: AltTick[] = [];
  private tickKey = '';
  private scaleKey = '';
  private colorMode: ColorMode = 'alt';
  private dpr = 1;

  constructor(private readonly h: AltSliderHandlers) {
    this.bar = el('div', { class: 'as-bar' });
    this.dimTop = el('div', { class: 'as-dim top' });
    this.dimBottom = el('div', { class: 'as-dim bottom' });
    this.ticks = el('canvas', { class: 'as-ticks', attrs: { 'aria-hidden': 'true' } });
    this.ticksCtx = this.ticks.getContext('2d')!;
    this.labels = el('div', { class: 'as-labels', attrs: { 'aria-hidden': 'true' } });
    const mk = (thumb: Thumb, key: MsgKey): { el: HTMLElement; val: HTMLElement } => {
      const val = el('span', { class: 'as-val' });
      const e = el(
        'div',
        { class: `as-thumb ${thumb}`, i18nAria: key, attrs: { role: 'slider', tabindex: '0', 'aria-orientation': 'vertical' } },
        val,
      );
      e.removeAttribute('title');
      e.addEventListener('pointerdown', (ev) => this.down(ev, thumb));
      e.addEventListener('keydown', (ev) => this.key(ev, thumb));
      return { el: e, val };
    };
    this.thumbs = { min: mk('min', 'alt.min'), max: mk('max', 'alt.max') };
    this.rail = el('div', { class: 'as-rail' }, this.bar, this.dimTop, this.dimBottom, this.ticks, this.thumbs.max.el, this.thumbs.min.el);
    this.rail.addEventListener('pointerdown', (ev) => {
      if (ev.target === this.rail || ev.target === this.bar || ev.target === this.ticks || (ev.target as HTMLElement).classList.contains('as-dim')) {
        this.railDown(ev);
      }
    });
    this.rail.addEventListener('pointermove', this.move);
    this.rail.addEventListener('pointerup', this.up);
    this.rail.addEventListener('pointercancel', this.up);
    this.root = el('div', { class: 'alt-slider', i18nAria: 'alt.range', attrs: { role: 'group' } }, this.rail, this.labels);
    this.root.removeAttribute('title');
    new ResizeObserver(() => this.resizeTicks()).observe(this.rail);
    this.refresh();
  }

  /** Values from the settings. */
  set(minFt: number, maxFt: number | null): void {
    const { topFt } = altScale();
    this.minFt = Math.max(0, Math.min(minFt, topFt));
    this.maxFt = maxFt === null || maxFt >= topFt - 1 ? null : Math.max(maxFt, this.minFt);
    this.place();
  }

  setColorMode(mode: ColorMode): void {
    if (mode === this.colorMode) return;
    this.colorMode = mode;
    this.refresh();
  }

  /** Redraw the scale (units or language changed). */
  refresh(): void {
    const { topFt, metric } = altScale();
    const key = `${metric}|${this.colorMode}`;
    if (key !== this.scaleKey) {
      this.scaleKey = key;
      this.bar.style.background = this.colorMode === 'alt' ? altGradientCss(topFt) : 'rgba(54,226,255,0.45)';
      const n = metric ? 6 : 4;
      const nodes: HTMLElement[] = [];
      for (let i = 0; i <= n; i++) {
        const v = String(metric ? i * 2 : i * 10);
        const label = i === n ? `${v} ${metric ? 'km' : 'kft'}` : v;
        const s = el('span', { text: label });
        s.style.bottom = `${(i / n) * 100}%`;
        nodes.push(s);
      }
      this.labels.replaceChildren(...nodes);
    }
    this.set(this.minFt, this.maxFt);
    this.tickKey = '';
    this.drawTicks();
  }

  setTicks(ticks: AltTick[]): void {
    this.tickData = ticks;
    this.drawTicks();
  }

  private frac(ft: number | null): number {
    if (ft === null) return 1;
    return Math.min(1, Math.max(0, ft / altScale().topFt));
  }

  private valueText(thumb: Thumb): string {
    const { topFt } = altScale();
    if (thumb === 'min') return this.minFt <= 0 ? t('alt.ground') : fmtAlt(this.minFt);
    return this.maxFt === null ? t('alt.above', { v: fmtAlt(topFt) }) : fmtAlt(this.maxFt);
  }

  private place(): void {
    const fMin = this.frac(this.minFt <= 0 ? 0 : this.minFt);
    const fMax = this.frac(this.maxFt);
    this.thumbs.min.el.style.bottom = `${fMin * 100}%`;
    this.thumbs.max.el.style.bottom = `${fMax * 100}%`;
    this.dimBottom.style.height = `${fMin * 100}%`;
    this.dimTop.style.height = `${(1 - fMax) * 100}%`;
    const { topFt, stepFt } = altScale();
    for (const thumb of ['min', 'max'] as const) {
      const { el: e, val } = this.thumbs[thumb];
      const text = this.valueText(thumb);
      setText(val, text);
      e.setAttribute('aria-valuetext', text);
      e.setAttribute('aria-valuemin', '0');
      e.setAttribute('aria-valuemax', String(Math.round(topFt)));
      const now = thumb === 'min' ? this.minFt : (this.maxFt ?? topFt);
      e.setAttribute('aria-valuenow', String(Math.round(now)));
    }
    this.root.classList.toggle('narrowed', this.minFt > 0 || this.maxFt !== null);
    this.root.dataset.step = String(stepFt);
  }

  /** Move a thumb to a value, keeping the lower one below the upper one. */
  private setThumb(thumb: Thumb, ft: number, final: boolean): void {
    const { topFt, stepFt } = altScale();
    if (thumb === 'min') {
      const ceiling = (this.maxFt ?? topFt) - stepFt;
      this.minFt = Math.max(0, Math.min(ft, ceiling));
    } else {
      const v = Math.max(ft, this.minFt + stepFt);
      this.maxFt = v >= topFt - 1 ? null : v;
    }
    this.place();
    this.h.onChange(this.minFt, this.maxFt, final);
  }

  private fractionAt(clientY: number): number {
    const r = this.rail.getBoundingClientRect();
    return 1 - (clientY - r.top) / Math.max(1, r.height);
  }

  private down(ev: PointerEvent, thumb: Thumb): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.drag = { thumb, id: ev.pointerId };
    this.root.classList.add('dragging');
    this.thumbs[thumb].el.classList.add('active');
    try {
      this.rail.setPointerCapture(ev.pointerId);
    } catch {
      /* optional */
    }
  }

  private railDown(ev: PointerEvent): void {
    ev.preventDefault();
    const f = this.fractionAt(ev.clientY);
    const dMin = Math.abs(f - this.frac(this.minFt));
    const dMax = Math.abs(f - this.frac(this.maxFt));
    const thumb: Thumb = dMin < dMax || (dMin === dMax && f < this.frac(this.minFt)) ? 'min' : 'max';
    this.down(ev, thumb);
    this.setThumb(thumb, altAt(f), false);
  }

  private move = (ev: PointerEvent): void => {
    if (!this.drag || ev.pointerId !== this.drag.id) return;
    this.setThumb(this.drag.thumb, altAt(this.fractionAt(ev.clientY)), false);
  };

  private up = (ev: PointerEvent): void => {
    if (!this.drag || ev.pointerId !== this.drag.id) return;
    const thumb = this.drag.thumb;
    this.drag = null;
    this.root.classList.remove('dragging');
    this.thumbs[thumb].el.classList.remove('active');
    this.h.onChange(this.minFt, this.maxFt, true);
  };

  private key(ev: KeyboardEvent, thumb: Thumb): void {
    const { topFt, stepFt } = altScale();
    const cur = thumb === 'min' ? this.minFt : (this.maxFt ?? topFt);
    let next: number;
    switch (ev.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = cur + stepFt;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = cur - stepFt;
        break;
      case 'PageUp':
        next = cur + stepFt * 10;
        break;
      case 'PageDown':
        next = cur - stepFt * 10;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = topFt;
        break;
      default:
        return;
    }
    ev.preventDefault();
    this.setThumb(thumb, altAt(next / topFt), true);
  }

  private resizeTicks(): void {
    const r = this.ticks.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.ticks.width = Math.max(1, Math.round(r.width * this.dpr));
    this.ticks.height = Math.max(1, Math.round(r.height * this.dpr));
    this.tickKey = '';
    this.drawTicks();
  }

  private drawTicks(): void {
    const w = this.ticks.width / this.dpr;
    const h = this.ticks.height / this.dpr;
    const key = `${w}|${h}|${this.scaleKey}|${this.tickData.map((k) => `${Math.round(k.ft / 50)}${k.color}${k.selected ? 1 : 0}`).join(',')}`;
    if (key === this.tickKey) return;
    this.tickKey = key;
    const ctx = this.ticksCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { topFt } = altScale();
    let sel: AltTick | undefined;
    ctx.globalAlpha = 0.85;
    for (const k of this.tickData) {
      if (k.selected) {
        sel = k;
        continue;
      }
      const y = h - Math.min(1, k.ft / topFt) * h;
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.moveTo(w - 7, y - 2.5);
      ctx.lineTo(w - 1.5, y);
      ctx.lineTo(w - 7, y + 2.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (sel) {
      const y = h - Math.min(1, sel.ft / topFt) * h;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(w - 10, y - 4.5);
      ctx.lineTo(w - 0.5, y);
      ctx.lineTo(w - 10, y + 4.5);
      ctx.closePath();
      ctx.fill();
    }
  }
}
