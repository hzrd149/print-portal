// The 3D fold preview's math. Pure: the UI draws each panel face as a CSS 3D
// plane with the `matrix3d()` this returns, and the browser sorts the planes
// in depth and hides the faces turned away.
//
// World space is CSS's: x right and y down in sheet millimetres, z towards
// the viewer of the inside, which starts flat in the plane z = 0. A fold
// turns its moving panels (and the layers already stacked on them, which
// every step lists too) rigidly about the crease, valley folds towards that
// viewer and mountain folds away. Folded paper lies flat, so each panel is
// then lifted by `LAYER` mm per sheet beneath it, eased between the stacks
// before and after the step. The last step, `TURN_OVER`, turns the envelope
// over about its up–down axis and swings its top to the top of the view, as
// the flat preview in fold-anim.ts does: at whole steps the two agree.
import { twinOf } from './fold-anim.ts';
import { bounds, centroid, outsideMap, polygonsIntersect, restack } from './folds/geometry.ts';
import { type FoldLayout, type Panel, TURN_OVER } from './folds/types.ts';
import type { Point, SideId } from './model.ts';

/** The gap between stacked layers of paper, mm. Enough for the browser to sort them, thin enough to read as paper. */
export const LAYER = 0.35;

/** A 4×4 matrix, column-major like CSS `matrix3d()`: element (row r, column c) is `m[c * 4 + r]`. */
export type Mat4 = number[];

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** One panel face at a moment of the fold. */
export interface Face3D {
  panel: string;
  side: SideId;
  /** This side's sheet mm (z = 0) to world mm. */
  matrix: Mat4;
  /** The unit direction the face looks towards, in world space. */
  normal: Vec3;
}

export const IDENTITY4: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** `a · b`: apply `b` first. */
export function mul(a: Mat4, b: Mat4): Mat4 {
  const out = Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  return out;
}

export function translate(x: number, y: number, z: number): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

export function scale(k: number): Mat4 {
  return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
}

export function transformPoint(m: Mat4, p: Vec3): Vec3 {
  return {
    x: m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
    y: m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
    z: m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
  };
}

export function transformVector(m: Mat4, v: Vec3): Vec3 {
  return {
    x: m[0] * v.x + m[4] * v.y + m[8] * v.z,
    y: m[1] * v.x + m[5] * v.y + m[9] * v.z,
    z: m[2] * v.x + m[6] * v.y + m[10] * v.z,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** The rotation by `angle` radians about the line through `a` along `axis` (Rodrigues). */
export function rotateAbout(a: Vec3, axis: Vec3, angle: number): Mat4 {
  const { x, y, z } = normalize(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const r: Mat4 = [
    t * x * x + c,
    t * x * y + s * z,
    t * x * z - s * y,
    0,
    t * x * y - s * z,
    t * y * y + c,
    t * y * z + s * x,
    0,
    t * x * z + s * y,
    t * y * z - s * x,
    t * z * z + c,
    0,
    0,
    0,
    0,
    1,
  ];
  return mul(translate(a.x, a.y, a.z), mul(r, translate(-a.x, -a.y, -a.z)));
}

/**
 * The outside sheet's coordinates to the inside sheet's, as a proper
 * rotation: the in-plane mirror of the duplex flip, and z reversed so the
 * outside face looks the other way from its inside twin.
 */
function outside3(layout: FoldLayout): Mat4 {
  const [a, b, c, d, e, f] = outsideMap(layout.paper, layout.flip);
  return [a, b, 0, 0, c, d, 0, 0, 0, 0, -1, 0, e, f, 0, 1];
}

/** A CSS `matrix3d()` for a matrix. */
export function matrix3dCss(m: Mat4): string {
  return `matrix3d(${m.map((v) => (Math.abs(v) < 1e-9 ? 0 : Number(v.toFixed(6)))).join(',')})`;
}

interface Folded {
  /** Inside sheet → world, per inside panel, with no lift. */
  m: Mat4[];
  /** Stacking order of the panels (higher is nearer the inside's viewer). */
  z: number[];
}

function insidePanels(layout: FoldLayout): Panel[] {
  return layout.panels.filter((p) => p.side === 'inside');
}

/** The fold steps that crease (every step but the final turn over). */
function foldCount(layout: FoldLayout): number {
  const i = layout.steps.findIndex((s) => s.fold === TURN_OVER);
  if (i >= 0 && i !== layout.steps.length - 1) throw Error('Turning over must be the last step');
  return i < 0 ? layout.steps.length : i;
}

const at0 = (p: Point): Vec3 => ({ x: p.x, y: p.y, z: 0 });

/** Folds 0..`progress` (a fraction part-way through one), without the turn over and without lift. */
function fold(layout: FoldLayout, inside: Panel[], progress: number): Folded {
  const state: Folded = { m: inside.map(() => IDENTITY4), z: inside.map(() => 0) };
  const index = new Map(inside.map((p, i) => [p.id, i]));
  const n = Math.min(progress, foldCount(layout));
  for (let k = 0; k < n; k++) {
    const step = layout.steps[k];
    const frac = Math.min(1, n - k);
    const moved = inside.map(() => false);
    for (const id of step.moving) {
      const i = index.get(id);
      if (i === undefined) throw Error(`A fold step moves unknown panel ${id}`);
      moved[i] = true;
    }
    const line = layout.folds.find((f) => f.id === step.fold);
    if (!line) throw Error(`Fold step names unknown crease ${step.fold}`);
    const mid = { x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 };
    const holder = inside.findIndex((p, i) => !moved[i] && containsMid(p.polygon, mid));
    if (holder < 0) throw Error(`Crease ${step.fold} lies on no panel that stays put`);
    const a = transformPoint(state.m[holder], at0(line.a));
    const b = transformPoint(state.m[holder], at0(line.b));
    const axis = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    // Which way round the axis lifts the moving part towards the viewer: try a small turn.
    const first = moved.indexOf(true);
    const probe = transformPoint(state.m[first], at0(centroid(inside[first].polygon)));
    const lifted = transformPoint(rotateAbout(a, axis, 0.01), probe).z - probe.z;
    const towards = lifted >= 0 ? 1 : -1;
    const angle = (step.direction === 'valley' ? towards : -towards) * Math.PI * frac;
    const r = rotateAbout(a, axis, angle);
    inside.forEach((_, i) => {
      if (moved[i]) state.m[i] = mul(r, state.m[i]);
    });
    // The stacking changes once the moving part passes upright; until then it simply rises (or sinks).
    if (frac > 0.5) {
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
  return state;
}

function containsMid(poly: Point[], p: Point): boolean {
  // Inclusive of the edges: a crease runs along the edge of the panel holding it.
  return polygonsIntersect(poly, [
    { x: p.x - 1e-3, y: p.y - 1e-3 },
    { x: p.x + 1e-3, y: p.y - 1e-3 },
    { x: p.x + 1e-3, y: p.y + 1e-3 },
    { x: p.x - 1e-3, y: p.y + 1e-3 },
  ], -1e-9);
}

/**
 * How many sheets lie beneath each panel when the paper is flat after `k`
 * whole folds: one more than the highest overlapping panel below it.
 */
function levelsAfter(layout: FoldLayout, inside: Panel[], k: number): number[] {
  const state = fold(layout, inside, k);
  const flat = inside.map((p, i) =>
    p.polygon.map((q) => {
      const v = transformPoint(state.m[i], at0(q));
      return { x: v.x, y: v.y };
    }),
  );
  const order = inside.map((_, i) => i).sort((p, q) => state.z[p] - state.z[q] || p - q);
  const level = inside.map(() => 0);
  order.forEach((i, r) => {
    for (const j of order.slice(0, r)) {
      if (level[j] + 1 > level[i] && polygonsIntersect(flat[i], flat[j], 0.05)) level[i] = level[j] + 1;
    }
  });
  return level;
}

const LEVELS = new WeakMap<FoldLayout, number[][]>();

function levels(layout: FoldLayout, inside: Panel[]): number[][] {
  let cached = LEVELS.get(layout);
  if (!cached) {
    cached = Array.from({ length: foldCount(layout) + 1 }, (_, k) => levelsAfter(layout, inside, k));
    LEVELS.set(layout, cached);
  }
  return cached;
}

/**
 * Every panel face at progress `t`, from 0 (the flat sheet, inside up) to
 * `steps.length` (folded and turned over, front up). Fractions are part-way
 * through a step. Each inside panel gives two faces: the inside and its
 * outside twin, looking opposite ways.
 */
export function foldScene(layout: FoldLayout, t: number): Face3D[] {
  const inside = insidePanels(layout);
  const total = layout.steps.length;
  const progress = Math.max(0, Math.min(total, t));
  const folds = foldCount(layout);
  const state = fold(layout, inside, progress);

  // Lift each layer above the ones beneath it, easing from one stack to the next.
  const stacks = levels(layout, inside);
  const k0 = Math.min(folds, Math.floor(progress));
  const k1 = Math.min(folds, Math.ceil(progress));
  const frac = progress >= folds ? 0 : progress - k0;
  const ease = frac * frac * (3 - 2 * frac);
  const lift = inside.map((_, i) => LAYER * (stacks[k0][i] + (stacks[k1][i] - stacks[k0][i]) * ease));
  let world = state.m.map((m, i) => mul(translate(0, 0, lift[i]), m));

  const turning = progress > folds ? progress - folds : 0;
  if (turning > 0) {
    const turn = turnOver(layout, inside, state, Math.max(...lift), turning);
    world = world.map((m) => mul(turn, m));
  }

  const out3 = outside3(layout);
  const faces: Face3D[] = [];
  inside.forEach((p, i) => {
    const inner = world[i];
    const outer = mul(world[i], out3);
    faces.push({ panel: p.id, side: 'inside', matrix: inner, normal: normalize(transformVector(inner, { x: 0, y: 0, z: 1 })) });
    faces.push({
      panel: twinOf(layout, p.id),
      side: 'outside',
      matrix: outer,
      normal: normalize(transformVector(outer, { x: 0, y: 0, z: 1 })),
    });
  });
  return faces;
}

/**
 * Turning over: a half turn about the envelope's up–down axis through the
 * middle of the folded stack, then (at the same pace) a swing about the view
 * axis that brings its top to the top of the view.
 */
function turnOver(layout: FoldLayout, inside: Panel[], state: Folded, thickness: number, frac: number): Mat4 {
  const box = bounds(inside.flatMap((p, i) => p.polygon.map((q) => transformPoint(state.m[i], at0(q)))));
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2, z: thickness / 2 };
  // The envelope's up, read off the address spot: its rotation reads upright on the front.
  const r = (layout.addressSpot.rotation * Math.PI) / 180;
  const front = layout.panels.find((p) => p.role === 'front');
  if (!front) throw Error('A fold needs an envelope front');
  const twin = inside.findIndex((p) => p.id === twinOf(layout, front.id));
  const m = mul(state.m[twin], outside3(layout));
  const up = normalize(transformVector(m, { x: Math.sin(r), y: -Math.cos(r), z: 0 }));
  const flip = rotateAbout(c, up, Math.PI * frac);
  let swing = -Math.PI / 2 - Math.atan2(up.y, up.x);
  swing = Math.atan2(Math.sin(swing), Math.cos(swing));
  return mul(rotateAbout(c, { x: 0, y: 0, z: 1 }, swing * frac), flip);
}

/** The centre and radius of the paper at progress `t`, to frame the view. */
export function sceneSphere(layout: FoldLayout, t: number): { center: Vec3; radius: number } {
  const faces = foldScene(layout, t).filter((f) => f.side === 'inside');
  const polygons = new Map(layout.panels.map((p) => [p.id, p.polygon]));
  const points = faces.flatMap((f) => polygons.get(f.panel)!.map((q) => transformPoint(f.matrix, at0(q))));
  const lo = { x: Infinity, y: Infinity, z: Infinity };
  const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of points) {
    lo.x = Math.min(lo.x, p.x);
    lo.y = Math.min(lo.y, p.y);
    lo.z = Math.min(lo.z, p.z);
    hi.x = Math.max(hi.x, p.x);
    hi.y = Math.max(hi.y, p.y);
    hi.z = Math.max(hi.z, p.z);
  }
  const center = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 };
  const radius = Math.max(...points.map((p) => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)));
  return { center, radius };
}
