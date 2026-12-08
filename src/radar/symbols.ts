import type { ShapeKind } from '../data/classify';

/** Airliner silhouette, nose up, ~16 px span. */
const JET = new Path2D(
  'M0 -8 L1.3 -5.6 L1.3 -2.2 L7.6 1.6 L7.6 3.1 L1.3 1.3 L1.0 5.0 L3.3 6.9 L3.3 8.0 L0 7.2 ' +
    'L-3.3 8.0 L-3.3 6.9 L-1.0 5.0 L-1.3 1.3 L-7.6 3.1 L-7.6 1.6 L-1.3 -2.2 L-1.3 -5.6 Z',
);

/** Delta-wing silhouette for military aircraft. */
const MIL = new Path2D('M0 -8.5 L2.1 -3 L7.4 4.4 L7.4 5.9 L1.6 3.9 L2.6 7.4 L0 6.4 L-2.6 7.4 L-1.6 3.9 L-7.4 5.9 L-7.4 4.4 L-2.1 -3 Z');

/** Helicopter body + tail boom. */
const HELI_BODY = new Path2D('M0 -5.2 C2.4 -5.2 2.9 -2.6 2.9 -0.8 C2.9 1.4 1.6 2.6 0.7 2.9 L0.5 8 L2.6 8 L2.6 9.2 L-2.6 9.2 L-2.6 8 L-0.5 8 L-0.7 2.9 C-1.6 2.6 -2.9 1.4 -2.9 -0.8 C-2.9 -2.6 -2.4 -5.2 0 -5.2 Z');

export interface SymbolStyle {
  color: string;
  alpha: number;
  scale: number;
}

/**
 * Draw an aircraft symbol at (x, y) rotated to `screenDeg` (0 = up, clockwise).
 * `t` (ms) animates the helicopter rotor.
 */
export function drawSymbol(
  ctx: CanvasRenderingContext2D,
  shape: ShapeKind,
  x: number,
  y: number,
  screenDeg: number,
  style: SymbolStyle,
  t: number,
  animate: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = style.alpha;
  ctx.fillStyle = style.color;
  ctx.strokeStyle = style.color;
  if (shape === 'unknown') {
    // Hollow diamond: heading unknown.
    ctx.lineWidth = 1.6;
    const s = 5 * style.scale;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s, 0);
    ctx.lineTo(0, s);
    ctx.lineTo(-s, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.rotate((screenDeg * Math.PI) / 180);
  ctx.scale(style.scale, style.scale);
  if (shape === 'heli') {
    ctx.fill(HELI_BODY);
    // Rotor disc and blades.
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = style.alpha * 0.55;
    ctx.beginPath();
    ctx.arc(0, -0.8, 7.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = style.alpha;
    const a = animate ? ((t / 120) % (Math.PI * 2)) : Math.PI / 4;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const ang = a + (i * Math.PI) / 2;
      const dx = Math.cos(ang) * 7.2;
      const dy = Math.sin(ang) * 7.2;
      ctx.moveTo(-dx, -0.8 - dy);
      ctx.lineTo(dx, -0.8 + dy);
    }
    ctx.stroke();
  } else {
    ctx.fill(shape === 'mil' ? MIL : JET);
  }
  ctx.restore();
}

/** Symbol scale by emitter category (heavier aircraft are drawn slightly larger). */
export function categoryScale(category: string | undefined): number {
  switch (category) {
    case 'A5':
    case 'A4':
      return 1.12;
    case 'A1':
    case 'A2':
    case 'B1':
    case 'B4':
    case 'B6':
      return 0.86;
    default:
      return 1;
  }
}
