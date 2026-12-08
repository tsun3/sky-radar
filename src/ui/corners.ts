import { el, icon, ICONS, setTabular, setText } from './dom';

export interface CornerHandlers {
  onZoomIn(): void;
  onZoomOut(): void;
  onCompass(): void;
  onMap(): void;
}

/**
 * Instruments in the four corners of the radar stage:
 * TL range and ring spacing, TR zoom and compass buttons,
 * BL background map on/off and location/GPS accuracy, BR data source and last update.
 */
export class Corners {
  private readonly rng: HTMLElement;
  private readonly rngUnit: HTMLElement;
  private readonly ring: HTMLElement;
  private readonly loc: HTMLElement;
  private readonly acc: HTMLElement;
  private readonly src: HTMLElement;
  private readonly upd: HTMLElement;
  private readonly compassBtn: HTMLButtonElement;
  private readonly mapBtn: HTMLButtonElement;

  constructor(overlay: HTMLElement, h: CornerHandlers) {
    this.rng = el('span', { class: 'big' });
    this.rngUnit = el('span', { class: 'u' });
    this.ring = el('span');
    const tl = el(
      'div',
      { class: 'corner tl' },
      el('div', { class: 'v' }, this.rng, this.rngUnit),
      el('div', { class: 'k2' }, el('span', { i18n: 'corner.range' }), ' · ', el('span', { i18n: 'corner.ring' }), ' ', this.ring),
    );

    const zin = el('button', { class: 'ib', i18nAria: 'btn.zoomIn', attrs: { type: 'button' } }, icon(ICONS.plus, 20));
    const zout = el('button', { class: 'ib', i18nAria: 'btn.zoomOut', attrs: { type: 'button' } }, icon(ICONS.minus, 20));
    this.compassBtn = el(
      'button',
      { class: 'ib', i18nAria: 'btn.compass', attrs: { type: 'button', 'aria-pressed': 'false' } },
      icon(ICONS.compass, 22),
    );
    zin.addEventListener('click', h.onZoomIn);
    zout.addEventListener('click', h.onZoomOut);
    this.compassBtn.addEventListener('click', h.onCompass);
    const tr = el('div', { class: 'corner tr' }, zin, zout, this.compassBtn);

    this.mapBtn = el(
      'button',
      { class: 'ib map', i18nAria: 'btn.bgMap', attrs: { type: 'button', 'aria-pressed': 'false' } },
      icon(ICONS.map, 20),
    );
    this.mapBtn.addEventListener('click', h.onMap);
    this.loc = el('div', { class: 'k' });
    this.acc = el('div', { class: 'v2' });
    const bl = el('div', { class: 'corner bl' }, this.mapBtn, el('div', { class: 'txt' }, this.loc, this.acc));

    this.src = el('div', { class: 'v2' });
    this.upd = el('div', { class: 'k2' });
    const br = el('div', { class: 'corner br' }, el('div', { class: 'k', i18n: 'corner.source' }), this.src, this.upd);

    overlay.append(tl, tr, bl, br);
  }

  setRange(value: string, unit: string, ring: string): void {
    setTabular(this.rng, value);
    setText(this.rngUnit, unit);
    setTabular(this.ring, ring);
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

  /** Background map shown (button lit). */
  setMap(on: boolean): void {
    this.mapBtn.classList.toggle('on', on);
    this.mapBtn.setAttribute('aria-pressed', String(on));
  }

  setCompass(on: boolean): void {
    this.compassBtn.classList.toggle('on', on);
    this.compassBtn.setAttribute('aria-pressed', String(on));
  }
}
