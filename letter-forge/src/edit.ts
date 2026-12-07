// Editing the letter's elements: factories with good defaults for each kind,
// list operations (add, update, remove, duplicate, reorder, nudge, lock) and
// the snapping the design canvas uses. Pure: no React, no `@napplet/sdk`.
//
// Placement understands the fold. On the outside, a new element lands on a
// visible panel (the envelope front by default) turned by the panel's
// `upright`, so it reads the right way up once the sheet is folded. Nothing is
// ever shrunk to fit the printer: margins only offer a snap line (the
// printable edge), so a design can go exactly as close to the edge as the
// printer allows.
import { artById, PATTERNS } from './art.ts';
import { DEFAULT_FONT } from './fonts.ts';
import {
  bounds,
  boxCorners,
  centroid,
  clipHalfPlane,
  containsPoint,
  normalizeDegrees,
  panelAt,
  polygonContainsBox,
  polygonsIntersect,
} from './folds/geometry.ts';
import type { FoldLayout, Panel } from './folds/types.ts';
import { DEFAULT_MARGIN, type SideMargins } from './margins.ts';
import {
  newId,
  plainText,
  richText,
  type Asset,
  type Box,
  type Element,
  type Letter,
  type Point,
  type ShapeKind,
  type SideId,
  type TextStyle,
} from './model.ts';

// ---------------------------------------------------------------------------
// Panels and reading frames

/** Panels of a side that are seen once folded (hidden ones are left out). */
export function visiblePanels(layout: FoldLayout, side: SideId): Panel[] {
  return layout.panels.filter((p) => p.side === side && p.role !== 'hidden');
}

/** The panel of a side under a point, preferring visible panels. */
export function panelUnder(layout: FoldLayout, side: SideId, p: Point): Panel | undefined {
  return panelAt(visiblePanels(layout, side), p) ?? panelAt(layout.panels.filter((q) => q.side === side), p);
}

/** The largest panel of a side with a role, or undefined. */
export function largestPanel(layout: FoldLayout, side: SideId, role: Panel['role']): Panel | undefined {
  let best: Panel | undefined;
  let area = 0;
  for (const p of layout.panels) {
    if (p.side !== side || p.role !== role) continue;
    const b = readingFrame(p);
    if (b.width * b.height > area) {
      area = b.width * b.height;
      best = p;
    }
  }
  return best;
}

/** A panel as it reads once folded: its bounds turned back by `upright`, centred in sheet mm. */
export interface ReadingFrame {
  center: Point;
  width: number;
  height: number;
  rotation: number;
}

export function readingFrame(panel: Panel): ReadingFrame {
  const c = centroid(panel.polygon);
  const r = (panel.upright * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const local = panel.polygon.map((p) => {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  });
  const b = bounds(local);
  const ox = b.x + b.width / 2;
  const oy = b.y + b.height / 2;
  return {
    center: { x: c.x + ox * cos - oy * sin, y: c.y + ox * sin + oy * cos },
    width: b.width,
    height: b.height,
    rotation: panel.upright,
  };
}

/** A box of a size centred on a point, turned `rotation` degrees. */
export function boxAt(center: Point, width: number, height: number, rotation = 0): Box {
  return { x: center.x - width / 2, y: center.y - height / 2, width, height, rotation: normalizeDegrees(rotation) };
}

/** A convex polygon cut down to an axis-aligned rectangle. */
export function clipToRect(poly: Point[], r: { x: number; y: number; width: number; height: number }): Point[] {
  let out = poly;
  out = clipHalfPlane(out, { x: 0, y: r.y }, { x: 1, y: r.y }, 1);
  out = clipHalfPlane(out, { x: 0, y: r.y + r.height }, { x: 1, y: r.y + r.height }, -1);
  out = clipHalfPlane(out, { x: r.x, y: 0 }, { x: r.x, y: 1 }, -1);
  out = clipHalfPlane(out, { x: r.x + r.width, y: 0 }, { x: r.x + r.width, y: 1 }, 1);
  return out;
}

/**
 * The largest box of the given proportions (at most `width` x `height`) that
 * sits in a panel's reading frame, `inset` mm from its edges, centred on the
 * frame and turned to read upright. With `within` (the printable area), the
 * box also keeps out of the no-print zone where the panel meets the paper's
 * edge, moving towards the printable part of the panel.
 */
export function fitInPanel(
  panel: Panel,
  width: number,
  height: number,
  inset = 3,
  within?: { x: number; y: number; width: number; height: number },
): Box {
  const frame = readingFrame(panel);
  let poly = panel.polygon;
  let c = frame.center;
  if (within) {
    const clipped = clipToRect(panel.polygon, within);
    if (clipped.length >= 3) {
      poly = clipped;
      const part = readingFrame({ ...panel, polygon: clipped });
      c = part.center;
    }
  }
  let k = 1;
  for (let i = 0; i < 40; i++) {
    const box = boxAt(c, width * k, height * k, frame.rotation);
    if (polygonContainsBox(poly, box, -inset)) return box;
    k *= 0.93;
  }
  return boxAt(c, width * k, height * k, frame.rotation);
}

/** The printable area of a side, sheet mm. */
export function printableArea(letter: Letter, margins?: SideMargins): Box {
  const m = margins ?? { top: DEFAULT_MARGIN, bottom: DEFAULT_MARGIN, left: DEFAULT_MARGIN, right: DEFAULT_MARGIN };
  return {
    x: m.left,
    y: m.top,
    width: Math.max(1, letter.paper.width - m.left - m.right),
    height: Math.max(1, letter.paper.height - m.top - m.bottom),
    rotation: 0,
  };
}

// ---------------------------------------------------------------------------
// Factories

/** What the palette adds. Pictures carry the asset they show. */
export type ElementSpec =
  | { kind: 'text'; text?: string; style?: Partial<TextStyle> }
  | { kind: 'address'; role: 'recipient' | 'return'; lines?: string[] }
  | { kind: 'image'; asset: Asset; circle?: boolean; maxSide?: number }
  | { kind: 'stamp'; asset?: Asset }
  | { kind: 'art'; art: string; color?: string }
  | { kind: 'shape'; shape: ShapeKind }
  | { kind: 'pattern'; pattern: string; color?: string }
  | { kind: 'qr'; data: string };

export interface PlaceContext {
  letter: Letter;
  layout: FoldLayout;
  side: SideId;
  /** The side's no-print strips (for patterns that fill the printable area). */
  margins?: SideMargins;
  /** Where the element was dropped, sheet mm; its centre goes there. */
  at?: Point;
}

export const INK = '#1f2328';

export const ART_COLORS: Record<string, string> = {
  seal: '#8b1e2d',
  sticker: '#d9534f',
  flourish: '#3d4f7a',
  postal: '#1d4e89',
};

const ART_SIZE: Record<string, number> = { seal: 24, sticker: 22, flourish: 60, postal: 44 };

export const DEFAULT_ADDRESS = ['Recipient name', 'Street and number', 'Town and postcode', 'Country'];
export const DEFAULT_RETURN = ['Your name', 'Street and number', 'Town and postcode'];

const SHAPE_SIZE: Record<ShapeKind, [number, number]> = {
  rect: [40, 25],
  ellipse: [30, 30],
  line: [50, 4],
  heart: [20, 18],
  star: [22, 21],
};

/** A new element from a palette spec, placed sensibly on the side. */
export function createElement(spec: ElementSpec, ctx: PlaceContext): Element {
  const id = newId();
  const { layout, side } = ctx;
  switch (spec.kind) {
    case 'text': {
      const style: TextStyle = { font: 'caveat', size: 16, lineHeight: 1.2, color: INK, ...spec.style };
      const box = place(ctx, 70, 12);
      return { id, kind: 'text', ...box, text: richText(spec.text ?? 'Write something lovely', 'center'), style };
    }
    case 'address': {
      const recipient = spec.role === 'recipient';
      const style: TextStyle = recipient
        ? { font: DEFAULT_FONT, size: 11, lineHeight: 1.3, color: INK }
        : { font: 'inter', size: 7.5, lineHeight: 1.25, color: INK };
      let box: Box;
      if (ctx.at || side === 'inside') box = place(ctx, recipient ? 76 : 56, recipient ? 26 : 14);
      else if (recipient) box = { ...layout.addressSpot, rotation: normalizeDegrees(layout.addressSpot.rotation) };
      else {
        const back = largestPanel(layout, 'outside', 'back');
        box = back ? fitInPanel(back, 56, 14, 3, printableArea(ctx.letter, ctx.margins)) : place(ctx, 56, 14);
      }
      const lines = spec.lines ?? (recipient ? DEFAULT_ADDRESS : DEFAULT_RETURN);
      return { id, kind: 'address', ...box, role: spec.role, lines: [...lines], style, align: 'left' };
    }
    case 'image': {
      const max = spec.maxSide ?? (spec.circle ? 25 : 60);
      const a = spec.asset;
      const ratio = a.width > 0 && a.height > 0 ? a.width / a.height : 1;
      const [w, h] = spec.circle ? [max, max] : ratio >= 1 ? [max, max / ratio] : [max * ratio, max];
      const box = place(ctx, w, h);
      return {
        id,
        kind: 'image',
        ...box,
        asset: a.id,
        fit: 'cover',
        ...(spec.circle ? { radius: Math.min(box.width, box.height) / 2 } : {}),
      };
    }
    case 'stamp': {
      const spot = layout.stampSpot;
      const box =
        ctx.at || side === 'inside'
          ? place(ctx, spot.width, spot.height)
          : { ...spot, rotation: normalizeDegrees(spot.rotation) };
      return { id, kind: 'stamp', ...box, color: '#6b7280', ...(spec.asset ? { asset: spec.asset.id } : {}) };
    }
    case 'art': {
      const art = artById(spec.art);
      const category = art?.category ?? 'sticker';
      const size = ART_SIZE[category] ?? 22;
      const ratio = art ? art.width / art.height : 1;
      const [w, h] = ratio >= 1 ? [size, size / ratio] : [size * ratio, size];
      return { id, kind: 'art', ...place(ctx, w, h), art: spec.art, color: spec.color ?? ART_COLORS[category] ?? INK };
    }
    case 'shape': {
      const [w, h] = SHAPE_SIZE[spec.shape];
      const filled = spec.shape === 'heart' || spec.shape === 'star';
      const fill = spec.shape === 'heart' ? '#d9534f' : spec.shape === 'star' ? '#e8b931' : null;
      return {
        id,
        kind: 'shape',
        ...place(ctx, w, h),
        shape: spec.shape,
        fill,
        stroke: filled ? null : INK,
        strokeWidth: filled ? 0 : 0.5,
        ...(spec.shape === 'rect' ? { radius: 0 } : {}),
      };
    }
    case 'pattern': {
      const pattern = PATTERNS.find((p) => p.id === spec.pattern);
      const scale = pattern?.category === 'border' ? 6 : 8;
      const color = spec.color ?? (pattern?.category === 'border' ? '#b4432f' : '#c9b79c');
      let box: Box;
      if (ctx.at) box = place(ctx, 60, pattern?.kind === 'edge' ? 8 : 40);
      else if (side === 'outside') {
        const front = layout.panels.find((p) => p.side === 'outside' && p.role === 'front');
        const frame = front ? readingFrame(front) : undefined;
        box =
          front && frame
            ? fitInPanel(front, frame.width, frame.height, 4, printableArea(ctx.letter, ctx.margins))
            : printableArea(ctx.letter, ctx.margins);
      } else box = printableArea(ctx.letter, ctx.margins);
      return { id, kind: 'pattern', ...box, pattern: spec.pattern, color, scale };
    }
    case 'qr':
      return { id, kind: 'qr', ...place(ctx, 24, 24), data: spec.data, color: INK, background: '#ffffff' };
  }
}

/**
 * A box for a new element: centred where it was dropped (or on the envelope
 * front, or the inside's first text region), turned to read upright on the
 * panel under it.
 */
function place(ctx: PlaceContext, width: number, height: number): Box {
  const { layout, side } = ctx;
  if (ctx.at) {
    const panel = side === 'outside' ? panelUnder(layout, side, ctx.at) : undefined;
    return boxAt(ctx.at, width, height, panel?.role === 'hidden' ? 0 : (panel?.upright ?? 0));
  }
  if (side === 'outside') {
    const front = layout.panels.find((p) => p.side === 'outside' && p.role === 'front');
    if (front) return fitInPanel(front, width, height, 4, printableArea(ctx.letter, ctx.margins));
  }
  const region = layout.textRegions[0];
  const center = region
    ? { x: region.x + region.width / 2, y: region.y + region.height / 2 }
    : { x: ctx.letter.paper.width / 2, y: ctx.letter.paper.height / 2 };
  return boxAt(center, width, height, 0);
}

// ---------------------------------------------------------------------------
// List operations. Each takes the letter and returns a new one.

export function sideElements(letter: Letter, side: SideId): Element[] {
  return letter[side].elements;
}

function withElements(letter: Letter, side: SideId, elements: Element[]): Letter {
  return { ...letter, [side]: { ...letter[side], elements } };
}

/** Add elements on top, and any assets they need. */
export function addElements(letter: Letter, side: SideId, elements: Element[], assets: Asset[] = []): Letter {
  const next = withElements(letter, side, [...letter[side].elements, ...elements]);
  if (!assets.length) return next;
  return { ...next, assets: { ...next.assets, ...Object.fromEntries(assets.map((a) => [a.id, a])) } };
}

export function addElement(letter: Letter, side: SideId, element: Element, assets: Asset[] = []): Letter {
  return addElements(letter, side, [element], assets);
}

export function findElement(letter: Letter, side: SideId, id: string): Element | undefined {
  return letter[side].elements.find((e) => e.id === id);
}

/** Change elements by id. The change gets the element and returns its new version. */
export function updateElements(
  letter: Letter,
  side: SideId,
  ids: readonly string[],
  change: (e: Element) => Element,
): Letter {
  const set = new Set(ids);
  let changed = false;
  const elements = letter[side].elements.map((e) => {
    if (!set.has(e.id)) return e;
    const next = change(e);
    if (next !== e) changed = true;
    return next;
  });
  return changed ? withElements(letter, side, elements) : letter;
}

/** Merge a patch into one element. The patch must suit the element's kind. */
export function updateElement(letter: Letter, side: SideId, id: string, patch: Partial<Element>): Letter {
  return updateElements(letter, side, [id], (e) => ({ ...e, ...patch }) as Element);
}

export function removeElements(letter: Letter, side: SideId, ids: readonly string[]): Letter {
  const set = new Set(ids);
  return withElements(
    letter,
    side,
    letter[side].elements.filter((e) => !set.has(e.id)),
  );
}

/** Copy elements (unlocked, offset by `offset` mm) on top of everything; returns the copies' ids too. */
export function duplicateElements(
  letter: Letter,
  side: SideId,
  ids: readonly string[],
  offset = 4,
): { letter: Letter; ids: string[] } {
  const set = new Set(ids);
  const copies = letter[side].elements
    .filter((e) => set.has(e.id))
    .map((e) => {
      const copy = { ...structuredClone(e), id: newId(), x: e.x + offset, y: e.y + offset };
      delete copy.locked;
      return copy;
    });
  return { letter: addElements(letter, side, copies), ids: copies.map((e) => e.id) };
}

export type Reorder = 'forward' | 'backward' | 'front' | 'back';

/** Move elements in the stacking order (the list is back to front). Relative order among them is kept. */
export function reorderElements(letter: Letter, side: SideId, ids: readonly string[], how: Reorder): Letter {
  const set = new Set(ids);
  const list = letter[side].elements;
  if (!list.some((e) => set.has(e.id))) return letter;
  const picked = list.filter((e) => set.has(e.id));
  const rest = list.filter((e) => !set.has(e.id));
  let out: Element[];
  if (how === 'front') out = [...rest, ...picked];
  else if (how === 'back') out = [...picked, ...rest];
  else {
    out = [...list];
    const forward = how === 'forward';
    const order = forward ? [...out.keys()].reverse() : [...out.keys()];
    for (const i of order) {
      if (!set.has(out[i].id)) continue;
      const j = forward ? i + 1 : i - 1;
      if (j < 0 || j >= out.length || set.has(out[j].id)) continue;
      [out[i], out[j]] = [out[j], out[i]];
    }
  }
  return out.every((e, i) => e === list[i]) ? letter : withElements(letter, side, out);
}

/** Move unlocked elements by (dx, dy) mm. */
export function nudgeElements(letter: Letter, side: SideId, ids: readonly string[], dx: number, dy: number): Letter {
  return updateElements(letter, side, ids, (e) => (e.locked ? e : { ...e, x: e.x + dx, y: e.y + dy }));
}

export function setLocked(letter: Letter, side: SideId, ids: readonly string[], locked: boolean): Letter {
  return updateElements(letter, side, ids, (e) => {
    if (Boolean(e.locked) === locked) return e;
    const next = { ...e };
    if (locked) next.locked = true;
    else delete next.locked;
    return next;
  });
}

/** The ids of the elements whose (rotated) box overlaps a sheet rectangle. */
export function elementsInRect(
  elements: readonly Element[],
  rect: { x: number; y: number; width: number; height: number },
): string[] {
  const poly = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
  return elements.filter((e) => polygonsIntersect(poly, boxCorners(e), 0)).map((e) => e.id);
}

/** A short name for an element (the layers list). */
export function elementName(e: Element): string {
  const short = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    return t.length > 28 ? t.slice(0, 27) + '…' : t;
  };
  switch (e.kind) {
    case 'text':
      return short(plainText(e.text)) || 'Text';
    case 'address':
      return `${e.role === 'recipient' ? 'Address' : 'Return address'}${e.lines[0] ? `: ${short(e.lines[0])}` : ''}`;
    case 'image':
      return 'Picture';
    case 'stamp':
      return e.asset ? 'Stamp picture' : 'Stamp';
    case 'art':
      return artById(e.art)?.label ?? 'Sticker';
    case 'shape':
      return { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', heart: 'Heart', star: 'Star' }[e.shape];
    case 'pattern':
      return PATTERNS.find((p) => p.id === e.pattern)?.label ?? 'Pattern';
    case 'qr':
      return e.data.startsWith('nostr:') ? 'Nostr QR code' : 'QR code';
  }
}

// ---------------------------------------------------------------------------
// Geometry for gestures

/** Move a box so its centre is at the reading-frame centre of its panel (`axis` in the panel's reading frame). */
export function alignToPanel(box: Box, panel: Panel, axis: 'both' | 'across' | 'down' = 'both'): Box {
  const frame = readingFrame(panel);
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // The offset from the frame centre, in the frame's reading coordinates.
  const r = (frame.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = c.x - frame.center.x;
  const dy = c.y - frame.center.y;
  let u = dx * cos + dy * sin;
  let v = -dx * sin + dy * cos;
  if (axis !== 'down') u = 0;
  if (axis !== 'across') v = 0;
  const target = { x: frame.center.x + u * cos - v * sin, y: frame.center.y + u * sin + v * cos };
  return { ...box, x: target.x - box.width / 2, y: target.y - box.height / 2 };
}

/** Change a box's height keeping its top edge where it is, also when rotated (text boxes growing). */
export function setHeightKeepTop(box: Box, height: number): Box {
  const r = (box.rotation * Math.PI) / 180;
  const dh = (height - box.height) / 2;
  // The centre moves half the change along the box's own down direction.
  const cx = box.x + box.width / 2 - Math.sin(r) * dh;
  const cy = box.y + box.height / 2 + Math.cos(r) * dh;
  return { ...box, height, x: cx - box.width / 2, y: cy - height / 2 };
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** A handle's position in the box's own frame, as fractions of its size. */
export function handleSpot(h: Handle): [number, number] {
  const x = h.includes('w') ? 0 : h.includes('e') ? 1 : 0.5;
  const y = h.includes('n') ? 0 : h.includes('s') ? 1 : 0.5;
  return [x, y];
}

/**
 * Resize a box by dragging a handle to `pointer` (sheet mm). The opposite
 * edge or corner stays put on the sheet, also for rotated boxes. `keepRatio`
 * keeps the proportions (corner handles).
 */
export function resizeBox(
  start: Box,
  handle: Handle,
  pointer: Point,
  options: { keepRatio?: boolean; min?: number } = {},
): Box {
  const min = options.min ?? 1;
  const r = (start.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const c = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  // The pointer in the box's unrotated frame, origin at its centre.
  const dx = pointer.x - c.x;
  const dy = pointer.y - c.y;
  const px = dx * cos + dy * sin;
  const py = -dx * sin + dy * cos;
  const [fx, fy] = handleSpot(handle);
  const hw = start.width / 2;
  const hh = start.height / 2;
  // The fixed anchor, opposite the handle.
  const ax = fx === 0 ? hw : fx === 1 ? -hw : 0;
  const ay = fy === 0 ? hh : fy === 1 ? -hh : 0;
  let w = fx === 0.5 ? start.width : Math.max(min, fx === 1 ? px - ax : ax - px);
  let h = fy === 0.5 ? start.height : Math.max(min, fy === 1 ? py - ay : ay - py);
  if (options.keepRatio && fx !== 0.5 && fy !== 0.5 && start.width > 0 && start.height > 0) {
    const k = Math.max(w / start.width, h / start.height);
    w = Math.max(min, start.width * k);
    h = Math.max(min, start.height * k);
  }
  // The new centre in the box frame: from the anchor towards the handle.
  const ncx = fx === 0.5 ? 0 : fx === 1 ? ax + w / 2 : ax - w / 2;
  const ncy = fy === 0.5 ? 0 : fy === 1 ? ay + h / 2 : ay - h / 2;
  const cx = c.x + ncx * cos - ncy * sin;
  const cy = c.y + ncx * sin + ncy * cos;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rotation: start.rotation };
}

/** Degrees clockwise from the box centre to the pointer, with 0 straight up (the rotate handle). */
export function angleTo(center: Point, pointer: Point): number {
  return normalizeDegrees((Math.atan2(pointer.x - center.x, -(pointer.y - center.y)) * 180) / Math.PI);
}

/**
 * Snap a rotation: always to multiples of 15° with `step` (shift held), else
 * to the panel's upright (and its quarter turns) or a multiple of 15° when
 * within `threshold` degrees.
 */
export function snapRotation(deg: number, upright = 0, options: { step?: boolean; threshold?: number } = {}): number {
  const d = normalizeDegrees(deg);
  if (options.step) return normalizeDegrees(Math.round(d / 15) * 15);
  const threshold = options.threshold ?? 4;
  const diff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const uprights = [0, 90, 180, 270].map((q) => normalizeDegrees(upright + q));
  for (const u of uprights) if (diff(d, u) <= threshold) return u;
  const fifteen = normalizeDegrees(Math.round(d / 15) * 15);
  if (diff(d, fifteen) <= threshold) return fifteen;
  return Math.round(d * 10) / 10;
}

// ---------------------------------------------------------------------------
// Snapping

/** What a snap line is, for the guide drawn while it holds. */
export type SnapSource = 'paper' | 'margin' | 'panel' | 'crease' | 'element';

export interface SnapLine {
  a: Point;
  b: Point;
  source: SnapSource;
}

/** Lines a moving box can snap to: vertical (`x`), horizontal (`y`) and slanted. */
export interface SnapTargets {
  x: { at: number; source: SnapSource }[];
  y: { at: number; source: SnapSource }[];
  slanted: SnapLine[];
}

const AXIS_EPS = 1e-3;

/**
 * Everything a dragged element can snap to on a side: the paper edges, the
 * printable (margin) edge, the creases, visible panels' edges and centres and
 * the other elements' edges and centres.
 */
export function snapTargets(
  letter: Letter,
  layout: FoldLayout,
  side: SideId,
  margins: SideMargins | null,
  exclude: readonly string[] = [],
): SnapTargets {
  const { width: W, height: H } = letter.paper;
  const t: SnapTargets = { x: [], y: [], slanted: [] };
  t.x.push({ at: 0, source: 'paper' }, { at: W, source: 'paper' }, { at: W / 2, source: 'paper' });
  t.y.push({ at: 0, source: 'paper' }, { at: H, source: 'paper' }, { at: H / 2, source: 'paper' });
  if (margins) {
    t.x.push({ at: margins.left, source: 'margin' }, { at: W - margins.right, source: 'margin' });
    t.y.push({ at: margins.top, source: 'margin' }, { at: H - margins.bottom, source: 'margin' });
  }
  const line = (a: Point, b: Point, source: SnapSource) => {
    if (Math.abs(a.x - b.x) < AXIS_EPS) t.x.push({ at: a.x, source });
    else if (Math.abs(a.y - b.y) < AXIS_EPS) t.y.push({ at: a.y, source });
    else t.slanted.push({ a, b, source });
  };
  for (const f of layout.folds) {
    const map = (p: Point) =>
      side === 'inside'
        ? p
        : layout.flip === 'long-edge'
          ? { x: W - p.x, y: p.y }
          : { x: p.x, y: H - p.y };
    line(map(f.a), map(f.b), 'crease');
  }
  for (const p of visiblePanels(layout, side)) {
    if (side === 'inside') continue; // inside panels are only the creases' pieces
    const frame = readingFrame(p);
    const r = (frame.rotation * Math.PI) / 180;
    // The panel centre lines along its reading axes.
    const across = { x: Math.cos(r), y: Math.sin(r) };
    const down = { x: -Math.sin(r), y: Math.cos(r) };
    const c = frame.center;
    line(c, { x: c.x + across.x * 10, y: c.y + across.y * 10 }, 'panel');
    line(c, { x: c.x + down.x * 10, y: c.y + down.y * 10 }, 'panel');
  }
  const skip = new Set(exclude);
  for (const e of letter[side].elements) {
    if (skip.has(e.id)) continue;
    const b = bounds(boxCorners(e));
    t.x.push(
      { at: b.x, source: 'element' },
      { at: b.x + b.width / 2, source: 'element' },
      { at: b.x + b.width, source: 'element' },
    );
    t.y.push(
      { at: b.y, source: 'element' },
      { at: b.y + b.height / 2, source: 'element' },
      { at: b.y + b.height, source: 'element' },
    );
  }
  return t;
}

export interface SnapResult {
  /** The shift applied to snap, mm. */
  dx: number;
  dy: number;
  /** Guides to draw, sheet mm. */
  guides: SnapLine[];
}

/** Snap priority when two lines are about as close: the printable edge wins, it is how designs hug the edge. */
const PRIORITY: Record<SnapSource, number> = { margin: 0, crease: 1, panel: 2, paper: 3, element: 4 };

/**
 * Snap a (rotated) box being moved: its bounds' edges and centre to the
 * vertical and horizontal lines, and its nearest corner or centre onto a
 * slanted crease or panel axis. `threshold` is in mm (the canvas converts a
 * few screen pixels).
 */
export function snapBox(box: Box, targets: SnapTargets, threshold: number, paper?: { width: number; height: number }): SnapResult {
  const corners = boxCorners(box);
  const b = bounds(corners);
  const xs = [b.x, b.x + b.width / 2, b.x + b.width];
  const ys = [b.y, b.y + b.height / 2, b.y + b.height];
  const W = paper?.width ?? 1e4;
  const H = paper?.height ?? 1e4;
  const best = (values: number[], lines: { at: number; source: SnapSource }[]) => {
    let pick: { d: number; at: number; source: SnapSource } | null = null;
    for (const v of values) {
      for (const l of lines) {
        const d = l.at - v;
        if (Math.abs(d) > threshold) continue;
        if (
          !pick ||
          Math.abs(d) < Math.abs(pick.d) - 0.25 ||
          (Math.abs(d) <= Math.abs(pick.d) + 0.25 && PRIORITY[l.source] < PRIORITY[pick.source])
        )
          pick = { d, at: l.at, source: l.source };
      }
    }
    return pick;
  };
  const sx = best(xs, targets.x);
  const sy = best(ys, targets.y);
  let dx = sx?.d ?? 0;
  let dy = sy?.d ?? 0;
  const guides: SnapLine[] = [];
  if (sx) guides.push({ a: { x: sx.at, y: 0 }, b: { x: sx.at, y: H }, source: sx.source });
  if (sy) guides.push({ a: { x: 0, y: sy.at }, b: { x: W, y: sy.at }, source: sy.source });
  if (!sx && !sy && targets.slanted.length) {
    // Slanted lines: the corner (or centre) nearest a line moves onto it, along its normal.
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    let pick: { d: number; nx: number; ny: number; line: SnapLine } | null = null;
    for (const line of targets.slanted) {
      const len = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
      const nx = -(line.b.y - line.a.y) / len;
      const ny = (line.b.x - line.a.x) / len;
      for (const p of [...corners, c]) {
        const d = (p.x - line.a.x) * nx + (p.y - line.a.y) * ny;
        if (Math.abs(d) <= threshold && (!pick || Math.abs(d) < Math.abs(pick.d))) pick = { d, nx, ny, line };
      }
    }
    if (pick) {
      dx = -pick.d * pick.nx;
      dy = -pick.d * pick.ny;
      guides.push(extend(pick.line, W, H));
    }
  }
  return { dx, dy, guides };
}

/** A slanted line drawn across the sheet. */
function extend(line: SnapLine, W: number, H: number): SnapLine {
  const dx = line.b.x - line.a.x;
  const dy = line.b.y - line.a.y;
  const len = Math.hypot(dx, dy);
  const k = Math.hypot(W, H) / len;
  return {
    a: { x: line.a.x - dx * k, y: line.a.y - dy * k },
    b: { x: line.a.x + dx * k, y: line.a.y + dy * k },
    source: line.source,
  };
}

/**
 * Snap the dragged edges of an unrotated (or half-turned) box being resized:
 * returns the box with the moving edges on the nearest lines within reach.
 */
export function snapResize(box: Box, handle: Handle, targets: SnapTargets, threshold: number): { box: Box; guides: SnapLine[] } {
  const quarter = normalizeDegrees(box.rotation) % 180;
  if (Math.abs(quarter) > 1e-6) return { box, guides: [] };
  const flipped = Math.abs(normalizeDegrees(box.rotation) - 180) < 1e-6;
  // On a half-turned box its own west edge is the sheet's east edge.
  const sheetHandle = flipped
    ? (handle.replace(/[nsew]/g, (c) => ({ n: 's', s: 'n', e: 'w', w: 'e' })[c]!) as Handle)
    : handle;
  let { x, y, width, height } = box;
  const guides: SnapLine[] = [];
  const near = (v: number, lines: { at: number; source: SnapSource }[]) => {
    let pick: { at: number; source: SnapSource } | null = null;
    for (const l of lines)
      if (Math.abs(l.at - v) <= threshold && (!pick || Math.abs(l.at - v) < Math.abs(pick.at - v))) pick = l;
    return pick;
  };
  if (sheetHandle.includes('w')) {
    const s = near(x, targets.x);
    if (s && x + width - s.at > 1) {
      width += x - s.at;
      x = s.at;
      guides.push({ a: { x: s.at, y: -1e4 }, b: { x: s.at, y: 1e4 }, source: s.source });
    }
  } else if (sheetHandle.includes('e')) {
    const s = near(x + width, targets.x);
    if (s && s.at - x > 1) {
      width = s.at - x;
      guides.push({ a: { x: s.at, y: -1e4 }, b: { x: s.at, y: 1e4 }, source: s.source });
    }
  }
  if (sheetHandle.includes('n')) {
    const s = near(y, targets.y);
    if (s && y + height - s.at > 1) {
      height += y - s.at;
      y = s.at;
      guides.push({ a: { x: -1e4, y: s.at }, b: { x: 1e4, y: s.at }, source: s.source });
    }
  } else if (sheetHandle.includes('s')) {
    const s = near(y + height, targets.y);
    if (s && s.at - y > 1) {
      height = s.at - y;
      guides.push({ a: { x: -1e4, y: s.at }, b: { x: 1e4, y: s.at }, source: s.source });
    }
  }
  return { box: { ...box, x, y, width, height }, guides };
}

/** Whether a point lies on the paper. */
export function onPaper(letter: Letter, p: Point): boolean {
  return containsPoint(
    [
      { x: 0, y: 0 },
      { x: letter.paper.width, y: 0 },
      { x: letter.paper.width, y: letter.paper.height },
      { x: 0, y: letter.paper.height },
    ],
    p,
  );
}
