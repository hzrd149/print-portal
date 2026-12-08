import { describe, expect, test } from 'bun:test';
import { foldFrame } from '../src/fold-anim.ts';
import { foldScene, LAYER, matrix3dCss, sceneSphere, transformPoint } from '../src/fold-3d.ts';
import { apply, centroid } from '../src/folds/geometry.ts';
import { FOLDS } from '../src/folds/index.ts';
import { A4_PAPER, LETTER_PAPER, type Paper } from '../src/model.ts';

const ODD: Paper = { id: 'custom', width: 182.5, height: 251 };

for (const fold of FOLDS) {
  for (const paper of [LETTER_PAPER, A4_PAPER, ODD]) {
    describe(`${fold.id} on ${paper.id} in 3D`, () => {
      const layout = fold.layout(paper);
      const n = layout.steps.length;
      const polygons = new Map(layout.panels.map((p) => [p.id, p.polygon]));
      const key = (f: { panel: string; side: string }) => `${f.side}:${f.panel}`;

      test('starts flat, inside up', () => {
        for (const f of foldScene(layout, 0)) {
          expect(f.normal.z).toBeCloseTo(f.side === 'inside' ? 1 : -1, 9);
          for (const q of polygons.get(f.panel)!) expect(transformPoint(f.matrix, { ...q, z: 0 }).z).toBeCloseTo(0, 9);
        }
      });

      test('at every whole step it matches the flat preview, lifted into layers', () => {
        for (let t = 0; t <= n; t++) {
          const flat = new Map(foldFrame(layout, t).map((f) => [key(f), f]));
          for (const f of foldScene(layout, t)) {
            const g = flat.get(key(f))!;
            // Flat paper faces straight at the viewer or away, and the one facing them is the visible one.
            expect(Math.abs(f.normal.z)).toBeCloseTo(1, 6);
            expect(f.normal.z > 0).toBe(g.visible);
            for (const q of polygons.get(f.panel)!) {
              const a = transformPoint(f.matrix, { ...q, z: 0 });
              const b = apply(g.matrix, q);
              expect(a.x).toBeCloseTo(b.x, 6);
              expect(a.y).toBeCloseTo(b.y, 6);
            }
          }
        }
      });

      test('folds are rigid: paper never stretches mid-fold', () => {
        for (const t of [0.3, 0.5, n - 1.7, n - 0.4]) {
          for (const f of foldScene(layout, t)) {
            const poly = polygons.get(f.panel)!;
            for (let i = 0; i < poly.length; i++) {
              const p = poly[i];
              const q = poly[(i + 1) % poly.length];
              const a = transformPoint(f.matrix, { ...p, z: 0 });
              const b = transformPoint(f.matrix, { ...q, z: 0 });
              expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeCloseTo(Math.hypot(p.x - q.x, p.y - q.y), 6);
            }
          }
        }
      });

      test('a moving panel stands up halfway through its fold', () => {
        const moving = layout.steps[0].moving[0];
        const at = (t: number) => foldScene(layout, t).find((f) => f.panel === moving)!;
        expect(at(0.5).normal.z).toBeCloseTo(0, 6);
        // A valley fold rises towards the viewer of the inside; a mountain fold sinks away.
        const c = centroid(polygons.get(moving)!);
        const z = transformPoint(at(0.5).matrix, { ...c, z: 0 }).z;
        if (layout.steps[0].direction === 'valley') expect(z).toBeGreaterThan(1);
        else expect(z).toBeLessThan(-1);
      });

      test('folded and turned over, the front is the nearest layer, facing the viewer', () => {
        const faces = foldScene(layout, n);
        const front = layout.panels.find((p) => p.role === 'front')!;
        const face = faces.find((f) => f.panel === front.id)!;
        expect(face.normal.z).toBeCloseTo(1, 9);
        const depth = (f: (typeof faces)[number]) => transformPoint(f.matrix, { ...centroid(polygons.get(f.panel)!), z: 0 }).z;
        const nearest = Math.max(...faces.map(depth));
        expect(depth(face)).toBeCloseTo(nearest, 6);
        // The stack is a few sheets thick, not one sheet per panel.
        const thickness = nearest - Math.min(...faces.map(depth));
        expect(thickness).toBeGreaterThan(LAYER);
        expect(thickness).toBeLessThan(LAYER * 16);
      });

      test('the view sphere holds the paper throughout', () => {
        for (const t of [0, 0.5, n / 2, n]) {
          const { center, radius } = sceneSphere(layout, t);
          for (const f of foldScene(layout, t)) {
            for (const q of polygons.get(f.panel)!) {
              const p = transformPoint(f.matrix, { ...q, z: 0 });
              expect(Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)).toBeLessThanOrEqual(radius + 1e-6);
            }
          }
        }
      });
    });
  }
}

test('matrix3d is column-major', () => {
  expect(matrix3dCss([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1])).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,5,6,7,1)');
});
