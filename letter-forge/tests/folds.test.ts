import { describe, expect, test } from 'bun:test';
import {
  boxCorners,
  centroid,
  containsPoint,
  outsideToInside,
  polygonArea,
  polygonContainsBox,
  polygonsIntersect,
} from '../src/folds/geometry.ts';
import { FOLDS, foldById, layoutFor } from '../src/folds/index.ts';
import { TURN_OVER, type FoldLayout, type Panel } from '../src/folds/types.ts';
import { A4_PAPER, emptyLetter, LETTER_PAPER, type Paper } from '../src/model.ts';

const ODD: Paper = { id: 'custom', width: 182.5, height: 251 };
const PAPERS = [LETTER_PAPER, A4_PAPER, ODD];

const side = (l: FoldLayout, s: 'inside' | 'outside') => l.panels.filter((p) => p.side === s);
const regionBox = (r: { x: number; y: number; width: number; height: number; rotation: number }) => ({ ...r });

/** A panel's polygon turned back by its `upright`, so its reading frame is axis aligned. */
function readingSize(p: Panel): { width: number; height: number } {
  const c = centroid(p.polygon);
  const r = (p.upright * Math.PI) / 180;
  const pts = p.polygon.map((q) => ({
    x: (q.x - c.x) * Math.cos(r) + (q.y - c.y) * Math.sin(r),
    y: -(q.x - c.x) * Math.sin(r) + (q.y - c.y) * Math.cos(r),
  }));
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

for (const fold of FOLDS) {
  for (const paper of PAPERS) {
    describe(`${fold.id} on ${paper.id} ${paper.width}×${paper.height}`, () => {
      const layout = fold.layout(paper);
      const sheet = [
        { x: 0, y: 0 },
        { x: paper.width, y: 0 },
        { x: paper.width, y: paper.height },
        { x: 0, y: paper.height },
      ];

      test('the panels of each side tile the sheet', () => {
        for (const s of ['inside', 'outside'] as const) {
          const panels = side(layout, s);
          const area = panels.reduce((sum, p) => sum + polygonArea(p.polygon), 0);
          expect(area).toBeCloseTo(paper.width * paper.height, 6);
          for (const p of panels) {
            for (const q of p.polygon) expect(containsPoint(sheet, q, 1e-6)).toBe(true);
          }
          for (let i = 0; i < panels.length; i++) {
            for (let j = i + 1; j < panels.length; j++) {
              expect(polygonsIntersect(panels[i].polygon, panels[j].polygon, 1e-6)).toBe(false);
            }
          }
        }
      });

      test('inside and outside panels pair up over the same sheet area', () => {
        const inside = side(layout, 'inside');
        const outside = side(layout, 'outside');
        expect(outside.length).toBe(inside.length);
        inside.forEach((p, k) => {
          const back = outside[k].polygon.map((q) => outsideToInside(q, paper, layout.flip));
          back.forEach((q, i) => {
            expect(q.x).toBeCloseTo(p.polygon[i].x, 9);
            expect(q.y).toBeCloseTo(p.polygon[i].y, 9);
          });
        });
        expect(new Set(layout.panels.map((p) => p.id)).size).toBe(layout.panels.length);
      });

      test('folds lie within the sheet and every step names one', () => {
        for (const f of layout.folds) {
          expect(containsPoint(sheet, f.a, 1e-6)).toBe(true);
          expect(containsPoint(sheet, f.b, 1e-6)).toBe(true);
          expect(Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y)).toBeGreaterThan(1);
        }
        const ids = new Set(layout.panels.filter((p) => p.side === 'inside').map((p) => p.id));
        layout.steps.forEach((s, i) => {
          if (i === layout.steps.length - 1) {
            expect(s.fold).toBe(TURN_OVER);
            expect(s.moving.length).toBe(ids.size);
          } else {
            expect(layout.folds.some((f) => f.id === s.fold)).toBe(true);
            expect(s.moving.length).toBeGreaterThan(0);
          }
          for (const id of [...s.moving, ...(s.tuck ?? [])]) expect(ids.has(id)).toBe(true);
          expect(s.instruction.length).toBeGreaterThan(10);
        });
      });

      test('roles: the inside holds the letter, the outside one front plus a back', () => {
        for (const p of side(layout, 'inside')) expect(p.role).toBe('letter');
        const outside = side(layout, 'outside');
        expect(outside.filter((p) => p.role === 'front').length).toBe(1);
        expect(outside.some((p) => p.role === 'flap')).toBe(true);
        expect(outside.some((p) => p.role === 'back')).toBe(true);
        expect(outside.some((p) => p.role === 'letter')).toBe(false);
      });

      test('text regions lie inside letter panels, apart, with room for a page', () => {
        const letter = side(layout, 'inside').filter((p) => p.role === 'letter');
        const other = side(layout, 'inside').filter((p) => p.role !== 'letter');
        expect(layout.textRegions.length).toBeGreaterThan(0);
        let area = 0;
        for (const r of layout.textRegions) {
          const box = regionBox(r);
          for (const q of boxCorners(box)) expect(containsPoint(sheet, q, 1e-6)).toBe(true);
          for (const p of other) expect(polygonsIntersect(p.polygon, boxCorners(box))).toBe(false);
          const own = letter.find((p) => p.id === r.panel);
          expect(own).toBeDefined();
          expect(containsPoint(own!.polygon, { x: r.x + r.width / 2, y: r.y + r.height / 2 }, 1e-6)).toBe(true);
          area += r.width * r.height;
        }
        for (let i = 0; i < layout.textRegions.length; i++) {
          for (let j = i + 1; j < layout.textRegions.length; j++) {
            const a = boxCorners(regionBox(layout.textRegions[i]));
            const b = boxCorners(regionBox(layout.textRegions[j]));
            expect(polygonsIntersect(a, b)).toBe(false);
          }
        }
        expect(area).toBeGreaterThan(paper.width * paper.height * 0.6);
      });

      test('the address and stamp spots sit apart on the front', () => {
        const front = layout.panels.find((p) => p.role === 'front')!;
        expect(polygonContainsBox(front.polygon, layout.addressSpot)).toBe(true);
        expect(polygonContainsBox(front.polygon, layout.stampSpot)).toBe(true);
        expect(polygonsIntersect(boxCorners(layout.addressSpot), boxCorners(layout.stampSpot))).toBe(false);
        expect(layout.addressSpot.rotation).toBe(front.upright);
        expect(layout.stampSpot.rotation).toBe(front.upright);
      });
    });
  }
}

describe('template geometry', () => {
  test('the tucked envelope is a W/2 × W/4 rectangle, read sideways on the portrait sheet', () => {
    const l = layoutFor(LETTER_PAPER, 'trifold-tuck');
    const front = l.panels.find((p) => p.role === 'front')!;
    const size = readingSize(front);
    expect(size.width).toBeCloseTo(LETTER_PAPER.height / 2, 6);
    expect(size.height).toBeCloseTo(LETTER_PAPER.height / 4, 6);
    expect(front.upright).toBe(270);
    // The closing flap is the triangle tip, half a front in area.
    const flap = l.panels.find((p) => p.side === 'outside' && p.role === 'flap')!;
    expect(polygonArea(flap.polygon)).toBeCloseTo(polygonArea(front.polygon) / 2, 6);
  });

  test('the diagonal envelope lies at 45° with two cut-off corners', () => {
    const l = layoutFor(LETTER_PAPER, 'diagonal-lock');
    const front = l.panels.find((p) => p.role === 'front')!;
    expect(front.upright % 90).toBe(45);
    expect(front.polygon.length).toBe(6);
    const size = readingSize(front);
    // Long sides are the diagonal creases W/(2√2) apart; the ends are the corner creases.
    expect(size.height).toBeCloseTo(LETTER_PAPER.height / (2 * Math.SQRT2), 6);
    expect(size.width).toBeCloseTo((LETTER_PAPER.width + 2 * 12.7) / Math.SQRT2, 6);
    expect(l.steps.filter((s) => s.tuck?.length).length).toBe(2);
  });

  test('templates refuse paper twice as long as it is wide', () => {
    for (const fold of FOLDS) expect(() => fold.layout({ id: 'custom', width: 100, height: 210 })).toThrow();
  });
});

describe('registry', () => {
  test('foldById falls back to the tucked envelope', () => {
    expect(FOLDS.map((f) => f.id)).toEqual(['trifold-tuck', 'diagonal-lock']);
    expect(foldById('diagonal-lock').id).toBe('diagonal-lock');
    expect(foldById('nope').id).toBe('trifold-tuck');
  });

  test('layoutFor takes a letter or a paper and a fold, and caches', () => {
    const letter = { ...emptyLetter(A4_PAPER), fold: 'diagonal-lock' };
    const a = layoutFor(letter);
    expect(a).toBe(layoutFor(A4_PAPER, 'diagonal-lock'));
    expect(a.paper).toEqual(A4_PAPER);
    expect(layoutFor(A4_PAPER, 'unknown')).toBe(layoutFor(A4_PAPER, 'trifold-tuck'));
  });
});
