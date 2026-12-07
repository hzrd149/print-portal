// Built-in decorative art, patterns and shapes as SVG path data, plus the
// small amount of path geometry both renderers share. Pure.
//
// One path string goes to both renderers: the SVG renderer draws it as is,
// and the PDF renderer turns it into PDF path operators with `parsePath`.
// Art lives in its own unit box and is fitted into an element's box
// (aspect kept, centred). Patterns are a tile repeated across (or around) a
// box; `patternPaths` expands the repetition into one path per part, so the
// SVG and the PDF tile identically.
import type { ShapeKind } from './model.ts';

// ---------------------------------------------------------------------------
// Matrices

/** An affine matrix `[a, b, c, d, e, f]`: x' = a·x + c·y + e, y' = b·x + d·y + f (SVG and PDF agree). */
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m · n`: apply `n` first, then `m` (as `transform="matrix(m) matrix(n)"`). */
export function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function translate(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y];
}

export function scale(sx: number, sy = sx): Matrix {
  return [sx, 0, 0, sy, 0, 0];
}

/** Clockwise degrees (y grows down) about (cx, cy). */
export function rotate(degrees: number, cx = 0, cy = 0): Matrix {
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
}

/** From a box's local frame (origin at its top-left, unrotated) to its parent: rotation about the box centre. */
export function boxMatrix(box: { x: number; y: number; width: number; height: number; rotation: number }): Matrix {
  return mul(translate(box.x, box.y), rotate(box.rotation || 0, box.width / 2, box.height / 2));
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function matrixCss(m: Matrix): string {
  return `matrix(${m.map(num).join(' ')})`;
}

// ---------------------------------------------------------------------------
// Paths

/** A normalized path segment: absolute moves, lines, cubic curves and closes only. */
export type Seg =
  | { c: 'M'; x: number; y: number }
  | { c: 'L'; x: number; y: number }
  | { c: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { c: 'Z' };

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const TOKEN = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([\s,]+)|(.)/g;

/**
 * Parse SVG path data into absolute M/L/C/Z segments (quadratics, smooth
 * curves and arcs become cubics). Throws on anything that is not valid path
 * data, so tests can check every built-in path.
 */
export function parsePath(d: string): Seg[] {
  const tokens: (string | number)[] = [];
  for (const m of d.matchAll(TOKEN)) {
    if (m[4] !== undefined) throw Error(`Bad path character "${m[4]}" at ${m.index}`);
    if (m[1] !== undefined) tokens.push(m[1]);
    else if (m[2] !== undefined) tokens.push(Number(m[2]));
  }
  const out: Seg[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  // The previous segment's second control point, for S and T reflection.
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  let cmd = '';
  if (tokens.length && typeof tokens[0] !== 'string') throw Error('Path must start with a command');
  while (i < tokens.length) {
    const t = tokens[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
      if (cmd === 'z' || cmd === 'Z') {
        out.push({ c: 'Z' });
        cx = sx;
        cy = sy;
        lastC = lastQ = null;
        continue;
      }
    } else if (!cmd || cmd === 'z' || cmd === 'Z') throw Error('Numbers without a command');
    const lower = cmd.toLowerCase();
    const n = ARGS[lower]!;
    const a: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = tokens[i++];
      if (typeof v !== 'number') throw Error(`Command ${cmd} needs ${n} numbers`);
      a.push(v);
    }
    if (!out.length && lower !== 'm') throw Error('Path must start with a move');
    const rel = cmd !== cmd.toUpperCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    let nextC: [number, number] | null = null;
    let nextQ: [number, number] | null = null;
    switch (lower) {
      case 'm':
        cx = a[0]! + ox;
        cy = a[1]! + oy;
        sx = cx;
        sy = cy;
        out.push({ c: 'M', x: cx, y: cy });
        // Further pairs after a move are lines.
        cmd = rel ? 'l' : 'L';
        break;
      case 'l':
        cx = a[0]! + ox;
        cy = a[1]! + oy;
        out.push({ c: 'L', x: cx, y: cy });
        break;
      case 'h':
        cx = a[0]! + ox;
        out.push({ c: 'L', x: cx, y: cy });
        break;
      case 'v':
        cy = a[0]! + oy;
        out.push({ c: 'L', x: cx, y: cy });
        break;
      case 'c':
      case 's': {
        let x1: number;
        let y1: number;
        let k = 0;
        if (lower === 'c') {
          x1 = a[k++]! + ox;
          y1 = a[k++]! + oy;
        } else {
          x1 = lastC ? 2 * cx - lastC[0] : cx;
          y1 = lastC ? 2 * cy - lastC[1] : cy;
        }
        const x2 = a[k++]! + ox;
        const y2 = a[k++]! + oy;
        const x = a[k++]! + ox;
        const y = a[k++]! + oy;
        out.push({ c: 'C', x1, y1, x2, y2, x, y });
        nextC = [x2, y2];
        cx = x;
        cy = y;
        break;
      }
      case 'q':
      case 't': {
        let qx: number;
        let qy: number;
        let k = 0;
        if (lower === 'q') {
          qx = a[k++]! + ox;
          qy = a[k++]! + oy;
        } else {
          qx = lastQ ? 2 * cx - lastQ[0] : cx;
          qy = lastQ ? 2 * cy - lastQ[1] : cy;
        }
        const x = a[k++]! + ox;
        const y = a[k++]! + oy;
        out.push({
          c: 'C',
          x1: cx + (2 / 3) * (qx - cx),
          y1: cy + (2 / 3) * (qy - cy),
          x2: x + (2 / 3) * (qx - x),
          y2: y + (2 / 3) * (qy - y),
          x,
          y,
        });
        nextQ = [qx, qy];
        cx = x;
        cy = y;
        break;
      }
      case 'a': {
        const x = a[5]! + ox;
        const y = a[6]! + oy;
        if (a[3] !== 0 && a[3] !== 1) throw Error('Arc flags must be 0 or 1');
        if (a[4] !== 0 && a[4] !== 1) throw Error('Arc flags must be 0 or 1');
        out.push(...arcToCubics(cx, cy, a[0]!, a[1]!, a[2]!, a[3] === 1, a[4] === 1, x, y));
        cx = x;
        cy = y;
        break;
      }
    }
    lastC = nextC;
    lastQ = nextQ;
  }
  return out;
}

/** An elliptical arc as cubic curves (SVG implementation notes, F.6). */
function arcToCubics(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  angle: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): Seg[] {
  if ((x1 === x2 && y1 === y2) || !rx || !ry) return [{ c: 'L', x: x2, y: y2 }];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const parts = Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9);
  const step = dt / parts;
  const k = (4 / 3) * Math.tan(step / 4);
  const point = (t: number): [number, number] => [
    cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  ];
  const deriv = (t: number): [number, number] => [
    -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  ];
  const segs: Seg[] = [];
  for (let p = 0; p < parts; p++) {
    const a = t1 + p * step;
    const b = a + step;
    const [ax, ay] = point(a);
    const [bx, by] = point(b);
    const [dax, day] = deriv(a);
    const [dbx, dby] = deriv(b);
    segs.push({ c: 'C', x1: ax + k * dax, y1: ay + k * day, x2: bx - k * dbx, y2: by - k * dby, x: bx, y: by });
  }
  const last = segs[segs.length - 1] as Extract<Seg, { c: 'C' }>;
  last.x = x2;
  last.y = y2;
  return segs;
}

export function transformSegs(segs: Seg[], m: Matrix): Seg[] {
  return segs.map((s) => {
    if (s.c === 'Z') return s;
    if (s.c === 'C') {
      const [x1, y1] = apply(m, s.x1, s.y1);
      const [x2, y2] = apply(m, s.x2, s.y2);
      const [x, y] = apply(m, s.x, s.y);
      return { c: 'C', x1, y1, x2, y2, x, y };
    }
    const [x, y] = apply(m, s.x, s.y);
    return { c: s.c, x, y };
  });
}

/** Round to 1/1000 and drop trailing zeros: plenty at mm scale, and short strings. */
export function num(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

export function segsToPath(segs: Seg[]): string {
  return segs
    .map((s) => {
      if (s.c === 'Z') return 'Z';
      if (s.c === 'C') return `C${num(s.x1)} ${num(s.y1)} ${num(s.x2)} ${num(s.y2)} ${num(s.x)} ${num(s.y)}`;
      return `${s.c}${num(s.x)} ${num(s.y)}`;
    })
    .join('');
}

/** Transform path data by a matrix (result is normalized). */
export function transformPath(d: string, m: Matrix): string {
  return segsToPath(transformSegs(parsePath(d), m));
}

// Shape builders (all return path data).

const KAPPA = 0.5522847498;

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return (
    `M${num(cx + rx)} ${num(cy)}` +
    `C${num(cx + rx)} ${num(cy + ky)} ${num(cx + kx)} ${num(cy + ry)} ${num(cx)} ${num(cy + ry)}` +
    `C${num(cx - kx)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ky)} ${num(cx - rx)} ${num(cy)}` +
    `C${num(cx - rx)} ${num(cy - ky)} ${num(cx - kx)} ${num(cy - ry)} ${num(cx)} ${num(cy - ry)}` +
    `C${num(cx + kx)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ky)} ${num(cx + rx)} ${num(cy)}Z`
  );
}

export function circlePath(cx: number, cy: number, r: number): string {
  return ellipsePath(cx, cy, r, r);
}

export function polygonPath(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${num(x)} ${num(y)}`).join('') + 'Z';
}

export function rectPath(x: number, y: number, w: number, h: number, radius = 0): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (!r)
    return polygonPath([
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]);
  const k = r * (1 - KAPPA);
  return (
    `M${num(x + r)} ${num(y)}H${num(x + w - r)}C${num(x + w - k)} ${num(y)} ${num(x + w)} ${num(y + k)} ${num(x + w)} ${num(y + r)}` +
    `V${num(y + h - r)}C${num(x + w)} ${num(y + h - k)} ${num(x + w - k)} ${num(y + h)} ${num(x + w - r)} ${num(y + h)}` +
    `H${num(x + r)}C${num(x + k)} ${num(y + h)} ${num(x)} ${num(y + h - k)} ${num(x)} ${num(y + h - r)}` +
    `V${num(y + r)}C${num(x)} ${num(y + k)} ${num(x + k)} ${num(y)} ${num(x + r)} ${num(y)}Z`
  );
}

/** A star (or burst) with `n` points between two radii, first point straight up. */
export function starPath(cx: number, cy: number, rx: number, ry: number, n: number, inner: number): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const f = i % 2 ? inner : 1;
    pts.push([cx + rx * f * Math.cos(a), cy + ry * f * Math.sin(a)]);
  }
  return polygonPath(pts);
}

/** A smooth closed curve through points (Catmull-Rom as cubics). */
export function smoothClosedPath(points: [number, number][]): string {
  const n = points.length;
  const p = (i: number) => points[((i % n) + n) % n]!;
  let d = `M${num(p(0)[0])} ${num(p(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = p(i - 1);
    const [x1, y1] = p(i);
    const [x2, y2] = p(i + 1);
    const [x3, y3] = p(i + 2);
    d += `C${num(x1 + (x2 - x0) / 6)} ${num(y1 + (y2 - y0) / 6)} ${num(x2 - (x3 - x1) / 6)} ${num(y2 - (y3 - y1) / 6)} ${num(x2)} ${num(y2)}`;
  }
  return d + 'Z';
}

/** The classic heart in a 100 x 92 box. */
const HEART =
  'M50 88C22 66 4 50 4 30C4 14 16 4 29 4C39 4 46 10 50 18C54 10 61 4 71 4C84 4 96 14 96 30C96 50 78 66 50 88Z';

// ---------------------------------------------------------------------------
// Shapes (ShapeElement), built at the element's size so strokes never scale.

export function shapePath(shape: ShapeKind, w: number, h: number, radius = 0): string {
  switch (shape) {
    case 'rect':
      return rectPath(0, 0, w, h, radius);
    case 'ellipse':
      return ellipsePath(w / 2, h / 2, w / 2, h / 2);
    case 'line':
      return `M0 ${num(h / 2)}L${num(w)} ${num(h / 2)}`;
    case 'heart':
      // The heart's ink spans 4..96 x 4..88 of its box: stretch that to the element.
      return transformPath(HEART, mul(scale(w / 92, h / 84), translate(-4, -4)));
    case 'star': {
      // A five-point star reaches cos 18° of its radius sideways and sin 54° down.
      const ry = h / (1 + Math.sin((54 * Math.PI) / 180));
      return starPath(w / 2, ry, w / 2 / Math.cos((18 * Math.PI) / 180), ry, 5, 0.4);
    }
  }
}

// ---------------------------------------------------------------------------
// Art

/**
 * How a part is painted: in the element's colour, or as a shade (black) or
 * highlight (white) overlay, at `alpha`. Overlays give one-colour art depth.
 */
export type Paint = 'color' | 'shade' | 'highlight';

export interface ArtPart {
  d: string;
  paint: Paint;
  alpha?: number;
  /** Stroke width in art units; the part is stroked (round caps and joins) instead of filled. */
  stroke?: number;
  evenOdd?: boolean;
}

export type ArtCategory = 'seal' | 'sticker' | 'flourish' | 'postal';

export interface Art {
  id: string;
  label: string;
  category: ArtCategory;
  /** The unit box the parts are drawn in. */
  width: number;
  height: number;
  parts: ArtPart[];
}

function waxEdge(): string {
  const pts: [number, number][] = [];
  const n = 72;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const r = 46 + 1.8 * Math.sin(9 * t) + 1.1 * Math.sin(23 * t + 1) + 0.8 * Math.cos(5 * t);
    pts.push([50 + r * Math.cos(t), 50 + r * Math.sin(t)]);
  }
  return smoothClosedPath(pts);
}

function mirrorX(d: string, width: number): string {
  return transformPath(d, [-1, 0, 0, 1, width, 0]);
}

const PETALS = Array.from({ length: 5 }, (_, i) => {
  const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
  return circlePath(50 + 11 * Math.cos(a), 28 + 11 * Math.sin(a), 9);
}).join('');

const SWIRL_RIGHT = 'M110 20L148 20C162 20 170 9 181 11C192 13 192 28 181 27C173 26 174 17 181 19';
const CORNER_SWIRL = 'M6 62C20 62 25 46 17 40C11 35 4 43 12 47';
const AIRMAIL = Array.from({ length: 10 }, (_, i) => {
  const x = 8 + i * 19;
  return polygonPath([
    [x + 6, 2],
    [x + 14, 2],
    [x + 8, 22],
    [x, 22],
  ]);
}).join('');
const WAVES = [34, 46, 58, 70]
  .map(
    (y) =>
      `M92 ${y}C99 ${y - 6} 106 ${y + 6} 113 ${y}C120 ${y - 6} 127 ${y + 6} 134 ${y}C141 ${y - 6} 148 ${y + 6} 155 ${y}`,
  )
  .join('');
const SPARKLE = 'M50 4C54 38 62 46 96 50C62 54 54 62 50 96C46 62 38 54 4 50C38 46 46 38 50 4Z';

export const ART: readonly Art[] = [
  {
    id: 'wax-seal',
    label: 'Wax seal',
    category: 'seal',
    width: 100,
    height: 100,
    parts: [
      { d: waxEdge(), paint: 'color' },
      { d: circlePath(50, 50, 34) + circlePath(50, 50, 30.5), paint: 'shade', alpha: 0.22, evenOdd: true },
      { d: transformPath(HEART, mul(translate(35, 36), scale(0.3))), paint: 'shade', alpha: 0.3 },
      { d: 'M22 38C26 24 38 15 52 13C41 18 31 26 27 40Z', paint: 'highlight', alpha: 0.28 },
    ],
  },
  {
    id: 'heart',
    label: 'Heart',
    category: 'sticker',
    width: 100,
    height: 92,
    parts: [
      { d: HEART, paint: 'color' },
      { d: 'M20 22C22 15 28 11 34 12C28 15 24 20 23 27Z', paint: 'highlight', alpha: 0.45 },
    ],
  },
  {
    id: 'flower-sprig',
    label: 'Flower sprig',
    category: 'sticker',
    width: 100,
    height: 100,
    parts: [
      { d: 'M50 97C47 78 53 60 50 38', paint: 'color', stroke: 3 },
      { d: 'M49 74C38 72 28 64 24 55C34 55 44 61 49 74Z', paint: 'color' },
      { d: 'M51 62C62 60 72 52 76 43C66 43 56 49 51 62Z', paint: 'color' },
      { d: 'M49 74C40 68 32 62 26 56M51 62C60 56 68 50 74 45', paint: 'shade', alpha: 0.25, stroke: 1.2 },
      { d: PETALS, paint: 'color' },
      { d: PETALS, paint: 'highlight', alpha: 0.18 },
      { d: circlePath(50, 28, 6.5), paint: 'shade', alpha: 0.35 },
    ],
  },
  {
    id: 'star-burst',
    label: 'Star burst',
    category: 'sticker',
    width: 100,
    height: 100,
    parts: [
      { d: starPath(50, 50, 48, 48, 16, 0.76), paint: 'color' },
      { d: circlePath(50, 50, 29) + circlePath(50, 50, 26.5), paint: 'highlight', alpha: 0.4, evenOdd: true },
    ],
  },
  {
    id: 'leaf',
    label: 'Leaf',
    category: 'sticker',
    width: 100,
    height: 100,
    parts: [
      { d: 'M12 88C12 52 38 16 90 10C88 58 56 90 12 88Z', paint: 'color' },
      { d: 'M18 82C38 62 60 40 84 16', paint: 'shade', alpha: 0.3, stroke: 2 },
      {
        d: 'M34 66C30 58 30 50 33 42M48 52C46 44 47 36 51 29M62 38C62 32 64 26 68 21M42 59C50 60 58 62 66 60M56 45C64 46 72 46 78 42',
        paint: 'shade',
        alpha: 0.2,
        stroke: 1.2,
      },
    ],
  },
  {
    id: 'feather',
    label: 'Feather',
    category: 'sticker',
    width: 100,
    height: 100,
    parts: [
      { d: 'M22 80C28 52 52 22 92 8C90 40 66 70 26 78L34 70L24 72Z', paint: 'color' },
      { d: 'M6 94C30 70 58 38 92 8', paint: 'color', stroke: 1.6 },
      { d: 'M26 74C44 56 64 34 88 12', paint: 'shade', alpha: 0.3, stroke: 1.2 },
      {
        d: 'M40 60L58 58M48 48L68 46M58 36L78 32M36 66L34 50M46 54L46 38M58 42L60 26',
        paint: 'highlight',
        alpha: 0.35,
        stroke: 1,
      },
    ],
  },
  {
    id: 'corner-flourish',
    label: 'Corner flourish',
    category: 'flourish',
    width: 100,
    height: 100,
    parts: [
      { d: 'M6 96L6 30C6 15 15 6 30 6L96 6', paint: 'color', stroke: 1.6 },
      { d: CORNER_SWIRL + transformPath(CORNER_SWIRL, [0, 1, 1, 0, 0, 0]), paint: 'color', stroke: 1.4 },
      { d: 'M14 28C14 19 19 14 28 14C38 14 42 26 34 31C28 35 22 28 28 25', paint: 'color', stroke: 1.2 },
      { d: circlePath(36, 36, 2.6), paint: 'color' },
    ],
  },
  {
    id: 'divider-swirl',
    label: 'Divider swirl',
    category: 'flourish',
    width: 200,
    height: 40,
    parts: [
      { d: SWIRL_RIGHT + mirrorX(SWIRL_RIGHT, 200), paint: 'color', stroke: 1.6 },
      {
        d: polygonPath([
          [100, 12],
          [108, 20],
          [100, 28],
          [92, 20],
        ]),
        paint: 'color',
      },
      { d: circlePath(86, 20, 2) + circlePath(114, 20, 2), paint: 'color' },
    ],
  },
  {
    id: 'ribbon',
    label: 'Ribbon banner',
    category: 'flourish',
    width: 200,
    height: 60,
    parts: [
      {
        d:
          polygonPath([
            [34, 20],
            [4, 20],
            [15, 34],
            [4, 48],
            [42, 48],
            [42, 40],
            [34, 40],
          ]) +
          mirrorX(
            polygonPath([
              [34, 20],
              [4, 20],
              [15, 34],
              [4, 48],
              [42, 48],
              [42, 40],
              [34, 40],
            ]),
            200,
          ),
        paint: 'color',
      },
      {
        d:
          polygonPath([
            [34, 20],
            [4, 20],
            [15, 34],
            [4, 48],
            [42, 48],
            [42, 40],
            [34, 40],
          ]) +
          mirrorX(
            polygonPath([
              [34, 20],
              [4, 20],
              [15, 34],
              [4, 48],
              [42, 48],
              [42, 40],
              [34, 40],
            ]),
            200,
          ),
        paint: 'shade',
        alpha: 0.18,
      },
      {
        d:
          polygonPath([
            [34, 40],
            [42, 48],
            [42, 40],
          ]) +
          mirrorX(
            polygonPath([
              [34, 40],
              [42, 48],
              [42, 40],
            ]),
            200,
          ),
        paint: 'shade',
        alpha: 0.45,
      },
      { d: rectPath(34, 10, 132, 30), paint: 'color' },
      { d: 'M38 14L162 14', paint: 'highlight', alpha: 0.3, stroke: 1 },
    ],
  },
  {
    id: 'airmail-stripes',
    label: 'Airmail stripes',
    category: 'postal',
    width: 200,
    height: 24,
    parts: [{ d: AIRMAIL, paint: 'color' }],
  },
  {
    id: 'postmark',
    label: 'Postmark',
    category: 'postal',
    width: 160,
    height: 100,
    parts: [
      { d: circlePath(50, 54, 36) + circlePath(50, 54, 33), paint: 'color', evenOdd: true },
      { d: circlePath(50, 54, 25) + circlePath(50, 54, 24), paint: 'color', evenOdd: true },
      { d: starPath(50, 54, 6, 6, 5, 0.45), paint: 'color' },
      { d: WAVES, paint: 'color', stroke: 2.2 },
    ],
  },
  {
    id: 'sparkle',
    label: 'Sparkle',
    category: 'sticker',
    width: 100,
    height: 100,
    parts: [
      { d: SPARKLE, paint: 'color' },
      { d: transformPath(SPARKLE, mul(translate(70, 4), scale(0.26))), paint: 'color' },
      { d: transformPath(SPARKLE, mul(translate(8, 72), scale(0.18))), paint: 'color' },
    ],
  },
];

export function artById(id: string): Art | undefined {
  return ART.find((a) => a.id === id);
}

/** The matrix that fits art into a w x h box: aspect kept, centred ("xMidYMid meet"). */
export function artFit(art: { width: number; height: number }, w: number, h: number): Matrix {
  const s = Math.min(w / art.width, h / art.height);
  return [s, 0, 0, s, (w - art.width * s) / 2, (h - art.height * s) / 2];
}

/** The concrete colour and opacity of a part painted over an element colour. */
export function paintColor(paint: Paint, color: string, alpha = 1): { color: string; opacity: number } {
  if (paint === 'shade') return { color: '#000000', opacity: alpha };
  if (paint === 'highlight') return { color: '#ffffff', opacity: alpha };
  return { color, opacity: alpha };
}

// ---------------------------------------------------------------------------
// Patterns

/**
 * - `fill`: the tile repeats in a grid from the box's top-left corner.
 * - `frame`: the same grid, clipped to a band `band` tile units wide inside the box edge.
 * - `edge`: the tile runs along each edge, its top (y = 0) on the outside,
 *   stretched so a whole number of tiles fits each edge.
 */
export type PatternKind = 'fill' | 'frame' | 'edge';

export interface Pattern {
  id: string;
  label: string;
  category: 'texture' | 'border';
  kind: PatternKind;
  /** Tile size in tile units; `PatternElement.scale` is the tile width in mm. */
  tileWidth: number;
  tileHeight: number;
  /** Frame band width, tile units (`frame` only). */
  band?: number;
  /** Fill-only parts (no strokes, so stretched tiles stay faithful). */
  parts: { d: string; paint: Paint; alpha?: number }[];
}

const STRIPE =
  polygonPath([
    [0, 0],
    [5, 0],
    [10, 5],
    [10, 10],
  ]) +
  polygonPath([
    [0, 5],
    [5, 10],
    [0, 10],
  ]);

export const PATTERNS: readonly Pattern[] = [
  {
    id: 'dots',
    label: 'Dots',
    category: 'texture',
    kind: 'fill',
    tileWidth: 10,
    tileHeight: 10,
    parts: [{ d: circlePath(5, 5, 1.6), paint: 'color' }],
  },
  {
    id: 'polka',
    label: 'Polka dots',
    category: 'texture',
    kind: 'fill',
    tileWidth: 10,
    tileHeight: 10,
    parts: [{ d: circlePath(2.5, 2.5, 1.5) + circlePath(7.5, 7.5, 1.5), paint: 'color' }],
  },
  {
    id: 'stripes',
    label: 'Diagonal stripes',
    category: 'texture',
    kind: 'fill',
    tileWidth: 10,
    tileHeight: 10,
    parts: [{ d: STRIPE, paint: 'color' }],
  },
  {
    id: 'grid',
    label: 'Grid',
    category: 'texture',
    kind: 'fill',
    tileWidth: 10,
    tileHeight: 10,
    parts: [{ d: rectPath(0, 0, 10, 0.35) + rectPath(0, 0.35, 0.35, 9.65), paint: 'color' }],
  },
  {
    id: 'diamonds',
    label: 'Diamonds',
    category: 'texture',
    kind: 'fill',
    tileWidth: 10,
    tileHeight: 10,
    parts: [
      {
        d: polygonPath([
          [5, 1.5],
          [8.5, 5],
          [5, 8.5],
          [1.5, 5],
        ]),
        paint: 'color',
      },
    ],
  },
  {
    id: 'floral',
    label: 'Little flowers',
    category: 'texture',
    kind: 'fill',
    tileWidth: 12,
    tileHeight: 12,
    parts: [
      {
        d: [0, 1, 2, 3]
          .map((i) => circlePath(6 + 1.9 * Math.cos((i * Math.PI) / 2), 6 + 1.9 * Math.sin((i * Math.PI) / 2), 1.5))
          .join(''),
        paint: 'color',
      },
      { d: circlePath(6, 6, 0.9), paint: 'shade', alpha: 0.35 },
      {
        d:
          polygonPath([
            [0, 0.8],
            [0.8, 0],
            [0, -0.8],
            [-0.8, 0],
          ]) +
          polygonPath([
            [12, 0.8],
            [12.8, 0],
            [12, -0.8],
            [11.2, 0],
          ]) +
          polygonPath([
            [0, 12.8],
            [0.8, 12],
            [0, 11.2],
            [-0.8, 12],
          ]) +
          polygonPath([
            [12, 12.8],
            [12.8, 12],
            [12, 11.2],
            [11.2, 12],
          ]),
        paint: 'color',
        alpha: 0.6,
      },
    ],
  },
  {
    id: 'airmail-border',
    label: 'Airmail border',
    category: 'border',
    kind: 'frame',
    tileWidth: 10,
    tileHeight: 10,
    band: 6,
    parts: [{ d: STRIPE, paint: 'color' }],
  },
  {
    id: 'scallop-border',
    label: 'Scallop border',
    category: 'border',
    kind: 'edge',
    tileWidth: 10,
    tileHeight: 6,
    parts: [{ d: 'M0 0L10 0L10 1.5C10 4.26 7.76 6.5 5 6.5C2.24 6.5 0 4.26 0 1.5Z', paint: 'color' }],
  },
  {
    id: 'stitch-border',
    label: 'Stitched border',
    category: 'border',
    kind: 'edge',
    tileWidth: 10,
    tileHeight: 4,
    parts: [{ d: rectPath(1.5, 2.6, 6, 0.8, 0.4), paint: 'color' }],
  },
  {
    id: 'ticket-border',
    label: 'Double rule',
    category: 'border',
    kind: 'edge',
    tileWidth: 10,
    tileHeight: 3,
    parts: [{ d: rectPath(0, 0, 10, 0.9) + rectPath(0, 2.1, 10, 0.45), paint: 'color' }],
  },
];

export function patternById(id: string): Pattern | undefined {
  return PATTERNS.find((p) => p.id === id);
}

/** Tiles beyond this are not drawn: the tile is grown instead, so a tiny scale cannot explode the path. */
export const MAX_TILES = 4000;

/**
 * A pattern expanded for a w x h box (mm) with tiles `tile` mm wide: one
 * path per part with every tile in it, and the clip to apply.
 */
export function patternPaths(
  pattern: Pattern,
  w: number,
  h: number,
  tile: number,
): { parts: { d: string; paint: Paint; alpha: number }[]; clip: { d: string; evenOdd: boolean } } {
  let s = Math.max(tile, 0.5) / pattern.tileWidth;
  const tw = () => pattern.tileWidth * s;
  const th = () => pattern.tileHeight * s;
  const box = rectPath(0, 0, w, h);
  const parsed = pattern.parts.map((p) => parsePath(p.d));
  const matrices: Matrix[] = [];

  if (pattern.kind === 'edge') {
    const along = (len: number) => Math.max(1, Math.round(len / tw()));
    const count = along(w) * 2 + along(h) * 2;
    if (count > MAX_TILES) s *= count / MAX_TILES;
    const nx = along(w);
    const ny = along(h);
    // Stretch along the edge so whole tiles fit; the band depth stays `th`.
    const ux = w / nx;
    const uy = h / ny;
    const sx = ux / pattern.tileWidth;
    const sy = uy / pattern.tileWidth;
    for (let i = 0; i < nx; i++) {
      // Top: as drawn. Bottom: turned half round so its top faces down.
      matrices.push([sx, 0, 0, s, i * ux, 0]);
      matrices.push([-sx, 0, 0, -s, w - i * ux, h]);
    }
    for (let i = 0; i < ny; i++) {
      // Right: turned a quarter clockwise. Left: a quarter anticlockwise.
      matrices.push([0, sy, -s, 0, w, i * uy]);
      matrices.push([0, -sy, s, 0, 0, h - i * uy]);
    }
  } else {
    let nx = Math.ceil(w / tw() - 1e-9);
    let ny = Math.ceil(h / th() - 1e-9);
    if (nx * ny > MAX_TILES) {
      s *= Math.sqrt((nx * ny) / MAX_TILES);
      nx = Math.ceil(w / tw() - 1e-9);
      ny = Math.ceil(h / th() - 1e-9);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) matrices.push([s, 0, 0, s, i * tw(), j * th()]);
  }

  const parts = pattern.parts.map((p, k) => ({
    d: matrices.map((m) => segsToPath(transformSegs(parsed[k]!, m))).join(''),
    paint: p.paint,
    alpha: p.alpha ?? 1,
  }));
  if (pattern.kind === 'frame') {
    const band = Math.min((pattern.band ?? pattern.tileHeight) * s, w / 2, h / 2);
    return { parts, clip: { d: box + rectPath(band, band, w - 2 * band, h - 2 * band), evenOdd: true } };
  }
  return { parts, clip: { d: box, evenOdd: false } };
}

// ---------------------------------------------------------------------------
// Stamps

/**
 * The outline of a perforated stamp: a rectangle whose edges are bitten by
 * half-circle holes of radius `r`, spaced about `pitch` apart.
 */
export function perforatedPath(w: number, h: number, r: number, pitch = r * 3): string {
  const holes = (len: number) => Math.max(2, Math.round(len / pitch));
  // Walk the edges clockwise; each hole is a half circle cut inwards.
  const edge = (len: number, n: number, put: (t: number, inset: number) => [number, number]) => {
    let d = '';
    const step = len / n;
    for (let i = 0; i < n; i++) {
      const c = step * (i + 0.5);
      const [ax, ay] = put(c - r, 0);
      const [mx, my] = put(c, r);
      const [bx, by] = put(c + r, 0);
      // A half circle as two quarter cubics (inwards is towards the centre).
      const [c1x, c1y] = put(c - r, r * KAPPA);
      const [c2x, c2y] = put(c - r * KAPPA, r);
      const [c3x, c3y] = put(c + r * KAPPA, r);
      const [c4x, c4y] = put(c + r, r * KAPPA);
      d += `L${num(ax)} ${num(ay)}C${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(mx)} ${num(my)}C${num(c3x)} ${num(c3y)} ${num(c4x)} ${num(c4y)} ${num(bx)} ${num(by)}`;
    }
    return d;
  };
  return (
    'M0 0' +
    edge(w, holes(w), (t, i) => [t, i]) +
    `L${num(w)} 0` +
    edge(h, holes(h), (t, i) => [w - i, t]) +
    `L${num(w)} ${num(h)}` +
    edge(w, holes(w), (t, i) => [w - t, h - i]) +
    `L0 ${num(h)}` +
    edge(h, holes(h), (t, i) => [i, h - t]) +
    'Z'
  );
}
