import type { Airport, AirportKind } from '../data/airportsJp';

/** Colours of airport symbols and names: civil in pale cyan, military in a soft red. */
export const APT_COLORS = {
  civil: '#cdeff8',
  base: '#ff8fa3',
  civilText: 'rgba(205,239,248,0.74)',
  baseText: 'rgba(255,150,170,0.78)',
} as const;

/** Symbol radius (CSS px) by rank: major airports a little larger. */
export function airportRadius(rank: 1 | 2 | 3): number {
  return rank === 1 ? 5.4 : rank === 2 ? 4.6 : 3.9;
}

/** Name colour for an airport's kind (joint airfields read as civil). */
export function airportTextColor(kind: AirportKind): string {
  return kind === 'base' ? APT_COLORS.baseText : APT_COLORS.civilText;
}

/**
 * One airport symbol, centred on (x, y) with radius r:
 *   civil airport ○ with a dot, military airfield ○ with a cross,
 *   joint civil–military ◐ (half pale, half red) with a dot, heliport ○ with an H.
 * A dark disc underneath keeps it readable over the map and trails.
 */
export function drawAirportSymbol(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  a: Pick<Airport, 'kind' | 'heliport'>,
  r: number,
): void {
  const civ = APT_COLORS.civil;
  const mil = APT_COLORS.base;
  const lw = r >= 5 ? 1.6 : r >= 4.4 ? 1.45 : 1.3;
  ctx.save();
  ctx.fillStyle = 'rgba(4,9,13,0.78)';
  ctx.beginPath();
  ctx.arc(x, y, r + lw, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  if (a.kind === 'joint') {
    ctx.strokeStyle = civ;
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.stroke();
    ctx.strokeStyle = mil;
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = a.kind === 'base' ? mil : civ;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const ink = a.kind === 'base' ? mil : civ;
  if (a.heliport) {
    // H
    const hh = r * 0.52;
    const hw = r * 0.4;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.1, lw - 0.25);
    ctx.beginPath();
    ctx.moveTo(x - hw, y - hh);
    ctx.lineTo(x - hw, y + hh);
    ctx.moveTo(x + hw, y - hh);
    ctx.lineTo(x + hw, y + hh);
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x + hw, y);
    ctx.stroke();
  } else if (a.kind === 'base') {
    // +
    const c = r * 0.5;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(x - c, y);
    ctx.lineTo(x + c, y);
    ctx.moveTo(x, y - c);
    ctx.lineTo(x, y + c);
    ctx.stroke();
  } else {
    ctx.fillStyle = a.kind === 'joint' ? '#ffffff' : ink;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.2, r * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
