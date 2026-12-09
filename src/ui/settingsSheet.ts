import { adsbxRemaining, type FeedStatus } from '../data/fetcher';
import { PROVIDERS } from '../data/providers';
import { declinationDeg } from '../geo/magnetic';
import { t, type Lang, type MsgKey } from '../i18n';
import { fmtNum, UNIT_LABEL, units, type Units } from '../i18n/format';
import { MAP_CREDITS } from '../map/style';
import { PRESETS } from '../state/presets';
import { cleanRelayUrl, defaultRelayUrl, INTERVAL_CHOICES, type Settings } from '../state/settings';
import type { LocationMode, Observer, SourceSetting } from '../types';
import { el, icon, ICONS } from './dom';
import { sourceLines } from './sourceStatus';

export interface SheetHost {
  settings(): Settings;
  /** Apply and persist a change; the sheet is re-rendered afterwards. */
  update(patch: Partial<Settings>): void;
  adsbxKey(): string;
  setAdsbxKey(key: string): void;
  /** Relay URL in use (the setting, else the built-in one). */
  relayUrl(): string;
  /** Sample data shown (setting or URL). */
  demo(): boolean;
  feedStatus(): FeedStatus;
  observer(): Observer;
  /** Current GPS status line, e.g. "精度 ±12 m". */
  gpsInfo(): string;
  toast(message: string): void;
}

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;

function section(titleKey: MsgKey, ...children: Array<Node | null>): HTMLElement {
  return el('section', { class: 'sec' }, el('h3', { i18n: titleKey }), ...children);
}

function segmented<T extends string>(
  items: ReadonlyArray<readonly [T, string]>,
  value: T,
  onPick: (v: T) => void,
  label?: string,
): HTMLElement {
  const wrap = el('div', { class: 'seg', attrs: label ? { role: 'group', 'aria-label': label } : { role: 'group' } });
  for (const [v, text] of items) {
    const b = el('button', { text, attrs: { type: 'button', 'aria-pressed': String(v === value) } });
    if (v === value) b.classList.add('on');
    b.addEventListener('click', () => {
      if (v !== value) onPick(v);
    });
    wrap.append(b);
  }
  return wrap;
}

function toggle(labelKey: MsgKey, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const input = el('input', { attrs: { type: 'checkbox', role: 'switch' } });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return el(
    'label',
    { class: 'switch' },
    el('span', { class: 'lbl', i18n: labelKey }),
    input,
    el('span', { class: 'track', attrs: { 'aria-hidden': 'true' } }),
  );
}

function field(label: string, control: HTMLElement): HTMLElement {
  return el('label', { class: 'field' }, el('span', { class: 'flabel', text: label }), control);
}

/** Tables the app carries or reads on demand: airlines and routes, airports, government and military aircraft. */
const DATA_CREDITS: ReadonlyArray<{ label: string; href: string }> = [
  { label: 'VRS standing data', href: 'https://github.com/vradarserver/standing-data' },
  { label: 'OurAirports', href: 'https://ourairports.com/data/' },
  { label: 'plane-alert-db', href: 'https://github.com/sdr-enthusiasts/plane-alert-db' },
  { label: 'ODbL 1.0', href: 'https://opendatacommons.org/licenses/odbl/1-0/' },
];

function hint(text: string, cls = 'hint'): HTMLElement {
  return el('p', { class: cls, text });
}

function textInput(value: string, attrs: Record<string, string> = {}): HTMLInputElement {
  const i = el('input', {
    attrs: { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs },
  });
  i.value = value;
  return i;
}

function button(key: MsgKey, cls: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { class: `btn ${cls}`, i18n: key, attrs: { type: 'button' } });
  b.addEventListener('click', onClick);
  return b;
}

/** README steps for putting the relay on Vercel (adsb.fi refuses the Cloudflare relay). */
const VERCEL_STEPS_URL = 'https://github.com/tsun3/sky-radar#2-中継を-vercel-に置く実データの表示に必要';

/** Settings bottom sheet (native <dialog>). Rebuilt on every open and after each change. */
export class SettingsSheet {
  readonly root: HTMLDialogElement;
  private readonly body: HTMLElement;
  /** Live state of the data sources; kept across re-renders and refreshed while open. */
  private readonly statusBox: HTMLElement;
  private statusKey = '';
  private sourceSec: HTMLElement | null = null;

  constructor(private readonly host: SheetHost) {
    const close = el('button', { class: 'tb-btn', i18nAria: 'btn.close', attrs: { type: 'button' } }, icon(ICONS.close, 20));
    close.addEventListener('click', () => this.close());
    this.body = el('div', { class: 'sheet-body' });
    this.statusBox = el('div', { class: 'src-status' });
    // showModal() focuses the title rather than ×: iOS Safari would draw the keyboard focus ring on × after a tap.
    this.root = el(
      'dialog',
      { class: 'sheet', attrs: { 'aria-labelledby': 'sheet-title' } },
      el('div', { class: 'sheet-head' }, el('h2', { i18n: 'settings.title', attrs: { id: 'sheet-title', tabindex: '-1', autofocus: '' } }), close),
      this.body,
    );
    // Tap on the backdrop closes the sheet.
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
  }

  get isOpen(): boolean {
    return this.root.open;
  }

  /** Open the sheet, at the top or at the data source section. */
  open(at: 'top' | 'source' = 'top'): void {
    this.render();
    if (!this.root.open) this.root.showModal();
    this.body.scrollTop = 0;
    if (at === 'source' && this.sourceSec) {
      this.body.scrollTop = this.sourceSec.getBoundingClientRect().top - this.body.getBoundingClientRect().top;
    }
  }

  /** Refresh the live parts (source status) while the sheet is open. */
  tick(now: number = Date.now()): void {
    if (this.root.open) this.fillStatus(now);
  }

  close(): void {
    if (this.root.open) this.root.close();
  }

  /** Re-render after a change, keeping the scroll position. */
  sync(): void {
    if (!this.root.open) return;
    const y = this.body.scrollTop;
    this.render();
    this.body.scrollTop = y;
  }

  private render(): void {
    const s = this.host.settings();
    this.statusKey = '';
    this.body.replaceChildren(
      this.location(s),
      this.source(s),
      this.interval(s),
      section('settings.demo', toggle('settings.demo', s.demo, (v) => this.host.update({ demo: v })), hint(t('settings.demoHint'))),
      section(
        'settings.map',
        toggle('settings.mapShow', s.map, (v) => this.host.update({ map: v })),
        hint(t('settings.mapHint')),
        toggle('settings.airports', s.airports, (v) => this.host.update({ airports: v })),
        hint(t('settings.airportsHint')),
      ),
      this.language(s),
      this.units(s),
      this.compass(s),
      this.credits(),
    );
  }

  private location(s: Settings): HTMLElement {
    const modes: Array<[LocationMode, string]> = [
      ['gps', t('settings.loc.gps')],
      ['preset', t('settings.loc.preset')],
      ['manual', t('settings.loc.manual')],
    ];
    const seg = segmented(modes, s.locMode, (m) => this.host.update({ locMode: m }), t('settings.location'));
    let detail: HTMLElement;
    if (s.locMode === 'gps') {
      detail = el('div', {}, hint(t('settings.gpsHint')), hint(this.host.gpsInfo(), 'status'));
    } else if (s.locMode === 'preset') {
      const sel = el('select');
      for (const p of PRESETS) {
        const o = el('option', { text: t(p.name), attrs: { value: p.id } });
        if (p.id === s.presetId) o.selected = true;
        sel.append(o);
      }
      sel.addEventListener('change', () => this.host.update({ presetId: sel.value }));
      detail = field(t('settings.place'), sel);
    } else {
      const lat = textInput(String(s.manual.lat), { inputmode: 'text', placeholder: '35.6812' });
      const lon = textInput(String(s.manual.lon), { inputmode: 'text', placeholder: '139.7671' });
      const alt = el('input', { attrs: { type: 'number', step: 'any', inputmode: 'decimal' } });
      alt.value = String(s.manual.altM);
      // Pasting "35.6812, 139.7671" (as copied from a map app) fills both fields.
      lat.addEventListener('input', () => {
        const m = lat.value.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (m) {
          lat.value = m[1];
          lon.value = m[2];
        }
      });
      const apply = button('settings.apply', 'primary', () => {
        const la = Number(lat.value);
        const lo = Number(lon.value);
        const am = alt.value.trim() === '' ? 0 : Number(alt.value);
        const okLat = lat.value.trim() !== '' && Number.isFinite(la) && Math.abs(la) <= 90;
        const okLon = lon.value.trim() !== '' && Number.isFinite(lo) && Math.abs(lo) <= 180;
        lat.classList.toggle('bad', !okLat);
        lon.classList.toggle('bad', !okLon);
        alt.classList.toggle('bad', !Number.isFinite(am));
        if (!okLat || !okLon || !Number.isFinite(am)) return;
        this.host.update({ manual: { lat: la, lon: lo, altM: am } });
        this.host.toast(t('settings.saved'));
      });
      detail = el(
        'div',
        { class: 'grid2' },
        field(t('settings.lat'), lat),
        field(t('settings.lon'), lon),
        field(t('settings.altM'), alt),
        el('div', { class: 'field end' }, apply),
      );
    }
    return section('settings.location', seg, detail);
  }

  private source(s: Settings): HTMLElement {
    const opts: Array<[SourceSetting, string]> = [
      ['auto', t('settings.source.auto')],
      ['adsbfi', PROVIDERS.adsbfi.label],
      ['adsblol', PROVIDERS.adsblol.label],
      ['adsbx', PROVIDERS.adsbx.label],
    ];
    const sel = el('select', { attrs: { 'aria-label': t('settings.source') } });
    for (const [v, text] of opts) {
      const o = el('option', { text, attrs: { value: v } });
      if (v === s.source) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener('change', () => this.host.update({ source: sel.value as SourceSetting }));

    const dflt = defaultRelayUrl();
    const relay = textInput(s.relayUrl, { type: 'url', inputmode: 'url', placeholder: dflt || 'https://sky-radar-relay.example.workers.dev' });
    const relaySave = button('settings.save', '', () => {
      this.host.update({ relayUrl: cleanRelayUrl(relay.value) });
      this.host.toast(t('settings.saved'));
    });

    const key = textInput(this.host.adsbxKey(), { type: 'password', placeholder: 'X-RapidAPI-Key' });
    const keySave = button('settings.save', '', () => {
      this.host.setAdsbxKey(key.value.trim());
      this.host.toast(t('settings.saved'));
      this.sync();
    });
    const keyClear = button('settings.clear', 'ghost', () => {
      this.host.setAdsbxKey('');
      this.sync();
    });

    this.fillStatus(Date.now());
    this.sourceSec = section(
      'settings.source',
      el('div', { class: 'sub first' }, el('span', { class: 'flabel', i18n: 'settings.status' }), this.statusBox),
      sel,
      el('div', { class: 'sub' }, el('span', { class: 'flabel', i18n: 'settings.relay' }), el('div', { class: 'row' }, relay, relaySave)),
      hint(`${t('settings.relayHint')} ${dflt ? t('settings.relayDefault', { u: dflt }) : t('settings.relayNone')}`),
      el('div', { class: 'sub' }, el('span', { class: 'flabel', i18n: 'settings.adsbxKey' }), el('div', { class: 'row' }, key, keySave, keyClear)),
      hint(t('settings.adsbxHint')),
    );
    return this.sourceSec;
  }

  /** One line per data source: state, quota left, and what to do when adsb.fi refuses the relay. */
  private fillStatus(now: number): void {
    const s = this.host.settings();
    const st = this.host.feedStatus();
    const demo = this.host.demo();
    const key = this.host.adsbxKey();
    const lines = demo ? [] : sourceLines(s.source, this.host.relayUrl(), key, st.health, now);
    for (const l of lines) {
      if (l.state === 'bad') continue;
      const left =
        l.id === 'adsbx' ? (key.trim() ? adsbxRemaining() : undefined) : st.quota?.provider === l.id ? st.quota.remaining : undefined;
      if (left !== undefined) l.text += ` · ${t('settings.quota', { n: fmtNum(left) })}`;
    }
    const blocked = !demo && lines.some((l) => l.id === 'adsbfi' && st.health.adsbfi?.problem === 'blocked');
    const sig = JSON.stringify([demo, lines, blocked, t('settings.statusDemo')]);
    if (sig === this.statusKey) return;
    this.statusKey = sig;
    const list = el(
      'ul',
      { class: lines.some((l) => l.id === 'adsbx') ? 'src-lines long' : 'src-lines' },
      ...lines.map((l) => el('li', { class: `s-${l.state}` }, el('b', { text: l.label }), el('span', { text: l.text }))),
    );
    this.statusBox.replaceChildren(
      ...(demo ? [hint(t('settings.statusDemo'), 'status')] : [list]),
      ...(blocked
        ? [
            hint(t('settings.blockedHint'), 'hint warn'),
            el('a', { class: 'btn setup-link', text: t('settings.setupLink'), attrs: { href: VERCEL_STEPS_URL, target: '_blank', rel: 'noopener' } }),
          ]
        : []),
    );
  }

  private interval(s: Settings): HTMLElement {
    const items = INTERVAL_CHOICES.map((v) => [String(v), t('settings.intervalSec', { s: v })] as const);
    return section(
      'settings.interval',
      segmented(items, String(s.intervalSec), (v) => this.host.update({ intervalSec: Number(v) }), t('settings.interval')),
    );
  }

  private language(s: Settings): HTMLElement {
    const items: Array<[Lang, string]> = [
      ['ja', t('lang.ja')],
      ['en', t('lang.en')],
    ];
    return section('settings.language', segmented(items, s.lang, (v) => this.host.update({ lang: v }), t('settings.language')));
  }

  private units(s: Settings): HTMLElement {
    const u = units();
    const pick = <K extends keyof Units>(k: K, v: Units[K]): void => this.host.update({ units: { ...units(), [k]: v } });
    const row = (labelKey: MsgKey, seg: HTMLElement): HTMLElement =>
      el('div', { class: 'unit-row' }, el('span', { class: 'flabel', i18n: labelKey }), seg);
    return section(
      'settings.units',
      toggle('settings.unitsDefault', s.units === null, (v) => this.host.update({ units: v ? null : units() })),
      row('settings.unitAlt', segmented([['m', UNIT_LABEL.m], ['ft', UNIT_LABEL.ft]], u.alt, (v) => pick('alt', v))),
      row('settings.unitSpeed', segmented([['kmh', UNIT_LABEL.kmh], ['kt', UNIT_LABEL.kt]], u.speed, (v) => pick('speed', v))),
      row('settings.unitDist', segmented([['km', UNIT_LABEL.km], ['nm', UNIT_LABEL.nm]], u.dist, (v) => pick('dist', v))),
    );
  }

  private compass(s: Settings): HTMLElement {
    const o = this.host.observer();
    const d = declinationDeg(o.lat, o.lon);
    return section(
      'settings.compass',
      toggle('settings.declination', s.declination, (v) => this.host.update({ declination: v })),
      hint(t('settings.declinationValue', { d: fmtNum(d, 1, 1) }), 'status'),
    );
  }

  private credits(): HTMLElement {
    const links = el('ul', { class: 'links' });
    const items = [...Object.values(PROVIDERS).map((p) => ({ label: p.label, href: p.homepage })), ...DATA_CREDITS, ...MAP_CREDITS];
    for (const c of items) {
      links.append(el('li', {}, el('a', { text: c.label, attrs: { href: c.href, target: '_blank', rel: 'noopener' } })));
    }
    return section(
      'settings.credits',
      hint(t('settings.creditsBody'), 'body'),
      links,
      hint(t('settings.version', { v: __APP_VERSION__, d: __BUILD_DATE__ }), 'ver'),
    );
  }
}
