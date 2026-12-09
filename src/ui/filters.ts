import type { MsgKey } from '../i18n';
import type { FilterId } from '../types';
import { el, setTabular } from './dom';

const FILTERS: Array<[FilterId, MsgKey]> = [
  ['all', 'filter.all'],
  ['heli', 'filter.heli'],
  ['mil', 'filter.mil'],
  ['low', 'filter.low'],
  ['emg', 'filter.emg'],
];

/** すべて／ヘリ／官・軍／低空／緊急 with counts. */
export class FilterBar {
  readonly root: HTMLElement;
  private readonly items = new Map<FilterId, { btn: HTMLButtonElement; cnt: HTMLElement }>();

  constructor(onSelect: (f: FilterId) => void) {
    this.root = el('nav', { class: 'filters', attrs: { role: 'tablist' } });
    for (const [id, key] of FILTERS) {
      const cnt = el('b', { text: '0' });
      const btn = el('button', { attrs: { type: 'button', role: 'tab', 'data-f': id } }, el('span', { i18n: key }), cnt);
      btn.addEventListener('click', () => onSelect(id));
      this.items.set(id, { btn, cnt });
      this.root.append(btn);
    }
  }

  setActive(f: FilterId): void {
    for (const [id, { btn }] of this.items) {
      btn.classList.toggle('on', id === f);
      btn.setAttribute('aria-selected', String(id === f));
    }
  }

  setCounts(c: Record<FilterId, number>): void {
    for (const [id, { btn, cnt }] of this.items) {
      setTabular(cnt, String(c[id]));
      btn.classList.toggle('has', c[id] > 0);
    }
  }
}
