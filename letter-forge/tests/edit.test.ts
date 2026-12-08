import { describe, expect, test } from 'bun:test';
import {
  addElement,
  alignToPanel,
  angleTo,
  createElement,
  duplicateElements,
  elementName,
  elementsInRect,
  fitInPanel,
  largestPanel,
  nudgeElements,
  readingFrame,
  removeElements,
  reorderElements,
  resizeBox,
  setHeightKeepTop,
  setLocked,
  snapBox,
  snapResize,
  snapRotation,
  snapTargets,
  updateElement,
} from '../src/edit.ts';
import { boxCorners, polygonContainsBox } from '../src/folds/geometry.ts';
import { layoutFor } from '../src/folds/index.ts';
import { resolveMargins } from '../src/margins.ts';
import { insideSurface, intrudesSurface, surfaceFor } from '../src/surface.ts';
import { emptyLetter, LETTER_PAPER, type Box, type Element, type Letter } from '../src/model.ts';

const letter = emptyLetter(LETTER_PAPER, 'trifold-tuck', 0);
const layout = layoutFor(letter);
const diagonal = emptyLetter(LETTER_PAPER, 'diagonal-lock', 0);
const diagonalLayout = layoutFor(diagonal);

function close(a: number, b: number, eps = 1e-6) {
  expect(Math.abs(a - b)).toBeLessThan(eps);
}

function centre(b: Box) {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

const NO_MARGINS = { top: 0, bottom: 0, left: 0, right: 0, known: true };
const insideOf = (lay = layout, margins = NO_MARGINS) => insideSurface(lay, margins);
const faceOf = (lay: typeof layout, id: 'front' | 'back') => surfaceFor(lay, id, undefined);

describe('createElement', () => {
  for (const [name, l, lay] of [
    ['trifold', letter, layout],
    ['diagonal', diagonal, diagonalLayout],
  ] as const) {
    test(`${name}: a recipient address and a stamp go at the front's spots, upright`, () => {
      const front = faceOf(lay, 'front');
      const address = createElement({ kind: 'address', role: 'recipient' }, { letter: l, surface: front });
      expect(address).toMatchObject({ ...front.spots.address, kind: 'address' });
      const stamp = createElement({ kind: 'stamp' }, { letter: l, surface: front });
      expect(stamp).toMatchObject({ ...front.spots.stamp, rotation: 0 });
      // Both land on paper, clear of the assumed no-print zone.
      for (const e of [address, stamp]) {
        expect(front.panels.some((p) => polygonContainsBox(p.polygon, e))).toBe(true);
        expect(intrudesSurface(e, front)).toEqual([]);
      }
    });

    test(`${name}: a return address goes on the back, upright, on paper`, () => {
      const back = faceOf(lay, 'back');
      const e = createElement({ kind: 'address', role: 'return' }, { letter: l, surface: back });
      expect(e.rotation).toBe(0);
      expect(back.panels.some((p) => polygonContainsBox(p.polygon, e))).toBe(true);
      expect(intrudesSurface(e, back)).toEqual([]);
    });
  }

  test('other elements land on the envelope front, upright', () => {
    const front = faceOf(layout, 'front');
    const panel = largestPanel(front, 'front')!;
    const e = createElement({ kind: 'art', art: 'wax-seal' }, { letter, surface: front });
    expect(e.rotation).toBe(0);
    expect(polygonContainsBox(panel.polygon, e)).toBe(true);
  });

  test('dropped elements centre on the drop point', () => {
    const back = faceOf(layout, 'back');
    const at = { x: 30, y: 20 };
    const e = createElement({ kind: 'qr', data: 'nostr:npub1x' }, { letter, surface: back, at });
    close(centre(e).x, at.x);
    close(centre(e).y, at.y);
    expect(e.rotation).toBe(0);
  });

  test('a border pattern fills the inside printable area', () => {
    const margins = resolveMargins({ top: 300, bottom: 300, left: 300, right: 300 }, 'inside');
    const e = createElement({ kind: 'pattern', pattern: 'airmail-border' }, { letter, surface: insideOf(layout, margins) });
    expect(e).toMatchObject({ x: 3, y: 3, width: LETTER_PAPER.width - 6, height: LETTER_PAPER.height - 6 });
  });

  test('pictures keep their proportions', () => {
    const asset = { id: 'a', mime: 'image/png', data: '', width: 400, height: 200 };
    const e = createElement({ kind: 'image', asset }, { letter, surface: insideOf() });
    close(e.width / e.height, 2);
    const circle = createElement({ kind: 'image', asset, circle: true }, { letter, surface: insideOf() });
    expect(circle.kind === 'image' && circle.radius).toBe(circle.width / 2);
  });

  test('fitInPanel shrinks a box until it fits a cut-off panel', () => {
    const front = diagonalLayout.panels.find((p) => p.side === 'outside' && p.role === 'front')!;
    const frame = readingFrame(front);
    const box = fitInPanel(front, frame.width, frame.height, 2);
    expect(polygonContainsBox(front.polygon, box, -1.9)).toBe(true);
    expect(box.rotation).toBe(45);
  });
});

function withThree(): { l: Letter; ids: string[] } {
  let l = letter;
  const ids: string[] = [];
  for (const shape of ['rect', 'ellipse', 'star'] as const) {
    const e = createElement({ kind: 'shape', shape }, { letter: l, surface: insideOf() });
    ids.push(e.id);
    l = addElement(l, 'inside', e);
  }
  return { l, ids };
}

const order = (l: Letter) => l.inside.elements.map((e) => e.id);

describe('list operations', () => {
  test('add, update and remove', () => {
    const { l, ids } = withThree();
    expect(order(l)).toEqual(ids);
    const moved = updateElement(l, 'inside', ids[0], { x: 1 });
    expect(moved.inside.elements[0].x).toBe(1);
    expect(order(removeElements(moved, 'inside', [ids[1]]))).toEqual([ids[0], ids[2]]);
  });

  test('duplicate copies on top, offset and unlocked', () => {
    const { l, ids } = withThree();
    const locked = setLocked(l, 'inside', [ids[0]], true);
    const { letter: d, ids: copies } = duplicateElements(locked, 'inside', [ids[0]]);
    const copy = d.inside.elements.at(-1)!;
    expect(copy.id).toBe(copies[0]);
    expect(copy.x).toBe(l.inside.elements[0].x + 4);
    expect(copy.locked).toBeUndefined();
  });

  test('reorder forward, backward, front and back', () => {
    const { l, ids } = withThree();
    const [a, b, c] = ids;
    expect(order(reorderElements(l, 'inside', [a], 'forward'))).toEqual([b, a, c]);
    expect(order(reorderElements(l, 'inside', [c], 'backward'))).toEqual([a, c, b]);
    expect(order(reorderElements(l, 'inside', [a], 'front'))).toEqual([b, c, a]);
    expect(order(reorderElements(l, 'inside', [b, c], 'back'))).toEqual([b, c, a]);
    expect(reorderElements(l, 'inside', [c], 'forward')).toBe(l);
    expect(order(reorderElements(l, 'inside', [a, b], 'forward'))).toEqual([c, a, b]);
  });

  test('nudge skips locked elements', () => {
    const { l, ids } = withThree();
    const locked = setLocked(l, 'inside', [ids[1]], true);
    const n = nudgeElements(locked, 'inside', ids, 1, -5);
    expect(n.inside.elements[0].x).toBe(l.inside.elements[0].x + 1);
    expect(n.inside.elements[1].x).toBe(l.inside.elements[1].x);
    expect(setLocked(locked, 'inside', [ids[1]], false).inside.elements[1].locked).toBeUndefined();
  });

  test('marquee picks overlapping boxes', () => {
    const { l, ids } = withThree();
    const e = l.inside.elements[0];
    expect(elementsInRect(l.inside.elements, { x: e.x - 1, y: e.y - 1, width: 2, height: 2 })).toContain(ids[0]);
    expect(elementsInRect(l.inside.elements, { x: -50, y: -50, width: 10, height: 10 })).toEqual([]);
  });

  test('names', () => {
    const e = createElement({ kind: 'address', role: 'return' }, { letter, surface: faceOf(layout, 'back') });
    expect(elementName(e)).toBe('Return address: Your name');
  });
});

describe('gesture geometry', () => {
  test('resizing from a corner keeps the opposite corner put, also rotated', () => {
    const start: Box = { x: 10, y: 10, width: 40, height: 20, rotation: 30 };
    const fixed = boxCorners(start)[0]; // nw stays when dragging se
    const se = boxCorners(start)[2];
    const out = resizeBox(start, 'se', { x: se.x + 5, y: se.y + 5 });
    const after = boxCorners(out)[0];
    close(after.x, fixed.x, 1e-9);
    close(after.y, fixed.y, 1e-9);
    expect(out.rotation).toBe(30);
  });

  test('side handles change one dimension, keepRatio scales both', () => {
    const start: Box = { x: 0, y: 0, width: 40, height: 20, rotation: 0 };
    expect(resizeBox(start, 'e', { x: 60, y: 99 })).toEqual({ x: 0, y: 0, width: 60, height: 20, rotation: 0 });
    expect(resizeBox(start, 'w', { x: 10, y: 0 })).toEqual({ x: 10, y: 0, width: 30, height: 20, rotation: 0 });
    const r = resizeBox(start, 'se', { x: 80, y: 21 }, { keepRatio: true });
    expect(r.width / r.height).toBeCloseTo(2);
    expect(r.width).toBeCloseTo(80);
  });

  test('a growing text box keeps its top edge', () => {
    const b: Box = { x: 0, y: 0, width: 40, height: 10, rotation: 90 };
    const grown = setHeightKeepTop(b, 30);
    const [nw, ne] = boxCorners(b);
    const [nw2, ne2] = boxCorners(grown);
    close(nw.x, nw2.x);
    close(ne.y, ne2.y);
  });

  test('rotation snaps to 15° and to the panel upright', () => {
    expect(snapRotation(44, 0, { step: true })).toBe(45);
    expect(snapRotation(92, 0)).toBe(90);
    expect(snapRotation(47, 45)).toBe(45);
    expect(snapRotation(37, 0)).toBe(37);
    expect(snapRotation(359)).toBe(0);
    expect(angleTo({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(90);
  });

  test('align to panel centre on its reading axes', () => {
    const front = layout.panels.find((p) => p.side === 'outside' && p.role === 'front')!;
    const box: Box = { x: 0, y: 0, width: 10, height: 10, rotation: front.upright };
    const c = centre(alignToPanel(box, front));
    const frame = readingFrame(front);
    close(c.x, frame.center.x);
    close(c.y, frame.center.y);
  });
});

describe('snapping', () => {
  const margins = resolveMargins({ top: 420, bottom: 420, left: 300, right: 300 }, 'inside');

  test('snaps to the printable edge ahead of the paper edge', () => {
    const t = snapTargets(letter, insideOf(layout, margins));
    const r = snapBox({ x: 4, y: 100, width: 20, height: 10, rotation: 0 }, t, 2, letter.paper);
    expect(r.dx).toBeCloseTo(-1);
    expect(r.guides[0].source).toBe('margin');
  });

  test('snaps to creases and other elements', () => {
    const { l, ids } = withThree();
    const t = snapTargets(l, insideOf(), [ids[0]]);
    const crease = layout.folds.find((f) => Math.abs(f.a.y - f.b.y) < 1e-6)!;
    const r = snapBox({ x: 100, y: crease.a.y + 1.2, width: 10, height: 10, rotation: 0 }, t, 1.5, letter.paper);
    expect(r.dy).toBeCloseTo(-1.2);
    const other = l.inside.elements[1];
    const r2 = snapBox({ ...other, x: other.x + 0.5, rotation: 0 }, t, 1, letter.paper);
    expect(r2.dx).toBeCloseTo(-0.5);
  });

  test('slanted creases pull the nearest corner onto them', () => {
    const t = snapTargets(diagonal, insideOf(diagonalLayout));
    t.x = [];
    t.y = [];
    const line = t.slanted[0];
    const mid = { x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 };
    const box: Box = { x: mid.x + 0.5, y: mid.y, width: 10, height: 10, rotation: 0 };
    const r = snapBox(box, t, 2, diagonal.paper);
    expect(Math.hypot(r.dx, r.dy)).toBeGreaterThan(0);
  });

  test('resize snaps the dragged edge to the margin', () => {
    const t = snapTargets(letter, insideOf(layout, margins));
    const r = snapResize({ x: 50, y: 50, width: 161.5, height: 20, rotation: 0 }, 'e', t, 2);
    expect(r.box.width).toBeCloseTo(letter.paper.width - 3 - 50);
  });

  test('unused snaps leave the box alone', () => {
    const t = snapTargets(letter, insideOf());
    const r = snapBox({ x: 50.3, y: 120.7, width: 10.1, height: 10.1, rotation: 0 }, t, 0.1, letter.paper);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

// Keep the Element import used for the type checker.
export type _E = Element;
