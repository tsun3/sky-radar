import { PROVIDERS, type LiveProviderId } from '../data/providers';
import { getLang, t } from '../i18n';
import { MAP_CREDITS } from '../map/style';
import { el } from './dom';

function link(label: string, href: string): HTMLAnchorElement {
  return el('a', { text: label, attrs: { href, target: '_blank', rel: 'noopener' } });
}

/**
 * Credits (with links, as adsb.fi, adsb.lol and the map data require) and
 * the coverage notice.
 */
export class Footer {
  readonly root: HTMLElement;
  private readonly data: HTMLElement;
  private readonly map: HTMLElement;
  private key = '';

  constructor() {
    this.data = el('span', { class: 'f-data' });
    this.map = el('span', { class: 'f-map' });
    // With the map on, its credits take a second line.
    this.root = el(
      'footer',
      { class: 'footer' },
      this.data,
      el('span', { class: 'f-sep', text: '·', attrs: { 'aria-hidden': 'true' } }),
      el('span', { class: 'f-note', i18n: 'footer.notice' }),
      this.map,
    );
  }

  /**
   * provider: the source of the data on screen (undefined before the first update);
   * map: whether the background map is shown.
   */
  set(provider: LiveProviderId | undefined, demo: boolean, map: boolean): void {
    const key = `${demo}|${provider}|${map}|${getLang()}`;
    if (key === this.key) return;
    this.key = key;
    if (demo) {
      this.data.replaceChildren(el('span', { class: 'f-sample', text: t('footer.sample') }));
    } else {
      const p = PROVIDERS[provider ?? 'adsbfi'];
      const parts: Array<Node | string> = [`${t('footer.data')}: `, link(p.label, p.homepage)];
      if (p.id === 'adsblol') parts.push(' (ODbL)');
      this.data.replaceChildren(...parts);
    }
    this.root.classList.toggle('has-map', map);
    if (map) {
      const parts: Array<Node | string> = [`${t('footer.map')}: `];
      MAP_CREDITS.forEach((c, i) => parts.push(...(i ? [' '] : []), link(c.label, c.href)));
      this.map.replaceChildren(...parts);
    } else {
      this.map.replaceChildren();
    }
  }
}
