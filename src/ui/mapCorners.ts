import { t, type MsgKey } from '../i18n';
import type { ColorMode } from '../map/colors';
import { el, icon, ICONS, setTabular, setText } from './dom';

export interface MapCornerHandlers {
  onSearch(): void;
  onZoomIn(): void;
  onZoomOut(): void;
  onColor(): void;
  onNorth(): void;
  onLocate(): void;
}

/** North arrow (red tip) for the reset button; the whole icon turns with the map. */
function northIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('aria-hidden', 'true');
  const n = document.createElementNS(ns, 'path');
  n.setAttribute('d', 'M12 3.5 15.2 12H8.8Z');
  n.setAttribute('fill', '#ff5c7a');
  const s = document.createElementNS(ns, 'path');
  s.setAttribute('d', 'M8.8 12h6.4L12 20.5Z');
  s.setAttribute('fill', 'currentColor');
  s.setAttribute('opacity', '0.75');
  svg.append(n, s);
  return svg;
}

/**
 * Instruments of map mode, in the same corners as the radar's:
 * TL scale and aircraft in view; TR search, zoom, colours and north;
 * BL back to the observer and GPS accuracy; BR data source and last update.
 */
export class MapCorners {
  private readonly scaleBar: HTMLElement;
  private readonly scaleText: HTMLElement;
  private readonly count: HTMLElement;
  private readonly loc: HTMLElement;
  private readonly acc: HTMLElement;
  private readonly src: HTMLElement;
  private readonly upd: HTMLElement;
  private readonly colorBtn: HTMLButtonElement;
  private readonly northBtn: HTMLButtonElement;
  private readonly northSvg: SVGSVGElement;
  private bearingKey = '';
  private readonly corners: Readonly<Record<'tl' | 'tr' | 'bl' | 'br', HTMLElement>>;

  constructor(overlay: HTMLElement, h: MapCornerHandlers) {
    this.scaleBar = el('i');
    this.scaleText = el('span');
    this.count = el('b');
    const tl = el(
      'div',
      { class: 'corner tl mtl' },
      el('div', { class: 'scale' }, this.scaleBar, this.scaleText),
      el('div', { class: 'k2' }, el('span', { i18n: 'map.inView' }), ' ', this.count),
    );

    const btn = (key: MsgKey, child: Node, fn: () => void, cls = 'ib'): HTMLButtonElement => {
      const b = el('button', { class: cls, i18nAria: key, attrs: { type: 'button' } }, child);
      b.addEventListener('click', fn);
      return b;
    };
    const search = btn('map.search', icon(ICONS.search, 21), h.onSearch);
    const zin = btn('btn.zoomIn', icon(ICONS.plus, 20), h.onZoomIn);
    const zout = btn('btn.zoomOut', icon(ICONS.minus, 20), h.onZoomOut);
    this.colorBtn = btn('map.colorAlt', el('span', { class: 'swatch', attrs: { 'aria-hidden': 'true' } }), h.onColor, 'ib color');
    this.northSvg = northIcon();
    this.northBtn = btn('map.north', this.northSvg, h.onNorth, 'ib north');
    this.northBtn.hidden = true;
    const tr = el('div', { class: 'corner tr mtr' }, search, zin, zout, this.colorBtn, this.northBtn);

    const locate = btn('map.locate', icon(ICONS.locate, 22), h.onLocate);
    this.loc = el('div', { class: 'k' });
    this.acc = el('div', { class: 'v2' });
    const bl = el('div', { class: 'corner bl' }, locate, el('div', { class: 'txt' }, this.loc, this.acc));

    this.src = el('div', { class: 'v2' });
    this.upd = el('div', { class: 'k2' });
    const br = el('div', { class: 'corner br' }, el('div', { class: 'k', i18n: 'corner.source' }), this.src, this.upd);

    overlay.append(tl, tr, bl, br);
    this.corners = { tl, tr, bl, br };
  }

  setScale(widthPx: number, label: string): void {
    const w = `${Math.round(widthPx)}px`;
    if (this.scaleBar.style.width !== w) this.scaleBar.style.width = w;
    setTabular(this.scaleText, label);
  }

  setCount(n: number): void {
    setTabular(this.count, t('map.count', { n }));
  }

  setLocation(mode: string, detail: string, warn: boolean): void {
    setText(this.loc, mode);
    setTabular(this.acc, detail);
    this.acc.classList.toggle('warn', warn);
  }

  setSource(name: string, updated: string, state: string): void {
    setText(this.src, name);
    setTabular(this.upd, updated);
    if (this.src.dataset.state !== state) this.src.dataset.state = state;
  }

  setColorMode(mode: ColorMode): void {
    if (this.colorBtn.dataset.mode === mode) return;
    this.colorBtn.dataset.mode = mode;
    const key = mode === 'alt' ? 'map.colorAlt' : 'map.colorType';
    this.colorBtn.dataset.i18nAria = key;
    this.colorBtn.setAttribute('aria-label', t(key));
    this.colorBtn.title = t(key);
  }

  /**
   * The bottom corners ride on top of the detail sheet. Above a tall (expanded)
   * sheet they would run into the top corners, so the sheet covers them instead.
   */
  fitSheet(sheetPx: number): void {
    const { tl, tr, bl, br } = this.corners;
    const h = bl.parentElement?.clientHeight ?? 0;
    if (h === 0) return; // radar mode: not shown
    const fits = (c: HTMLElement, above: HTMLElement): boolean =>
      h - sheetPx - 6 - c.offsetHeight >= above.offsetTop + above.offsetHeight + 4;
    bl.classList.toggle('covered', !fits(bl, tl));
    br.classList.toggle('covered', !fits(br, tr));
  }

  /** The north button appears while the map is turned, its arrow pointing north. */
  setBearing(deg: number): void {
    const rounded = Math.round(deg);
    const key = String(rounded);
    if (key === this.bearingKey) return;
    this.bearingKey = key;
    this.northBtn.hidden = Math.abs(((deg + 540) % 360) - 180) < 0.5;
    this.northSvg.style.transform = `rotate(${-rounded}deg)`;
  }
}
