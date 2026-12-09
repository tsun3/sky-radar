export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelRequest {
  id: string;
  /** Symbol centre. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLabel extends Rect {
  id: string;
  /** Point on the label edge nearest the symbol, for the leader line. */
  ax: number;
  ay: number;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

/** Text already drawn on the scope. */
export interface Obstacles {
  /** Never covered (cardinal letters). */
  hard: readonly Rect[];
  /** Avoided when another position is free (ring labels, bearing numbers). */
  soft: readonly Rect[];
}

const GAP = 11;
const NO_OBSTACLES: Obstacles = { hard: [], soft: [] };

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function insideCircle(r: Rect, c: Circle): boolean {
  const corners: Array<[number, number]> = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x, r.y + r.h],
    [r.x + r.w, r.y + r.h],
  ];
  const rr = (c.r - 2) * (c.r - 2);
  return corners.every(([x, y]) => (x - c.cx) ** 2 + (y - c.cy) ** 2 <= rr);
}

/** Positions around a symbol, in order of preference. */
function candidates(q: LabelRequest): PlacedLabel[] {
  const { x, y, w, h } = q;
  const g = GAP;
  const far = 2 * GAP;
  const at = (lx: number, ly: number, ax: number, ay: number): PlacedLabel => ({ id: q.id, x: lx, y: ly, w, h, ax, ay });
  return [
    at(x + g, y - g - h, x + g, y - g), // NE
    at(x + g, y + g, x + g, y + g), // SE
    at(x - g - w, y - g - h, x - g, y - g), // NW
    at(x - g - w, y + g, x - g, y + g), // SW
    at(x + g + 3, y - h / 2, x + g + 3, y), // E
    at(x - g - 3 - w, y - h / 2, x - g - 3, y), // W
    at(x - w / 2, y - g - 4 - h, x, y - g - 4), // N
    at(x - w / 2, y + g + 4, x, y + g + 4), // S
    at(x + far, y - far - h, x + far, y - far), // far NE
    at(x + far, y + far, x + far, y + far), // far SE
    at(x - far - w, y - far - h, x - far, y - far), // far NW
    at(x - far - w, y + far, x - far, y + far), // far SW
  ];
}

/**
 * Greedy label placement. Requests must be sorted by priority (most important
 * first). Each label tries positions around its symbol and is skipped if all
 * of them collide with an earlier label, a symbol, drawn text or the scope edge.
 * With `forceFirst` the first request (the selected aircraft) always gets a label.
 */
export function placeLabels(
  reqs: readonly LabelRequest[],
  symbols: readonly LabelRequest[],
  bounds: Circle,
  max: number,
  obstacles: Obstacles = NO_OBSTACLES,
  forceFirst = false,
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const symbolRects: Array<Rect & { id: string }> = symbols.map((s) => ({ id: s.id, x: s.x - 7, y: s.y - 7, w: 14, h: 14 }));
  const centre: Rect = { x: bounds.cx - 8, y: bounds.cy - 8, w: 16, h: 16 };
  for (let i = 0; i < reqs.length && placed.length < max; i++) {
    const q = reqs[i];
    const cands = candidates(q);
    const free = (c: PlacedLabel, avoidSoft: boolean, avoidSymbols: boolean): boolean =>
      insideCircle(c, bounds) &&
      !overlaps(c, centre) &&
      !placed.some((p) => overlaps(c, p)) &&
      !obstacles.hard.some((o) => overlaps(c, o)) &&
      (!avoidSoft || !obstacles.soft.some((o) => overlaps(c, o))) &&
      (!avoidSymbols || !symbolRects.some((s) => s.id !== q.id && overlaps(c, s)));
    let pick = cands.find((c) => free(c, true, true)) ?? cands.find((c) => free(c, false, true));
    if (!pick && forceFirst && i === 0) {
      pick = cands.find((c) => free(c, false, false)) ?? cands.find((c) => insideCircle(c, bounds)) ?? cands[0];
    }
    if (pick) placed.push(pick);
  }
  return placed;
}

/** How many labels to show for a given range (fewer when zoomed out). */
export function maxLabelsForRange(rangeKm: number): number {
  if (rangeKm <= 5) return 24;
  if (rangeKm <= 20) return 18;
  if (rangeKm <= 50) return 14;
  if (rangeKm <= 100) return 10;
  return 8;
}

/** A fixed point (airport) whose label goes right beside its symbol. */
export interface PointLabelRequest {
  id: string;
  /** Symbol centre and radius. */
  x: number;
  y: number;
  r: number;
  /** Label size. */
  w: number;
  h: number;
}

/**
 * Labels beside fixed points such as airports, without leader lines: right of
 * the symbol, else left, above or below. Requests must be sorted by priority.
 * A label is skipped when every position collides with an earlier label,
 * another point's symbol, the cardinal letters, the observer or the scope edge;
 * bearing numbers and ring labels are avoided when another position is free.
 */
export function placePointLabels(
  reqs: readonly PointLabelRequest[],
  bounds: Circle,
  obstacles: Obstacles = NO_OBSTACLES,
): Array<Rect & { id: string }> {
  const placed: Array<Rect & { id: string }> = [];
  const symbols = reqs.map((q) => ({ id: q.id, x: q.x - q.r, y: q.y - q.r, w: 2 * q.r, h: 2 * q.r }));
  const centre: Rect = { x: bounds.cx - 8, y: bounds.cy - 8, w: 16, h: 16 };
  for (const q of reqs) {
    const g = q.r + 3;
    const cands: Array<Rect & { id: string }> = [
      { id: q.id, x: q.x + g, y: q.y - q.h / 2, w: q.w, h: q.h },
      { id: q.id, x: q.x - g - q.w, y: q.y - q.h / 2, w: q.w, h: q.h },
      { id: q.id, x: q.x - q.w / 2, y: q.y - g - q.h, w: q.w, h: q.h },
      { id: q.id, x: q.x - q.w / 2, y: q.y + g, w: q.w, h: q.h },
    ];
    const free = (c: Rect, avoidSoft: boolean): boolean =>
      insideCircle(c, bounds) &&
      !overlaps(c, centre) &&
      !placed.some((p) => overlaps(c, p)) &&
      !obstacles.hard.some((o) => overlaps(c, o)) &&
      (!avoidSoft || !obstacles.soft.some((o) => overlaps(c, o))) &&
      !symbols.some((s) => s.id !== q.id && overlaps(c, s));
    const pick = cands.find((c) => free(c, true)) ?? cands.find((c) => free(c, false));
    if (pick) placed.push(pick);
  }
  return placed;
}
