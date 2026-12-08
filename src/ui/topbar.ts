import { t, type MsgKey } from '../i18n';
import type { AppMode } from '../state/settings';
import { el, icon, ICONS, setText } from './dom';

export type LiveState = 'live' | 'sample' | 'stale' | 'error' | 'paused' | 'loading';

const STATE_KEY: Record<LiveState, MsgKey> = {
  live: 'status.live',
  sample: 'status.sample',
  stale: 'status.stale',
  error: 'status.error',
  paused: 'status.paused',
  loading: 'status.loading',
};

export interface TopBarHandlers {
  onLang(): void;
  onSettings(): void;
  /** Tap on the live indicator: show the state of the data sources. */
  onSource(): void;
  onMode(mode: AppMode): void;
}

/**
 * Title with the live indicator and observer coordinates under it, the
 * レーダー｜マップ switch, JA/EN and settings.
 */
export class TopBar {
  readonly root: HTMLElement;
  private readonly coord: HTMLElement;
  private readonly live: HTMLElement;
  private readonly liveText: HTMLElement;
  private readonly modeBtns = new Map<AppMode, HTMLButtonElement>();

  constructor(h: TopBarHandlers) {
    this.coord = el('span', { class: 'tb-coord' });
    this.liveText = el('span');
    this.live = el('button', { class: 'tb-live', attrs: { type: 'button' } }, el('i', { attrs: { 'aria-hidden': 'true' } }), this.liveText);
    this.live.addEventListener('click', h.onSource);

    const modes = el('div', { class: 'tb-mode', i18nAria: 'mode.switch', attrs: { role: 'group' } });
    modes.removeAttribute('title');
    for (const [mode, key] of [
      ['radar', 'mode.radar'],
      ['map', 'mode.map'],
    ] as const) {
      const b = el('button', { i18n: key, attrs: { type: 'button', 'aria-pressed': 'false', 'data-mode': mode } });
      b.addEventListener('click', () => h.onMode(mode));
      this.modeBtns.set(mode, b);
      modes.append(b);
    }

    const lang = el('button', {
      class: 'tb-btn tb-lang',
      i18n: 'lang.toggle',
      i18nAria: 'lang.toggleLabel',
      attrs: { type: 'button' },
    });
    lang.addEventListener('click', h.onLang);
    const gear = el('button', { class: 'tb-btn', i18nAria: 'btn.settings', attrs: { type: 'button' } }, icon(ICONS.gear, 20));
    gear.addEventListener('click', h.onSettings);

    this.root = el(
      'header',
      { class: 'topbar' },
      el(
        'div',
        { class: 'tb-left' },
        el('h1', { class: 'tb-title', i18n: 'app.title' }),
        el('div', { class: 'tb-sub' }, this.live, this.coord),
      ),
      modes,
      lang,
      gear,
    );
    this.setLive('loading');
  }

  setMode(mode: AppMode): void {
    for (const [m, b] of this.modeBtns) {
      b.classList.toggle('on', m === mode);
      b.setAttribute('aria-pressed', String(m === mode));
    }
  }

  setCoord(text: string): void {
    setText(this.coord, text);
  }

  setLive(state: LiveState): void {
    if (this.live.dataset.state !== state) this.live.dataset.state = state;
    const text = t(STATE_KEY[state]);
    setText(this.liveText, text);
    const label = t('a11y.sourceStatus', { s: text });
    if (this.live.getAttribute('aria-label') !== label) this.live.setAttribute('aria-label', label);
  }
}
