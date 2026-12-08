export interface GestureHandlers {
  /** A tap at (x, y), in CSS px relative to the element. */
  onTap(x: number, y: number): void;
  /** Multiply the range by `factor` (> 1 zooms out). */
  onZoom(factor: number): void;
  /** A pinch or a run of wheel steps has ended. */
  onZoomEnd(): void;
}

/** Largest change one event may make (guards against jumps from stray events). */
const MAX_STEP = 2;
const TAP_SLOP_PX = 12;
const TAP_MAX_MS = 700;
const WHEEL_END_MS = 250;

/** Range factor for a pinch: fingers moving apart (larger distance) zoom in. */
export function pinchFactor(prevDist: number, dist: number): number {
  if (!(prevDist > 0) || !(dist > 0)) return 1;
  return Math.min(MAX_STEP, Math.max(1 / MAX_STEP, prevDist / dist));
}

/**
 * Range factor for a wheel event. A trackpad pinch arrives as a wheel event
 * with ctrlKey set and small deltas; a mouse wheel scrolls in larger steps.
 */
export function wheelFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const k = ctrlKey ? 0.01 : 0.002;
  return Math.min(MAX_STEP, Math.max(1 / MAX_STEP, Math.exp(px * k)));
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Taps and centre-anchored zoom on the radar: two-finger pinch (Pointer
 * Events), trackpad pinch and mouse wheel. A gesture that ever had two
 * fingers down never counts as a tap, so pinching cannot change the selection.
 */
export class Gestures {
  private readonly pts = new Map<number, Pt>();
  private tap: { id: number; x: number; y: number; t: number } | null = null;
  private multi = false;
  private pinchDist = 0;
  private wheelTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly el: HTMLElement,
    private readonly h: GestureHandlers,
  ) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel);
    el.addEventListener('lostpointercapture', this.cancel);
    el.addEventListener('wheel', this.wheel, { passive: false });
    // Safari's own pinch events would zoom the whole page.
    const block = (e: Event): void => e.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(type, block);
  }

  private local(e: PointerEvent): Pt {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private distance(): number {
    const [a, b] = this.pts.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private down = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = this.local(e);
    this.pts.set(e.pointerId, p);
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* capture is optional */
    }
    if (this.pts.size === 1) {
      this.multi = false;
      this.tap = { id: e.pointerId, x: p.x, y: p.y, t: performance.now() };
    } else {
      this.multi = true;
      this.tap = null;
      this.pinchDist = this.distance();
    }
  };

  private move = (e: PointerEvent): void => {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    const q = this.local(e);
    p.x = q.x;
    p.y = q.y;
    if (this.pts.size < 2) return;
    const d = this.distance();
    const f = pinchFactor(this.pinchDist, d);
    this.pinchDist = d;
    if (f !== 1) this.h.onZoom(f);
  };

  private up = (e: PointerEvent): void => {
    if (!this.pts.has(e.pointerId)) return;
    const wasPinch = this.pts.size >= 2;
    this.pts.delete(e.pointerId);
    if (wasPinch) {
      if (this.pts.size >= 2) this.pinchDist = this.distance();
      else this.h.onZoomEnd();
      return;
    }
    const tap = this.tap;
    this.tap = null;
    if (!tap || tap.id !== e.pointerId || this.multi) return;
    const q = this.local(e);
    if (Math.hypot(q.x - tap.x, q.y - tap.y) > TAP_SLOP_PX || performance.now() - tap.t > TAP_MAX_MS) return;
    this.h.onTap(q.x, q.y);
  };

  private cancel = (e: PointerEvent): void => {
    if (!this.pts.has(e.pointerId)) return;
    const wasPinch = this.pts.size >= 2;
    this.pts.delete(e.pointerId);
    this.tap = null;
    if (wasPinch && this.pts.size < 2) this.h.onZoomEnd();
  };

  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const f = wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey);
    if (f !== 1) this.h.onZoom(f);
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => this.h.onZoomEnd(), WHEEL_END_MS);
  };
}
