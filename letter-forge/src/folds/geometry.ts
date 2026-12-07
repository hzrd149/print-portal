// Plane geometry for fold templates, the design canvas and the fold preview.
// Pure. Points are sheet millimetres, y down (see model.ts). Every panel is a
// convex polygon (a rectangle cut by straight creases stays convex), so the
// polygon tests here assume convex polygons.
import type { Box, Paper, Point, SideId } from '../model.ts';
import {
  TURN_OVER,
  type FoldLayout,
  type FoldLine,
  type FoldStep,
  type Panel,
  type PanelRole,
  type TextRegion,
} from './types.ts';

const EPS = 1e-6;

/**
 * A 2D affine map in SVG `matrix(a b c d e f)` order:
 * x' = a·x + c·y + e, y' = b·x + d·y + f.
 */
export type Affine = [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function apply(m: Affine, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** `outer ∘ inner`: apply `inner` first. */
export function compose(outer: Affine, inner: Affine): Affine {
  const [a, b, c, d, e, f] = outer;
  const [A, B, C, D, E, F] = inner;
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
}

export function invert(m: Affine): Affine {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < EPS) throw Error('Affine map is not invertible');
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** The map that scales distances from the line `a→b` by `k` (−1 reflects across it, 0 flattens onto it). */
export function scaleAcross(a: Point, b: Point, k: number): Affine {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = -(b.y - a.y) / len;
  const ny = (b.x - a.x) / len;
  // p' = p + (k − 1)·((p − a)·n)·n
  const s = k - 1;
  const m00 = 1 + s * nx * nx;
  const m01 = s * nx * ny;
  const m11 = 1 + s * ny * ny;
  const dot = a.x * nx + a.y * ny;
  return [m00, m01, m01, m11, -s * dot * nx, -s * dot * ny];
}

export function reflection(a: Point, b: Point): Affine {
  return scaleAcross(a, b, -1);
}

export function reflectPoint(p: Point, a: Point, b: Point): Point {
  return apply(reflection(a, b), p);
}

export function normalizeDegrees(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return Math.abs(r - 360) < 1e-9 ? 0 : r;
}

/** Cross product of `b − a` and `p − a`: positive when `p` is clockwise of `a→b` on screen (y down). */
export function side(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

/** Absolute area. */
export function polygonArea(poly: Point[]): number {
  return Math.abs(signedArea(poly));
}

export function centroid(poly: Point[]): Point {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const cross = p.x * q.y - q.x * p.y;
    a += cross;
    x += (p.x + q.x) * cross;
    y += (p.y + q.y) * cross;
  }
  if (Math.abs(a) < EPS) return poly[0];
  return { x: x / (3 * a), y: y / (3 * a) };
}

export function bounds(points: Point[]): { x: number; y: number; width: number; height: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * Whether `p` lies in the convex polygon. A positive `tolerance` (mm) also
 * accepts points that far outside an edge; a negative one requires points to
 * lie at least that far inside every edge.
 */
export function containsPoint(poly: Point[], p: Point, tolerance = 1e-6): boolean {
  const orientation = Math.sign(signedArea(poly));
  if (orientation === 0) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < EPS) continue;
    // `side` is positive towards the interior of a clockwise (on screen) polygon.
    const inward = (orientation * side(a, b, p)) / len;
    if (inward < -tolerance) return false;
  }
  return true;
}

/** Positive for polygons listed clockwise on screen (y down). */
export function signedArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

/** The part of a convex polygon on one side of the line `a→b`: `keep` > 0 keeps the clockwise side. */
export function clipHalfPlane(poly: Point[], a: Point, b: Point, keep: 1 | -1): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(a, b, p) * keep;
    const sq = side(a, b, q) * keep;
    if (sp >= -EPS) out.push(p);
    if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return dedupe(out);
}

function dedupe(poly: Point[]): Point[] {
  return poly.filter((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return poly.length === 1 || Math.hypot(p.x - q.x, p.y - q.y) > 1e-9;
  });
}

/** The corners of a box turned `rotation` degrees clockwise about its centre. */
export function boxCorners(box: Box): Point[] {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const hw = box.width / 2;
  const hh = box.height / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([dx, dy]) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }));
}

/** Whether a (rotated) box lies wholly inside a convex polygon. */
export function polygonContainsBox(poly: Point[], box: Box, tolerance = 1e-6): boolean {
  return boxCorners(box).every((p) => containsPoint(poly, p, tolerance));
}

/** Whether two convex polygons share interior area (touching edges do not count), by separating axes. */
export function polygonsIntersect(p: Point[], q: Point[], tolerance = 1e-6): boolean {
  for (const poly of [p, q]) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      const len = Math.hypot(nx, ny);
      if (len < EPS) continue;
      const proj = (pts: Point[]) => pts.map((v) => (v.x * nx + v.y * ny) / len);
      const pp = proj(p);
      const qq = proj(q);
      if (Math.max(...pp) <= Math.min(...qq) + tolerance || Math.max(...qq) <= Math.min(...pp) + tolerance)
        return false;
    }
  }
  return true;
}

/** Whether a (rotated) box overlaps a convex polygon's interior. */
export function polygonIntersectsBox(poly: Point[], box: Box): boolean {
  return polygonsIntersect(poly, boxCorners(box));
}

/** The first polygon of `panels` holding `p`. */
export function panelAt<T extends { polygon: Point[] }>(panels: T[], p: Point): T | undefined {
  return panels.find((panel) => containsPoint(panel.polygon, p));
}

/** Distance from `p` to the segment `a–b`. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// ---------------------------------------------------------------------------
// Folding a stack of paper. A facet is a rigid piece of the sheet: its
// polygon in inside sheet coordinates, where it lies now (`m`, sheet → world),
// which face is up and its place in the stack. Folding reflects everything on
// one side of a line across it, which is exactly what folding a flat stack by
// 180° does, and reverses that part's stacking order on top of (valley) or
// under (mountain) the rest.

export interface Facet {
  polygon: Point[];
  m: Affine;
  /** True while the inside face is up. */
  up: boolean;
  /** Stacking order, higher is nearer the viewer. */
  z: number;
  /** Indices of the steps that moved this facet. */
  moves: number[];
}

/** The flat sheet: one facet, inside face up. */
export function sheetFacet(width: number, height: number): Facet {
  const polygon = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  return { polygon, m: IDENTITY, up: true, z: 0, moves: [] };
}

/** Where a facet lies now. */
export function worldPolygon(f: Facet): Point[] {
  return f.polygon.map((p) => apply(f.m, p));
}

/**
 * Fold every layer on `toward`'s side of the world line `a→b` over it,
 * splitting facets the line crosses. `selected` limits the fold to some
 * layers (lifting one flap off the stack) and `tucked` names layers the
 * moving part slides under. Returns new facets, with step `step` recorded on
 * the moved ones.
 */
export function foldStack(
  facets: Facet[],
  a: Point,
  b: Point,
  toward: Point,
  direction: 'valley' | 'mountain',
  step: number,
  selected: (f: Facet) => boolean = () => true,
  tucked: (f: Facet) => boolean = () => false,
): Facet[] {
  const sign = Math.sign(side(a, b, toward));
  if (sign === 0) throw Error('The moving side of a fold must not lie on its crease');
  const moving = sign as 1 | -1;
  const flip = reflection(a, b);
  const out: Facet[] = [];
  const moved: boolean[] = [];
  const tuck: boolean[] = [];
  for (const f of facets) {
    if (!selected(f)) {
      out.push(f);
      moved.push(false);
      tuck.push(tucked(f));
      continue;
    }
    // The crease in this facet's own sheet coordinates.
    const inv = invert(f.m);
    const sa = apply(inv, a);
    const sb = apply(inv, b);
    // `m` may mirror, which swaps which side of the sheet line maps to the moving side.
    const det = f.m[0] * f.m[3] - f.m[1] * f.m[2];
    const sheetSide = (det < 0 ? -moving : moving) as 1 | -1;
    const go = clipHalfPlane(f.polygon, sa, sb, sheetSide);
    const stay = clipHalfPlane(f.polygon, sa, sb, -sheetSide as 1 | -1);
    if (stay.length >= 3 && polygonArea(stay) > EPS) {
      out.push({ ...f, polygon: stay, moves: [...f.moves] });
      moved.push(false);
      tuck.push(tucked(f));
    }
    if (go.length >= 3 && polygonArea(go) > EPS) {
      out.push({ polygon: go, m: compose(flip, f.m), up: !f.up, z: f.z, moves: [...f.moves, step] });
      moved.push(true);
      tuck.push(false);
    }
  }
  const z = restack(
    out.map((f) => f.z),
    moved,
    direction,
    tuck,
  );
  return out.map((f, i) => ({ ...f, z: z[i] }));
}

/**
 * New stacking order after a fold: the moving layers turn over, which
 * reverses their order, and land on top (valley) or underneath (mountain);
 * tucked layers then go back on top of them. Returns ranks 0..n−1 by index;
 * layers that shared a level (side by side) keep one rank each.
 */
export function restack(
  z: number[],
  moved: boolean[],
  direction: 'valley' | 'mountain',
  tucked: boolean[] = [],
): number[] {
  const byLevel = z.map((_, i) => i).sort((p, q) => z[p] - z[q] || p - q);
  const still = byLevel.filter((i) => !moved[i] && !tucked[i]);
  const tuck = byLevel.filter((i) => !moved[i] && tucked[i]);
  const turned = byLevel.filter((i) => moved[i]).reverse();
  const order =
    direction === 'valley' ? [...still, ...turned, ...tuck] : [...turned, ...byLevel.filter((i) => !moved[i])];
  const rank: number[] = [];
  order.forEach((i, r) => {
    rank[i] = r;
  });
  return rank;
}

/**
 * How much of a facet's face is seen from above (`from` 'above') or below,
 * as a fraction of sample points not covered by another facet. Folded paper
 * lies flat, so coverage is a point-in-polygon test in world coordinates.
 */
export function visibleFraction(facets: Facet[], index: number, from: 'above' | 'below', samples = 24): number {
  const f = facets[index];
  const box = bounds(f.polygon);
  const others = facets.filter((g, i) => i !== index && (from === 'above' ? g.z > f.z : g.z < f.z)).map(worldPolygon);
  let total = 0;
  let seen = 0;
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < samples; j++) {
      const p = { x: box.x + ((i + 0.5) / samples) * box.width, y: box.y + ((j + 0.5) / samples) * box.height };
      if (!containsPoint(f.polygon, p, -0.2)) continue;
      total++;
      const w = apply(f.m, p);
      if (!others.some((poly) => containsPoint(poly, w, -0.2))) seen++;
    }
  }
  return total === 0 ? 0 : seen / total;
}

// ---------------------------------------------------------------------------
// The outside of the sheet. The outside is drawn upright as printed, which
// is the back of the inside turned over the template's `flip` edge: over a
// long edge (portrait: left and right swap) x mirrors, over a short edge
// (top and bottom swap) y mirrors. Mirroring is its own inverse, so the same
// map takes outside coordinates to inside ones and back.

export function outsideMap(paper: { width: number; height: number }, flip: 'long-edge' | 'short-edge'): Affine {
  return flip === 'long-edge' ? [-1, 0, 0, 1, paper.width, 0] : [1, 0, 0, -1, 0, paper.height];
}

export function outsideToInside(
  p: Point,
  paper: { width: number; height: number },
  flip: 'long-edge' | 'short-edge',
): Point {
  return apply(outsideMap(paper, flip), p);
}

export function insideToOutside(
  p: Point,
  paper: { width: number; height: number },
  flip: 'long-edge' | 'short-edge',
): Point {
  return apply(outsideMap(paper, flip), p);
}

// ---------------------------------------------------------------------------
// Building a template's layout. A template describes its folding sequence as
// creases on the flat sheet; folding a simulated sheet through it yields the
// panels (the rigid pieces between all creases, including the ones a fold
// makes through layers stacked earlier), and where each piece ends up decides
// its role: an outside face seen from below is the envelope front, one seen
// from above is its back or a flap, an inside face seen at all is a flap, and
// every other inside face carries the letter.

export interface StepSpec {
  id: string;
  /** The crease as it lies on the part that stays put, in sheet mm. */
  a: Point;
  b: Point;
  /** Any point on the side that moves. */
  toward: Point;
  direction: 'valley' | 'mountain';
  instruction: string;
  /** Outside faces this step moves into view are a closing flap rather than the plain back. */
  flap?: boolean;
  /** Lift only the layers these earlier steps moved, instead of the whole stack. */
  only?: string[];
  /** Tuck the moving part under the layers these earlier steps left on top. */
  tuck?: string[];
}

export interface LayoutSpec {
  paper: Paper;
  flip: 'long-edge' | 'short-edge';
  /** Creases made only to line things up (fold in half and unfold), with no step of their own. */
  guides: FoldLine[];
  steps: StepSpec[];
  /** The instruction for turning the finished envelope over. */
  turnOver: string;
  /** The envelope's "up" while folding, a sheet direction: address and back read upright with it. */
  up: Point;
  flapLabel: string;
  textRegions(panels: Panel[]): TextRegion[];
}

const LABELS: Record<PanelRole, string> = {
  letter: 'Letter',
  front: 'Envelope front',
  back: 'Envelope back',
  flap: 'Flap',
  hidden: 'Hidden when folded',
};

/** A side's panel id for facet `k`: `in-k` and `out-k` are the two faces of one piece (fold-anim's `twinOf`). */
export function panelId(side: SideId, k: number): string {
  return `${side === 'inside' ? 'in' : 'out'}-${k}`;
}

/**
 * Fold the sheet through `steps`. Returns the final facets and, per step, the
 * crease as it lies on the sheet: its chord across the lowest layer under
 * it, which stays put and is also where the fold preview finds its hinge.
 */
export function foldSheet(
  paper: { width: number; height: number },
  steps: StepSpec[],
): { facets: Facet[]; creases: FoldLine[] } {
  let facets = [sheetFacet(paper.width, paper.height)];
  const creases: FoldLine[] = [];
  steps.forEach((s, i) => {
    const lifted = stepIndices(steps, s.only);
    const selected = (f: Facet) => lifted.size === 0 || f.moves.some((m) => lifted.has(m));
    const tucks = stepIndices(steps, s.tuck);
    const tucked = (f: Facet) => tucks.has(lastMove(f.moves, i));
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const holder = facets
      .filter((f) => selected(f) && containsPoint(worldPolygon(f), mid, 1e-3))
      .sort((p, q) => p.z - q.z)[0];
    if (!holder) throw Error(`Fold ${s.id} has no paper under its crease`);
    const inv = invert(holder.m);
    const [a, b] = chord(holder.polygon, apply(inv, s.a), apply(inv, s.b));
    // A layer lying outside up sees the fold the other way round from the inside.
    const kind = holder.up ? s.direction : s.direction === 'valley' ? 'mountain' : 'valley';
    creases.push({ id: s.id, a, b, kind });
    facets = foldStack(facets, s.a, s.b, s.toward, s.direction, i, selected, tucked);
  });
  return { facets, creases };
}

function stepIndices(steps: StepSpec[], ids: string[] = []): Set<number> {
  return new Set(
    ids.map((id) => {
      const i = steps.findIndex((t) => t.id === id);
      if (i < 0) throw Error(`Unknown fold step ${id}`);
      return i;
    }),
  );
}

/** The last step before `step` that moved a facet, −1 if none did. */
function lastMove(moves: number[], step: number): number {
  return Math.max(-1, ...moves.filter((m) => m < step));
}

/** Where the line through `a` and `b` crosses a convex polygon, as a segment in the direction `a→b`. */
export function chord(poly: Point[], a: Point, b: Point): [Point, Point] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(a, b, p);
    const sq = side(a, b, q);
    if (Math.abs(sp) < 1e-9) ts.push(param(p));
    else if (Math.sign(sp) !== Math.sign(sq) && Math.abs(sq) >= 1e-9) {
      const t = sp / (sp - sq);
      ts.push(param({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }));
    }
  }
  function param(p: Point): number {
    return ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  }
  const lo = Math.min(...ts);
  const hi = Math.max(...ts);
  return [
    { x: a.x + dx * lo, y: a.y + dy * lo },
    { x: a.x + dx * hi, y: a.y + dy * hi },
  ];
}

export function buildLayout(spec: LayoutSpec): FoldLayout {
  const { paper, flip, up } = spec;
  const folded = foldSheet(paper, spec.steps);
  const facets = folded.facets
    // Stable, readable order: top to bottom, then left to right on the inside.
    .map((f) => ({ f, c: centroid(f.polygon) }))
    .sort((p, q) => Math.round(p.c.y / 5) - Math.round(q.c.y / 5) || p.c.x - q.c.x)
    .map(({ f }) => f);
  const outside = outsideMap(paper, flip);
  const flapSteps = new Set(spec.steps.flatMap((s, i) => (s.flap ? [i] : [])));
  // Turning over about an axis along `up` keeps the envelope's top at the top.
  const turn = reflection({ x: 0, y: 0 }, up);

  const inside: Panel[] = [];
  const outsidePanels: Panel[] = [];
  facets.forEach((f, k) => {
    const seenAbove = visibleFraction(facets, k, 'above') > 0;
    const seenBelow = visibleFraction(facets, k, 'below') > 0;
    const insideSeen = f.up ? seenAbove : seenBelow;
    const outsideAbove = !f.up && seenAbove;
    const outsideBelow = f.up && seenBelow;
    const isFlap = f.moves.some((s) => flapSteps.has(s));
    const insideRole: PanelRole = insideSeen ? 'flap' : 'letter';
    const outsideRole: PanelRole = outsideBelow ? 'front' : outsideAbove ? (isFlap ? 'flap' : 'back') : 'hidden';
    const linear = (m: Affine): Affine => [m[0], m[1], m[2], m[3], 0, 0];
    const insideView = insideSeen && !f.up ? compose(turn, linear(f.m)) : linear(f.m);
    const outsideView = compose(outsideBelow ? compose(turn, linear(f.m)) : linear(f.m), linear(outside));
    inside.push({
      id: panelId('inside', k),
      side: 'inside',
      role: insideRole,
      polygon: f.polygon,
      label: insideRole === 'flap' ? spec.flapLabel : LABELS[insideRole],
      upright: insideRole === 'flap' ? uprightFor(insideView, up) : 0,
    });
    outsidePanels.push({
      id: panelId('outside', k),
      side: 'outside',
      role: outsideRole,
      polygon: f.polygon.map((p) => apply(outside, p)),
      label: outsideRole === 'flap' ? spec.flapLabel : LABELS[outsideRole],
      upright: outsideRole === 'hidden' ? 0 : uprightFor(outsideView, up),
    });
  });

  const steps: FoldStep[] = spec.steps.map((s, i) => {
    const tucks = stepIndices(spec.steps, s.tuck);
    const step: FoldStep = {
      fold: s.id,
      moving: facets.flatMap((f, k) => (f.moves.includes(i) ? [panelId('inside', k)] : [])),
      direction: s.direction,
      instruction: s.instruction,
    };
    if (tucks.size > 0)
      step.tuck = facets.flatMap((f, k) => (tucks.has(lastMove(f.moves, i)) ? [panelId('inside', k)] : []));
    return step;
  });
  steps.push({ fold: TURN_OVER, moving: inside.map((p) => p.id), direction: 'mountain', instruction: spec.turnOver });

  const folds: FoldLine[] = [...spec.guides, ...folded.creases];
  const front = outsidePanels.filter((p) => p.role === 'front');
  if (front.length !== 1) throw Error(`A fold needs one envelope front, found ${front.length}`);
  const panels = [...inside, ...outsidePanels];
  return {
    paper,
    folds,
    panels,
    textRegions: spec.textRegions(panels),
    steps,
    flip,
    addressSpot: frontSpot(front[0], (w, h) => {
      const width = Math.min(90, w * 0.55);
      const height = Math.min(30, h * 0.38);
      return { x: 0, y: h * 0.15, width, height };
    }),
    stampSpot: frontSpot(front[0], (w, h) => ({ x: w / 2 - 16, y: -h / 2 + 18, width: 20, height: 24 })),
  };
}

/**
 * Every inside face of both folds stays hidden once folded (the builder's
 * roles show it), and the letter is read unfolded, upright in portrait, so
 * its words may cross creases as in any folded letter. The body runs in two
 * regions split by the centre crease, the one crease straight across the
 * page, each kept `inset` mm from it and from the sheet edges.
 */
export function halfPageRegions(
  panels: Panel[],
  paper: { width: number; height: number },
  inset: number,
): TextRegion[] {
  const half = paper.height / 2;
  return [
    [inset, half - inset],
    [half + inset, paper.height - inset],
  ].map(([y0, y1], n) => {
    const r = { x: inset, y: y0, width: paper.width - 2 * inset, height: y1 - y0 };
    const centre = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    const panel = panels.find((p) => p.side === 'inside' && p.role === 'letter' && containsPoint(p.polygon, centre));
    return { id: `text-${n + 1}`, panel: panel?.id ?? '', ...r, rotation: 0 };
  });
}

/**
 * Degrees clockwise to turn content so it reads upright: `view` maps the
 * panel's own coordinates to how the panel is seen, and content's up (−y)
 * turned by the result must point along `up` there.
 */
function uprightFor(view: Affine, up: Point): number {
  const u = apply(invert(view), up);
  // Turning (0, −1) clockwise by θ gives (sin θ, −cos θ).
  const deg = (Math.atan2(u.x, -u.y) * 180) / Math.PI;
  return normalizeDegrees(Math.round(deg * 1e6) / 1e6);
}

/** How far default spots keep from the front's edges, mm. */
const SPOT_INSET = 5;

/** A box placed in a panel's reading frame: `place` gets the frame size and returns a centre offset and size. */
function frontSpot(
  panel: Panel,
  place: (width: number, height: number) => { x: number; y: number; width: number; height: number },
): FoldLayout['addressSpot'] {
  const c = centroid(panel.polygon);
  const r = (panel.upright * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  // The panel in its reading frame: turned back by `upright` about its centroid.
  const local = panel.polygon.map((p) => {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  });
  const frame = bounds(local);
  const s = place(frame.width, frame.height);
  let ox = frame.x + frame.width / 2 + s.x;
  const oy = frame.y + frame.height / 2 + s.y;
  // A cut-off corner (the diagonal fold's) pushes the box along towards the middle.
  const fits = () =>
    polygonContainsBox(
      local,
      { x: ox - s.width / 2, y: oy - s.height / 2, width: s.width, height: s.height, rotation: 0 },
      -SPOT_INSET,
    );
  const step = ox > 0 ? -1 : 1;
  for (let i = 0; i < frame.width && !fits(); i++) ox += step;
  const cx = c.x + ox * cos - oy * sin;
  const cy = c.y + ox * sin + oy * cos;
  return { x: cx - s.width / 2, y: cy - s.height / 2, width: s.width, height: s.height, rotation: panel.upright };
}
