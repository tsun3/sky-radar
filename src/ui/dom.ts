import { t, type MsgKey } from '../i18n';

type Child = Node | string | null | undefined | false;

export interface ElOptions {
  class?: string;
  /** Text content from the dictionary (kept up to date by translateTree). */
  i18n?: MsgKey;
  /** aria-label (and title) from the dictionary. */
  i18nAria?: MsgKey;
  attrs?: Record<string, string>;
  text?: string;
}

/** Create an element. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: ElOptions = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (opts.class) e.className = opts.class;
  if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) e.setAttribute(k, v);
  if (opts.i18n) {
    e.dataset.i18n = opts.i18n;
    e.textContent = t(opts.i18n);
  } else if (opts.text !== undefined) {
    e.textContent = opts.text;
  }
  if (opts.i18nAria) {
    e.dataset.i18nAria = opts.i18nAria;
    e.setAttribute('aria-label', t(opts.i18nAria));
    e.title = t(opts.i18nAria);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c);
  }
  return e;
}

/** Re-apply dictionary texts after a language change. */
export function translateTree(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((e) => {
    e.textContent = t(e.dataset.i18n as MsgKey);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((e) => {
    const s = t(e.dataset.i18nAria as MsgKey);
    e.setAttribute('aria-label', s);
    e.title = s;
  });
}

export function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/**
 * Set text with every digit in a fixed-width cell. Chakra Petch has no
 * tabular figures (no "tnum" feature), so tabular-nums is emulated this way.
 */
export function setTabular(e: HTMLElement, text: string): void {
  if (e.dataset.v === text) return;
  e.dataset.v = text;
  const nodes: Node[] = [];
  let buf = '';
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') {
      if (buf) nodes.push(document.createTextNode(buf));
      buf = '';
      const s = document.createElement('span');
      s.className = 'tn';
      s.textContent = ch;
      nodes.push(s);
    } else {
      buf += ch;
    }
  }
  if (buf) nodes.push(document.createTextNode(buf));
  e.replaceChildren(...nodes);
}

/** Inline SVG icon from a path string. */
export function icon(path: string, size = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.8');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}

export const ICONS = {
  gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z M19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7.3 7.3 0 0 1-2 1.2l-.3 2H11l-.3-2a7.3 7.3 0 0 1-2-1.2l-1.9.7L5 14.7l1.6-1.2a7.4 7.4 0 0 1 0-3L5 9.3l1.8-3.1 1.9.7a7.3 7.3 0 0 1 2-1.2L11 3.7h3.6l.3 2a7.3 7.3 0 0 1 2 1.2l1.9-.7 1.8 3.1-1.6 1.2a7.4 7.4 0 0 1 0 3Z',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8 4.8-2.2Z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  map: 'M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Z M9 4v13.5 M15 6.5V20',
  unlock: 'M7 11V8a5 5 0 0 1 9.6-1.9 M5 11h14v10H5Z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Z M15.3 15.3 20 20',
  locate: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M12 2.5v3 M12 18.5v3 M2.5 12h3 M18.5 12h3 M12 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z',
  follow: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M12 2.5v4 M12 17.5v4 M2.5 12h4 M17.5 12h4',
  chevron: 'M6 14.5l6-6 6 6',
};
