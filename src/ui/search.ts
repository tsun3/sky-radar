import { typeName } from '../data/typeNames';
import { t } from '../i18n';
import { fmtAlt, fmtDist } from '../i18n/format';
import type { Aircraft } from '../types';
import { el, icon, ICONS, setText } from './dom';

export interface SearchResult {
  ac: Aircraft;
  /** Display position. */
  lat: number;
  lon: number;
  /** Found by a worldwide lookup (not among the loaded aircraft). */
  world: boolean;
  /** Distance from the map centre (m). */
  distM: number;
}

export interface SearchHost {
  /** Loaded aircraft matching the query, best first. */
  local(query: string): SearchResult[];
  /** Why worldwide search is unavailable (demo data, no relay), or null. */
  worldOff(): string | null;
  /** Worldwide lookup, nearest to the map centre first. */
  world(query: string, signal: AbortSignal): Promise<{ results: SearchResult[]; failed: boolean }>;
  pick(r: SearchResult): void;
  /** The panel opened or closed. */
  onToggle(open: boolean): void;
}

/**
 * Search by callsign, registration, ICAO address or type (case and hyphens
 * ignored). Loaded aircraft are listed while typing; Enter or the button asks
 * adsb.fi / adsb.lol for exact matches anywhere in the world.
 */
export class SearchPanel {
  readonly root: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly status: HTMLElement;
  private readonly worldBtn: HTMLButtonElement;
  private readonly list: HTMLElement;
  private shown = false;
  private abort: AbortController | null = null;
  private localResults: SearchResult[] = [];
  private worldResults: SearchResult[] | null = null;
  private worldState: 'idle' | 'busy' | 'failed' | 'done' = 'idle';

  constructor(private readonly h: SearchHost) {
    this.input = el('input', {
      class: 'sp-input',
      attrs: {
        type: 'search',
        enterkeyhint: 'search',
        autocomplete: 'off',
        autocapitalize: 'characters',
        autocorrect: 'off',
        spellcheck: 'false',
        maxlength: '12',
      },
    });
    this.input.placeholder = t('search.placeholder');
    this.input.setAttribute('aria-label', t('search.title'));
    this.input.addEventListener('input', () => this.onInput());
    const form = el('form', { class: 'sp-form', attrs: { role: 'search' } }, icon(ICONS.search, 18), this.input);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.searchWorld();
    });
    const close = el('button', { class: 'ib sp-close', i18nAria: 'btn.close', attrs: { type: 'button' } }, icon(ICONS.close, 20));
    close.addEventListener('click', () => this.close());

    this.status = el('p', { class: 'sp-status', attrs: { role: 'status', 'aria-live': 'polite' } });
    this.worldBtn = el('button', { class: 'btn sp-world', i18n: 'search.world', attrs: { type: 'button' } });
    this.worldBtn.addEventListener('click', () => void this.searchWorld());
    this.list = el('div', { class: 'sp-list' });

    this.root = el(
      'section',
      { class: 'search-panel', attrs: { hidden: '', 'aria-label': t('search.title') } },
      el('div', { class: 'sp-bar' }, form, close),
      el('div', { class: 'sp-tools' }, this.status, this.worldBtn),
      this.list,
    );
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  get isOpen(): boolean {
    return this.shown;
  }

  open(): void {
    if (this.shown) return;
    this.shown = true;
    this.root.hidden = false;
    this.input.placeholder = t('search.placeholder');
    this.input.setAttribute('aria-label', t('search.title'));
    this.root.setAttribute('aria-label', t('search.title'));
    this.onInput();
    this.input.focus();
    this.h.onToggle(true);
  }

  close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.abort?.abort();
    this.abort = null;
    this.input.blur();
    this.root.hidden = true;
    this.h.onToggle(false);
  }

  private query(): string {
    return this.input.value.trim();
  }

  private onInput(): void {
    this.abort?.abort();
    this.abort = null;
    this.worldResults = null;
    this.worldState = 'idle';
    const q = this.query();
    this.localResults = q.replace(/[\s-]/g, '').length >= 2 ? this.h.local(q) : [];
    this.render();
  }

  private async searchWorld(): Promise<void> {
    const q = this.query();
    if (q.replace(/[\s-]/g, '').length < 2 || this.h.worldOff()) return;
    this.abort?.abort();
    const ctrl = new AbortController();
    this.abort = ctrl;
    this.worldState = 'busy';
    this.worldResults = null;
    this.render();
    try {
      const r = await this.h.world(q, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const loaded = new Set(this.localResults.map((x) => x.ac.hex));
      this.worldResults = r.results.filter((x) => !loaded.has(x.ac.hex));
      this.worldState = r.failed ? 'failed' : 'done';
    } catch {
      if (ctrl.signal.aborted) return;
      this.worldState = 'failed';
    }
    this.render();
  }

  private render(): void {
    const q = this.query();
    const enough = q.replace(/[\s-]/g, '').length >= 2;
    const off = this.h.worldOff();
    this.worldBtn.hidden = !!off || !enough || this.worldState === 'busy';
    let status = '';
    if (!enough) status = t('search.hint');
    else if (this.worldState === 'busy') status = t('search.searching');
    else if (this.worldState === 'failed') status = t('search.failed');
    else if (this.worldState === 'done' && this.localResults.length === 0 && (this.worldResults?.length ?? 0) === 0) status = t('search.none');
    else if (off) status = off;
    else if (this.worldState === 'idle') status = t('search.worldHint');
    setText(this.status, status);

    const nodes: HTMLElement[] = [];
    if (this.localResults.length > 0) {
      nodes.push(el('h3', { text: `${t('search.loaded')} (${this.localResults.length})` }));
      for (const r of this.localResults) nodes.push(this.row(r));
    }
    if (this.worldResults && this.worldResults.length > 0) {
      nodes.push(el('h3', { text: `${t('search.worldResults')} (${this.worldResults.length})` }));
      for (const r of this.worldResults) nodes.push(this.row(r));
    }
    if (enough && this.localResults.length === 0 && this.worldState === 'idle' && off) {
      nodes.push(el('p', { class: 'sp-empty', text: t('search.none') }));
    }
    this.list.replaceChildren(...nodes);
  }

  private row(r: SearchResult): HTMLElement {
    const a = r.ac;
    const sub = [a.typeCode && (typeName(a.typeCode) ?? a.typeCode), a.flight && a.reg && a.reg !== a.flight ? a.reg : undefined].filter(Boolean).join(' · ');
    const b = el(
      'button',
      { class: 'sp-row', attrs: { type: 'button' } },
      el('span', { class: 'sp-call', text: a.flight ?? a.reg ?? a.hex.toUpperCase() }),
      el('span', { class: 'sp-sub', text: sub || a.hex.toUpperCase() }),
      el('span', { class: 'sp-alt', text: a.onGround ? t('tag.ground') : fmtAlt(a.altFt) }),
      el('span', { class: 'sp-dist', text: fmtDist(r.distM) }),
    );
    b.addEventListener('click', () => {
      this.close();
      this.h.pick(r);
    });
    return b;
  }
}
