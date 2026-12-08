import { t } from '../i18n';
import { el, setText } from './dom';

/** Short-lived message at the bottom of the radar stage. */
export class Toaster {
  readonly root: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.root = el('div', { class: 'toast', attrs: { role: 'status', 'aria-live': 'polite' } });
  }

  show(message: string, ms = 3200): void {
    setText(this.root, message);
    this.root.classList.add('show');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.root.classList.remove('show'), ms);
  }
}

/** Persistent problem notice at the top of the radar stage (no relay, no data, no location). */
export class Banner {
  readonly root: HTMLElement;
  private readonly text: HTMLElement;
  private readonly action: HTMLElement;
  private onAction: (() => void) | null = null;
  private current: string | null = null;

  constructor() {
    this.text = el('span', { class: 'b-text' });
    this.action = el('span', { class: 'b-act', i18n: 'msg.openSettings' });
    this.root = el('button', { class: 'banner', attrs: { type: 'button', role: 'alert', hidden: '' } }, this.text, this.action);
    this.root.addEventListener('click', () => this.onAction?.());
  }

  /** Show a message (null hides the banner). With an action the banner opens it on tap. */
  set(message: string | null, onAction: (() => void) | null = null): void {
    this.onAction = onAction;
    this.action.hidden = !onAction;
    this.root.toggleAttribute('disabled', !onAction);
    if (message === this.current) return;
    this.current = message;
    if (message === null) {
      this.root.hidden = true;
      return;
    }
    setText(this.text, message);
    setText(this.action, t('msg.openSettings'));
    this.root.hidden = false;
  }
}
