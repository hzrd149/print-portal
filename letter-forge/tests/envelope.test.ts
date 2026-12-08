import { describe, expect, test } from 'bun:test';
import { foldFrame } from '../src/fold-anim.ts';
import { envelopeFaces, FACES, intersectConvex, migrateOutside, pieceAt, subtractConvex } from '../src/envelope.ts';
import { apply, centroid, containsPoint, invert, polygonArea } from '../src/folds/geometry.ts';
import { FOLDS } from '../src/folds/index.ts';
import { A4_PAPER, emptyLetter, LETTER_PAPER, type Element, type Point } from '../src/model.ts';
import { envelopePrims } from '../src/render/scene.ts';

const square = (x: number, y: number, s: number): Point[] => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
const area = (polys: Point[][]) => polys.reduce((s, p) => s + Math.abs(polygonArea(p)), 0);

describe('convex polygon cutting', () => {
  test('subtracting leaves disjoint pieces whose area adds up', () => {
    const cut = subtractConvex(square(0, 0, 10), square(5, 5, 10));
    expect(area(cut)).toBeCloseTo(75, 9);
    expect(subtractConvex(square(0, 0, 10), square(-1, -1, 12))).toEqual([]);
    expect(area(subtractConvex(square(0, 0, 10), square(20, 20, 3)))).toBeCloseTo(100, 9);
  });
  test('intersecting', () => {
    expect(Math.abs(polygonArea(intersectConvex(square(0, 0, 10), square(5, 5, 10))))).toBeCloseTo(25, 9);
    expect(intersectConvex(square(0, 0, 1), square(5, 5, 1))).toEqual([]);
  });
});

for (const fold of FOLDS) {
  for (const paper of [LETTER_PAPER, A4_PAPER]) {
    describe(`${fold.id} on ${paper.id}: the envelope faces`, () => {
      const layout = fold.layout(paper);
      const faces = envelopeFaces(layout);
      const panels = new Map(layout.panels.map((p) => [p.id, p]));

      test('the front shows the envelope front, upright; the back never shows the letter', () => {
        const front = faces.front.pieces.filter((p) => p.role === 'front');
        expect(front.length).toBeGreaterThan(0);
        // The front panel is the biggest thing on the front.
        const biggest = [...faces.front.pieces].sort((a, b) => area([b.polygon]) - area([a.polygon]))[0];
        expect(biggest.role).toBe('front');
        for (const id of FACES) for (const p of faces[id].pieces) expect(p.role).not.toBe('letter');
      });

      test('every piece maps to its sheet without a mirror, onto its own panel', () => {
        for (const id of FACES) {
          for (const piece of faces[id].pieces) {
            const [a, b, c, d] = piece.toSheet;
            expect(a * d - b * c).toBeCloseTo(1, 9);
            const onSheet = apply(piece.toSheet, centroid(piece.polygon));
            expect(containsPoint(panels.get(piece.panel)!.polygon, onSheet, 1e-6)).toBe(true);
            expect(panels.get(piece.panel)!.side).toBe(piece.side);
          }
        }
      });

      test('the front is what the flat preview shows on top, point by point', () => {
        const frames = foldFrame(layout, layout.steps.length).filter((f) => f.visible);
        const face = faces.front;
        let hits = 0;
        for (let i = 0; i < 30; i++) {
          for (let j = 0; j < 30; j++) {
            const p = { x: ((i + 0.5) / 30) * face.width, y: ((j + 0.5) / 30) * face.height };
            const piece = pieceAt(face, p);
            // Back to view space: the front face is the view shifted.
            const view = apply(invert([1, 0, 0, 1, -faceOrigin(layout).x, -faceOrigin(layout).y]), p);
            const top = frames
              .filter((f) => containsPoint(panels.get(f.panel)!.polygon.map((q) => apply(f.matrix, q)), view, -0.2))
              .sort((a, b) => b.z - a.z)[0];
            if (!piece || !top) continue;
            hits++;
            expect(piece.panel).toBe(top.panel);
          }
        }
        expect(hits).toBeGreaterThan(300);
      });

      test('pieces never overlap', () => {
        for (const id of FACES) {
          const ps = faces[id].pieces;
          for (let i = 0; i < ps.length; i++)
            for (let j = i + 1; j < ps.length; j++)
              expect(Math.abs(polygonArea(intersectConvex(ps[i].polygon, ps[j].polygon)))).toBeLessThan(0.01);
        }
      });

      test("an older draft's address moves to the front, reading upright", () => {
        const letter = emptyLetter(paper, fold.id, 0);
        const spot = layout.addressSpot;
        const address: Element = {
          id: 'a',
          kind: 'address',
          role: 'recipient',
          lines: ['Ada'],
          style: { font: 'inter', size: 11, lineHeight: 1.3, color: '#000000' },
          align: 'left',
          ...spot,
        };
        const moved = migrateOutside({ ...letter, outside: { elements: [address] } }, layout);
        expect(moved.outside.elements).toEqual([]);
        expect(moved.front.elements).toHaveLength(1);
        expect(Math.abs(moved.front.elements[0].rotation) % 360).toBeCloseTo(0, 6);
      });

      test('a face element prints onto every piece it covers, and only those', () => {
        const letter = emptyLetter(paper, fold.id, 0);
        const all: Element = {
          id: 'big',
          kind: 'shape',
          shape: 'rect',
          fill: '#ff0000',
          stroke: null,
          strokeWidth: 0,
          x: 0,
          y: 0,
          width: faces.back.width,
          height: faces.back.height,
          rotation: 0,
        };
        const withBack = { ...letter, back: { elements: [all] } };
        const sheetSides = ['inside', 'outside'] as const;
        const groups = sheetSides.flatMap((s) => envelopePrims(withBack, layout, s, null));
        expect(groups).toHaveLength(new Set(faces.back.pieces.map((p) => p.panel)).size);
        expect(envelopePrims(letter, layout, 'outside', null)).toEqual([]);
      });
    });
  }
}

function faceOrigin(layout: ReturnType<(typeof FOLDS)[number]['layout']>): Point {
  const frames = foldFrame(layout, layout.steps.length);
  const panels = new Map(layout.panels.map((p) => [p.id, p]));
  const pts = frames.flatMap((f) => panels.get(f.panel)!.polygon.map((q) => apply(f.matrix, q)));
  return { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) };
}


