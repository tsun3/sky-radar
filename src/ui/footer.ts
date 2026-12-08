import { PROVIDERS, type LiveProviderId } from '../data/providers';
import { getLang, t } from '../i18n';
import { el } from './dom';

/** Data-source credit (with link, as adsb.fi and adsb.lol require) and the coverage notice. */
export class Footer {
  readonly root: HTMLElement;
  private readonly data: HTMLElement;
  private key = '';

  constructor() {
    this.data = el('span', { class: 'f-data' });
    this.root = el(
      'footer',
      { class: 'footer' },
      this.data,
      el('span', { class: 'f-sep', text: '·', attrs: { 'aria-hidden': 'true' } }),
      el('span', { class: 'f-note', i18n: 'footer.notice' }),
    );
  }

  /** provider: the source of the data on screen (undefined before the first update). */
  set(provider: LiveProviderId | undefined, demo: boolean): void {
    const key = `${demo}|${provider}|${getLang()}`;
    if (key === this.key) return;
    this.key = key;
    if (demo) {
      this.data.replaceChildren(el('span', { class: 'f-sample', text: t('footer.sample') }));
      return;
    }
    const p = PROVIDERS[provider ?? 'adsbfi'];
    const link = el('a', { text: p.label, attrs: { href: p.homepage, target: '_blank', rel: 'noopener' } });
    const parts: Array<Node | string> = [`${t('footer.data')}: `, link];
    if (p.id === 'adsblol') parts.push(' (ODbL)');
    this.data.replaceChildren(...parts);
  }
}
