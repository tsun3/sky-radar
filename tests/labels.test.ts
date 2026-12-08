import { describe, expect, it } from 'vitest';
import { placeLabels, type LabelRequest } from '../src/radar/labels';

const scope = { cx: 200, cy: 200, r: 190 };
const req = (id: string, x: number, y: number): LabelRequest => ({ id, x, y, w: 60, h: 26 });

function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('placeLabels', () => {
  it('prefers the upper right of the symbol', () => {
    const [p] = placeLabels([req('a', 150, 150)], [req('a', 150, 150)], scope, 10);
    expect(p.x).toBeGreaterThan(150);
    expect(p.y + p.h).toBeLessThan(150);
  });

  it('keeps labels from overlapping each other', () => {
    const reqs = [req('a', 150, 150), req('b', 160, 152), req('c', 140, 160)];
    const placed = placeLabels(reqs, reqs, scope, 10);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) expect(overlap(placed[i], placed[j])).toBe(false);
    }
  });

  it('moves off soft obstacles when another position is free, never onto hard ones', () => {
    const q = req('a', 150, 150);
    const ne = { x: 161, y: 113, w: 60, h: 26 };
    const [soft] = placeLabels([q], [q], scope, 10, { hard: [], soft: [ne] });
    expect(overlap(soft, ne)).toBe(false);
    const [hard] = placeLabels([q], [q], scope, 10, { hard: [ne], soft: [] });
    expect(overlap(hard, ne)).toBe(false);
  });

  it('always labels the selected aircraft with forceFirst', () => {
    // Symbols packed all around the selected one block every candidate position.
    const sel = req('sel', 200, 120);
    const crowd: LabelRequest[] = [];
    for (let dx = -60; dx <= 60; dx += 10) for (let dy = -50; dy <= 50; dy += 10) crowd.push(req(`s${dx},${dy}`, 200 + dx, 120 + dy));
    expect(placeLabels([sel], [sel, ...crowd], scope, 10)).toHaveLength(0);
    const forced = placeLabels([sel], [sel, ...crowd], scope, 10, undefined, true);
    expect(forced).toHaveLength(1);
    expect(forced[0].id).toBe('sel');
  });

  it('respects the maximum count', () => {
    const reqs = [req('a', 100, 300), req('b', 300, 100), req('c', 300, 300)];
    expect(placeLabels(reqs, reqs, scope, 2)).toHaveLength(2);
  });
});
