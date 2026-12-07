// The animated fold preview's math. Pure: the UI draws each panel's face with
// the SVG `matrix()` this returns, back to front.
//
// The preview is 2.5D: a fold turns its moving panels (and the layers already
// stacked on them, which every step lists too) about the crease, and an
// orthographic view from above sees a point's distance from the crease
// shrink by cos θ. Past 90° the cosine is negative, which mirrors the panel:
// its other face is now the one showing. Each panel's map is the product of
// those per-step maps, from sheet mm to view mm; the view starts as the flat
// inside sheet. The last step, `TURN_OVER`, turns the envelope over about its
// up–down axis and at the same time swings it round so its top ends up at
// the top of the view, ready to read.
import type { Point, SideId } from './model.ts';
import {
  type Affine,
  apply,
  bounds,
  compose,
  containsPoint,
  IDENTITY,
  outsideMap,
  restack,
  scaleAcross,
} from './folds/geometry.ts';
import { type FoldLayout, type FoldStep, type Panel, TURN_OVER } from './folds/types.ts';

export { insideToOutside, outsideToInside } from './folds/geometry.ts';
export type { Affine } from './folds/geometry.ts';

/** One panel's face at a moment of the fold. */
export interface PanelFrame {
  panel: string;
  side: SideId;
  /** Sheet mm (this side's own coordinates) to view mm, SVG `matrix(a b c d e f)`. */
  matrix: Affine;
  /** Whether this face is the one turned towards the viewer; draw only these. */
  visible: boolean;
  /** Stacking order, shared by a panel's two faces; draw in ascending order. */
  z: number;
}

interface State {
  /** Inside sheet → view, per inside panel. */
  m: Affine[];
  /** True while the inside face is showing. */
  up: boolean[];
  z: number[];
}

/**
 * Every panel's face at progress `t`, from 0 (the flat sheet, inside up)
 * to `steps.length` (folded and turned over, front up), sorted by `z`.
 * Fractions are part-way through a step.
 */
export function foldFrame(layout: FoldLayout, t: number): PanelFrame[] {
  const inside = layout.panels.filter((p) => p.side === 'inside');
  const state = foldState(layout, inside, t);
  const outside = outsideMap(layout.paper, layout.flip);
  const frames: PanelFrame[] = [];
  inside.forEach((p, i) => {
    frames.push({ panel: p.id, side: 'inside', matrix: state.m[i], visible: state.up[i], z: state.z[i] });
    frames.push({
      panel: twinOf(layout, p.id),
      side: 'outside',
      matrix: compose(state.m[i], outside),
      visible: !state.up[i],
      z: state.z[i],
    });
  });
  return frames.sort((a, b) => a.z - b.z || (a.side === b.side ? 0 : a.side === 'inside' ? -1 : 1));
}

/** The view-space bounds of the folded envelope (progress `steps.length`), to fit the view. */
export function foldedBounds(layout: FoldLayout): { x: number; y: number; width: number; height: number } {
  return frameBounds(layout, layout.steps.length);
}

/** The view-space bounds of the paper at progress `t`. */
export function frameBounds(layout: FoldLayout, t: number): { x: number; y: number; width: number; height: number } {
  const inside = layout.panels.filter((p) => p.side === 'inside');
  const state = foldState(layout, inside, t);
  return bounds(inside.flatMap((p, i) => p.polygon.map((q) => apply(state.m[i], q))));
}

/** The outside panel that is the back of an inside one (and the other way round). */
export function twinOf(layout: FoldLayout, id: string): string {
  const own = layout.panels.find((p) => p.id === id);
  if (!own) throw Error(`Unknown panel ${id}`);
  const index = layout.panels.filter((p) => p.side === own.side).indexOf(own);
  const other = layout.panels.filter((p) => p.side !== own.side)[index];
  if (!other) throw Error(`Panel ${id} has no twin`);
  return other.id;
}

function foldState(layout: FoldLayout, inside: Panel[], t: number): State {
  const progress = Math.max(0, Math.min(layout.steps.length, t));
  const state: State = { m: inside.map(() => IDENTITY), up: inside.map(() => true), z: inside.map(() => 0) };
  const index = new Map(inside.map((p, i) => [p.id, i]));
  for (let k = 0; k < layout.steps.length && k < progress; k++) {
    applyStep(layout, inside, index, state, layout.steps[k], Math.min(1, progress - k));
  }
  return state;
}

function applyStep(
  layout: FoldLayout,
  inside: Panel[],
  index: Map<string, number>,
  state: State,
  step: FoldStep,
  frac: number,
): void {
  const moved = inside.map(() => false);
  for (const id of step.moving) moved[lookup(index, id)] = true;
  const [a, b] = step.fold === TURN_OVER ? turnAxis(layout, inside, state) : hinge(layout, inside, state, step, moved);
  const cos = Math.cos(Math.PI * frac);
  let map = scaleAcross(a, b, cos);
  if (step.fold === TURN_OVER) map = compose(settle(a, b, frac), map);
  inside.forEach((_, i) => {
    if (!moved[i]) return;
    state.m[i] = compose(map, state.m[i]);
  });
  // The face flips once the panel passes upright; so does the stacking, until then the moving part simply rises.
  if (cos < 0) {
    inside.forEach((_, i) => {
      if (moved[i]) state.up[i] = !state.up[i];
    });
    const tucked = inside.map((p) => (step.tuck ?? []).includes(p.id));
    state.z = restack(state.z, moved, step.direction, tucked);
  } else {
    const order = inside.map((_, i) => i).sort((p, q) => state.z[p] - state.z[q] || p - q);
    const still = order.filter((i) => !moved[i]);
    const rising = order.filter((i) => moved[i]);
    const next = step.direction === 'valley' ? [...still, ...rising] : [...rising, ...still];
    next.forEach((i, r) => {
      state.z[i] = r;
    });
  }
}

function lookup(index: Map<string, number>, id: string): number {
  const i = index.get(id);
  if (i === undefined) throw Error(`A fold step moves unknown panel ${id}`);
  return i;
}

/** The crease of a step in view space: where a panel that stays put holds it now. */
function hinge(layout: FoldLayout, inside: Panel[], state: State, step: FoldStep, moved: boolean[]): [Point, Point] {
  const line = layout.folds.find((f) => f.id === step.fold);
  if (!line) throw Error(`Fold step names unknown crease ${step.fold}`);
  const mid = { x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 };
  const holder = inside.findIndex((p, i) => !moved[i] && containsPoint(p.polygon, mid, 1e-3));
  if (holder < 0) throw Error(`Crease ${step.fold} lies on no panel that stays put`);
  return [apply(state.m[holder], line.a), apply(state.m[holder], line.b)];
}

/** Turning over happens about the envelope's up–down axis through the middle of the folded paper. */
function turnAxis(layout: FoldLayout, inside: Panel[], state: State): [Point, Point] {
  const box = bounds(inside.flatMap((p, i) => p.polygon.map((q) => apply(state.m[i], q))));
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const up = envelopeUp(layout, inside, state);
  return [c, { x: c.x + up.x, y: c.y + up.y }];
}

/**
 * The envelope's up in view space, read off the address spot: its rotation
 * is the one that reads upright on the front, so its own up, carried through
 * the front panel's map, points to the envelope's top.
 */
function envelopeUp(layout: FoldLayout, inside: Panel[], state: State): Point {
  const r = (layout.addressSpot.rotation * Math.PI) / 180;
  const contentUp = { x: Math.sin(r), y: -Math.cos(r) };
  const front = layout.panels.findIndex((p) => p.role === 'front');
  const frontInside = inside.findIndex((p) => p.id === twinOf(layout, layout.panels[front].id));
  const m = compose(state.m[frontInside], outsideMap(layout.paper, layout.flip));
  const v = { x: m[0] * contentUp.x + m[2] * contentUp.y, y: m[1] * contentUp.x + m[3] * contentUp.y };
  const len = Math.hypot(v.x, v.y);
  return { x: v.x / len, y: v.y / len };
}

/** Part `frac` of the rotation about `a` that brings the direction `a→b` to point up the view. */
function settle(a: Point, b: Point, frac: number): Affine {
  const current = Math.atan2(b.y - a.y, b.x - a.x);
  let turn = -Math.PI / 2 - current;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const angle = turn * frac;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Rotate about `a`: translate it to the origin, turn, and back.
  return [cos, sin, -sin, cos, a.x - cos * a.x + sin * a.y, a.y - sin * a.x - cos * a.y];
}
