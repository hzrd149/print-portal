// The folded envelope's two faces as design surfaces. Pure.
//
// The envelope is designed as it is seen once folded: its front and its back,
// each upright. A face is a rectangle (the folded envelope's bounds) covered
// by pieces of paper: the parts of panels seen there, some lying over others,
// with gaps where no paper is. Anything placed on a face is printed onto the
// sheet piece by piece: clipped to each piece it covers and carried back to
// the sheet through that piece's fold. So one picture can run across a seam
// or over a flap's edge and line up once folded, and nothing prints over a
// gap.
//
// The front is the folded envelope as fold-anim.ts leaves it, turned over and
// upright. The back is the same paper seen from below, mirrored left to right
// as when you turn the envelope over about its up–down axis.
import { foldedBounds, foldFrame } from './fold-anim.ts';
import {
  type Affine,
  apply,
  centroid,
  clipHalfPlane,
  compose,
  invert,
  polygonArea,
  side as sideOf,
} from './folds/geometry.ts';
import { layoutFor } from './folds/index.ts';
import type { FoldLayout, PanelRole } from './folds/types.ts';
import type { Element, Letter, Point, SideId } from './model.ts';

export type FaceId = 'front' | 'back';

export const FACES: FaceId[] = ['front', 'back'];

/** A piece of paper seen on a face: the visible part of one panel face. */
export interface Piece {
  /** The sheet panel, and which side of the sheet shows here. */
  panel: string;
  side: SideId;
  role: PanelRole;
  /** The visible part, a convex polygon in face mm (one panel may show as several pieces). */
  polygon: Point[];
  /** Face mm to that side's sheet mm. Always a rotation and a shift, never a mirror. */
  toSheet: Affine;
}

export interface EnvelopeFace {
  id: FaceId;
  width: number;
  height: number;
  /** Top piece first is not implied: pieces never overlap, they are already cut to what shows. */
  pieces: Piece[];
  /** Every panel's whole outline on this face, nearest last (the paper, drawn back to front). */
  outlines: Point[][];
  /** The visible parts of those outlines' edges: the seams and flap edges one sees. */
  seams: { a: Point; b: Point }[];
}

/** Pieces smaller than this (mm²) are slivers from rounding, not paper. */
const SLIVER = 0.5;

/** `p` minus the convex polygon `q`, as disjoint convex pieces. */
export function subtractConvex(p: Point[], q: Point[]): Point[][] {
  if (p.length < 3) return [];
  const c = centroid(q);
  const out: Point[][] = [];
  let rest = p;
  for (let i = 0; i < q.length && rest.length >= 3; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue;
    const inside = sideOf(a, b, c) > 0 ? 1 : -1;
    const outer = clipHalfPlane(rest, a, b, inside === 1 ? -1 : 1);
    if (outer.length >= 3 && Math.abs(polygonArea(outer)) > 1e-6) out.push(outer);
    rest = clipHalfPlane(rest, a, b, inside);
  }
  return out;
}

/** The intersection of two convex polygons. */
export function intersectConvex(p: Point[], q: Point[]): Point[] {
  const c = centroid(q);
  let rest = p;
  for (let i = 0; i < q.length && rest.length >= 3; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue;
    rest = clipHalfPlane(rest, a, b, sideOf(a, b, c) > 0 ? 1 : -1);
  }
  return rest.length >= 3 ? rest : [];
}

const CACHE = new WeakMap<FoldLayout, Record<FaceId, EnvelopeFace>>();

/** The folded envelope's front and back. */
export function envelopeFaces(layout: FoldLayout): Record<FaceId, EnvelopeFace> {
  const cached = CACHE.get(layout);
  if (cached) return cached;
  const frames = foldFrame(layout, layout.steps.length);
  const box = foldedBounds(layout);
  const panels = new Map(layout.panels.map((p) => [p.id, p]));
  // View mm to face mm: the front as seen, the back mirrored left to right.
  const views: Record<FaceId, Affine> = {
    front: [1, 0, 0, 1, -box.x, -box.y],
    back: [-1, 0, 0, 1, box.x + box.width, -box.y],
  };
  const faces = {} as Record<FaceId, EnvelopeFace>;
  for (const id of FACES) {
    const fromView = views[id];
    // The faces turned this way, nearest first: from above the highest, from below the lowest.
    const seen = frames
      .filter((f) => (id === 'front' ? f.visible : !f.visible))
      .sort((a, b) => (id === 'front' ? b.z - a.z : a.z - b.z));
    const pieces: Piece[] = [];
    const covering: Point[][] = [];
    const outlines: Point[][] = [];
    for (const f of seen) {
      const panel = panels.get(f.panel);
      if (!panel) continue;
      const toFace = compose(fromView, f.matrix);
      const whole = panel.polygon.map((q) => apply(toFace, q));
      outlines.unshift(whole);
      let parts = [whole];
      for (const c of covering) parts = parts.flatMap((part) => subtractConvex(part, c));
      covering.push(whole);
      for (const polygon of parts) {
        if (Math.abs(polygonArea(polygon)) < SLIVER) continue;
        pieces.push({ panel: panel.id, side: f.side, role: panel.role, polygon, toSheet: invert(toFace) });
      }
    }
    faces[id] = { id, width: box.width, height: box.height, pieces, outlines, seams: visibleEdges(outlines) };
  }
  CACHE.set(layout, faces);
  return faces;
}

/** How far inside a nearer layer an edge must lie to count as covered, mm: edges along a layer's own border still show. */
const COVER_INSET = 0.2;

/** The parameter interval of `a→b` that lies inside the convex polygon (shrunk by `inset`), or null. */
function insideInterval(a: Point, b: Point, poly: Point[], inset: number): [number, number] | null {
  const c = centroid(poly);
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 1e-9) continue;
    // Signed distance towards the inside, minus the inset.
    const s = sideOf(p, q, c) > 0 ? 1 : -1;
    const d = (pt: Point) => (s * sideOf(p, q, pt)) / len - inset;
    const da = d(a);
    const db = d(b);
    if (da < 0 && db < 0) return null;
    if (da < 0) t0 = Math.max(t0, da / (da - db));
    else if (db < 0) t1 = Math.min(t1, da / (da - db));
  }
  return t0 < t1 ? [t0, t1] : null;
}

/** The parts of each outline's edges that no nearer outline covers. Outlines are nearest last. */
export function visibleEdges(outlines: Point[][]): { a: Point; b: Point }[] {
  const out: { a: Point; b: Point }[] = [];
  outlines.forEach((poly, k) => {
    const nearer = outlines.slice(k + 1);
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) return;
      const covered = nearer
        .map((q) => insideInterval(a, b, q, COVER_INSET))
        .filter((iv): iv is [number, number] => iv !== null)
        .sort((x, y) => x[0] - y[0]);
      let t = 0;
      const at = (u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      for (const [s, e] of covered) {
        if (s > t && (s - t) * len > 0.5) out.push({ a: at(t), b: at(s) });
        t = Math.max(t, e);
      }
      if ((1 - t) * len > 0.5) out.push({ a: at(t), b: at(1) });
    });
  });
  return out;
}

/** The piece of a face under a point, if any. */
export function pieceAt(face: EnvelopeFace, p: Point): Piece | undefined {
  return face.pieces.find((piece) => {
    const c = centroid(piece.polygon);
    return piece.polygon.every((a, i) => {
      const b = piece.polygon[(i + 1) % piece.polygon.length];
      return sideOf(a, b, p) * sideOf(a, b, c) >= -1e-6;
    });
  });
}

/** Degrees clockwise that an affine map turns things by. */
export function turnOf(m: Affine): number {
  return (Math.atan2(m[1], m[0]) * 180) / Math.PI;
}

/** Move a box by a rigid map: its centre carried over, its rotation added to. */
export function moveBox<T extends Element>(e: T, m: Affine): T {
  const c = apply(m, { x: e.x + e.width / 2, y: e.y + e.height / 2 });
  let rotation = e.rotation + turnOf(m);
  rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
  rotation = Math.round(rotation * 1e6) / 1e6;
  if (Object.is(rotation, -0) || rotation === -180) rotation = rotation === -180 ? 180 : 0;
  return { ...e, x: c.x - e.width / 2, y: c.y - e.height / 2, rotation };
}

/**
 * Move a draft's outside elements (from before the envelope was designed
 * folded) onto the face where their centre shows. Elements on paper hidden
 * once folded stay on the outside sheet, where they still print.
 */
export function migrateOutside(letter: Letter, layout: FoldLayout): Letter {
  if (!letter.outside.elements.length) return letter;
  const faces = envelopeFaces(layout);
  const keep: Element[] = [];
  const moved: Record<FaceId, Element[]> = { front: [], back: [] };
  for (const e of letter.outside.elements) {
    const c = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
    let placed = false;
    for (const id of FACES) {
      for (const piece of faces[id].pieces) {
        if (piece.side !== 'outside') continue;
        const at = apply(invert(piece.toSheet), c);
        if (pieceAt({ ...faces[id], pieces: [piece] }, at)) {
          moved[id].push(moveBox(e, invert(piece.toSheet)));
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed) keep.push(e);
  }
  return {
    ...letter,
    outside: { elements: keep },
    front: { elements: [...letter.front.elements, ...moved.front] },
    back: { elements: [...letter.back.elements, ...moved.back] },
  };
}

/** Bring a loaded draft up to date: older drafts' outside decorations move onto the envelope's faces. */
export function upgradeLetter(letter: Letter): Letter {
  if (!letter.outside.elements.length) return letter;
  try {
    return migrateOutside(letter, layoutFor(letter));
  } catch {
    return letter;
  }
}
