import { describe, expect, test } from 'bun:test';
import {
  foldedBounds,
  foldFrame,
  frameBounds,
  insideToOutside,
  outsideToInside,
  type PanelFrame,
  twinOf,
} from '../src/fold-anim.ts';
import { apply, type Affine, compose, containsPoint } from '../src/folds/geometry.ts';
import { FOLDS } from '../src/folds/index.ts';
import type { FoldLayout } from '../src/folds/types.ts';
import { A4_PAPER, LETTER_PAPER, type Paper, type Point } from '../src/model.ts';

const ODD: Paper = { id: 'custom', width: 182.5, height: 251 };

function rotation(deg: number): Affine {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
}

/** The face seen at a view point: the visible frame on top there. */
function topAt(layout: FoldLayout, frames: PanelFrame[], p: Point): PanelFrame | undefined {
  const polygons = new Map(layout.panels.map((panel) => [panel.id, panel.polygon]));
  return frames
    .filter(
      (f) =>
        f.visible &&
        containsPoint(
          polygons.get(f.panel)!.map((q) => apply(f.matrix, q)),
          p,
          -0.3,
        ),
    )
    .at(-1);
}

function grid(box: { x: number; y: number; width: number; height: number }, n = 24): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++)
      out.push({ x: box.x + ((i + 0.5) / n) * box.width, y: box.y + ((j + 0.5) / n) * box.height });
  }
  return out;
}

describe('outside and inside coordinates', () => {
  test('a long-edge flip mirrors x, a short-edge flip mirrors y, and each is its own inverse', () => {
    const p = { x: 10, y: 20 };
    expect(outsideToInside(p, LETTER_PAPER, 'long-edge')).toEqual({ x: LETTER_PAPER.width - 10, y: 20 });
    expect(outsideToInside(p, LETTER_PAPER, 'short-edge')).toEqual({ x: 10, y: LETTER_PAPER.height - 20 });
    for (const flip of ['long-edge', 'short-edge'] as const) {
      const q = insideToOutside(outsideToInside(p, A4_PAPER, flip), A4_PAPER, flip);
      expect(q.x).toBeCloseTo(p.x, 9);
      expect(q.y).toBeCloseTo(p.y, 9);
    }
  });
});

for (const fold of FOLDS) {
  for (const paper of [LETTER_PAPER, A4_PAPER, ODD]) {
    describe(`${fold.id} on ${paper.id}`, () => {
      const layout = fold.layout(paper);
      const n = layout.steps.length;

      test('starts as the flat sheet, inside up', () => {
        for (const f of foldFrame(layout, 0)) {
          expect(f.visible).toBe(f.side === 'inside');
          if (f.side === 'inside') expect(f.matrix).toEqual([1, 0, 0, 1, 0, 0]);
        }
        expect(foldFrame(layout, -3)).toEqual(foldFrame(layout, 0));
        expect(foldFrame(layout, n + 2)).toEqual(foldFrame(layout, n));
      });

      test('both faces of a panel land in the same place', () => {
        const frames = foldFrame(layout, n - 1.3);
        const byId = new Map(frames.map((f) => [f.panel, f]));
        for (const panel of layout.panels.filter((p) => p.side === 'inside')) {
          const inner = byId.get(panel.id)!;
          const outer = byId.get(twinOf(layout, panel.id))!;
          const twin = layout.panels.find((p) => p.id === outer.panel)!;
          expect(outer.visible).toBe(!inner.visible);
          expect(outer.z).toBe(inner.z);
          panel.polygon.forEach((q, i) => {
            const a = apply(inner.matrix, q);
            const b = apply(outer.matrix, twin.polygon[i]);
            expect(b.x).toBeCloseTo(a.x, 6);
            expect(b.y).toBeCloseTo(a.y, 6);
          });
        }
      });

      test('a moving panel turns its other face up past halfway', () => {
        const moving = layout.steps[0].moving[0];
        const at = (t: number) => foldFrame(layout, t).find((f) => f.panel === moving)!;
        expect(at(0.4).visible).toBe(true);
        expect(at(0.6).visible).toBe(false);
        // Part-way, distances from the crease shrink by cos θ: the panel draws narrower than flat.
        const panel = layout.panels.find((p) => p.id === moving)!;
        const area = (m: Affine) => {
          const pts = panel.polygon.map((q) => apply(m, q));
          let s = 0;
          pts.forEach((p, i) => {
            const q = pts[(i + 1) % pts.length];
            s += p.x * q.y - q.x * p.y;
          });
          return Math.abs(s / 2);
        };
        expect(area(at(1 / 3).matrix)).toBeCloseTo(area(at(0).matrix) / 2, 6);
      });

      test('folded, every face seen from above is the back or a flap, never the letter', () => {
        const frames = foldFrame(layout, n - 1);
        const roles = new Map(layout.panels.map((p) => [p.id, p]));
        let seen = 0;
        for (const p of grid(frameBounds(layout, n - 1))) {
          const top = topAt(layout, frames, p);
          if (!top) continue;
          seen++;
          expect(top.side).toBe('outside');
          expect(['back', 'flap']).toContain(roles.get(top.panel)!.role);
        }
        expect(seen).toBeGreaterThan(100);
      });

      test('turned over, the front is face up and on top, reading upright', () => {
        const frames = foldFrame(layout, n);
        const front = layout.panels.find((p) => p.role === 'front')!;
        const frame = frames.find((f) => f.panel === front.id)!;
        expect(frame.visible).toBe(true);
        expect(frame.z).toBe(Math.max(...frames.map((f) => f.z)));
        for (const p of grid(foldedBounds(layout))) {
          const top = topAt(layout, frames, p);
          if (top) expect(top.panel).toBe(front.id);
        }
        // Content turned by the address spot's rotation shows unturned and unmirrored.
        const m = compose(frame.matrix, rotation(layout.addressSpot.rotation));
        expect(m[0]).toBeCloseTo(1, 9);
        expect(m[1]).toBeCloseTo(0, 9);
        expect(m[2]).toBeCloseTo(0, 9);
        expect(m[3]).toBeCloseTo(1, 9);
      });
    });
  }
}

describe('folded bounds', () => {
  test('the tucked envelope settles landscape, W/2 by W/4', () => {
    const layout = FOLDS[0].layout(LETTER_PAPER);
    const box = foldedBounds(layout);
    expect(box.width).toBeCloseTo(LETTER_PAPER.height / 2, 6);
    expect(box.height).toBeCloseTo(LETTER_PAPER.height / 4, 6);
  });

  test('the diagonal envelope settles with its long side across', () => {
    const layout = FOLDS[1].layout(A4_PAPER);
    const box = foldedBounds(layout);
    expect(box.width).toBeCloseTo((A4_PAPER.width + 2 * 12.7) / Math.SQRT2, 6);
    expect(box.height).toBeCloseTo(A4_PAPER.height / (2 * Math.SQRT2), 6);
  });
});
