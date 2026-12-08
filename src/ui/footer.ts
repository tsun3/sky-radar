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
  private readonly sep: HTMLElement;
  private readonly map: HTMLElement;
  private key = '';

  constructor() {
    this.data = el('span', { class: 'f-data' });
    this.map = el('span', { class: 'f-map' });
    this.sep = el('span', { class: 'f-sep', text: '·', attrs: { 'aria-hidden': 'true' } });
    // With the map on, its credits take a second line.
    this.root = el(
      'footer',
      { class: 'footer' },
      this.data,
      this.sep,
      el('span', { class: 'f-note', i18n: 'footer.notice' }),
      this.map,
    );
  }

  /**
   * provider: the source of the data on screen (undefined while there is none:
   * then no data credit is shown); map: whether the background map is shown.
   */
  set(provider: LiveProviderId | undefined, demo: boolean, map: boolean): void {
    const key = `${demo}|${provider}|${map}|${getLang()}`;
    if (key === this.key) return;
    this.key = key;
    if (demo) {
      this.data.replaceChildren(el('span', { class: 'f-sample', text: t('footer.sample') }));
    } else if (provider) {
      const p = PROVIDERS[provider];
      const parts: Array<Node | string> = [`${t('footer.data')}: `, link(p.label, p.homepage)];
      if (p.id === 'adsblol') parts.push(' (ODbL)');
      this.data.replaceChildren(...parts);
    } else {
      this.data.replaceChildren();
    }
    this.data.hidden = !demo && !provider;
    this.sep.hidden = this.data.hidden;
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
