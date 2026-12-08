// A side as a renderer-neutral display list. The SVG renderer (SideSvg.tsx)
// and the PDF renderer (pdf.ts) both walk the same primitives, so every
// geometric decision (fits, crops, clips, tiling, text positions) is made
// once, here. Pure given the font metrics.
//
// Coordinates are millimetres, y down, origin at the side's top-left corner.
// Groups carry an affine matrix and an optional clip; leaves carry their own
// opacity (applied to fill and stroke separately in both renderers, so a
// stroke over a translucent fill composites the same way in SVG and PDF).
import { artAsset, type Asset, type Element, type Letter, type Point, type SideId } from '../model.ts';
import { assetVector } from '../vector-assets.ts';
import { envelopeFaces, FACES } from '../envelope.ts';
import { boxCorners, polygonsIntersect } from '../folds/geometry.ts';
import type { FoldLayout } from '../folds/types.ts';
import { faceKey, type FaceRef } from '../fonts.ts';
import {
  layoutAddress,
  layoutBody,
  layoutLabel,
  layoutTextElement,
  STAMP_LABEL_STYLE,
  QR_CAPTION_STYLE,
  layoutCaption,
  type MetricsProvider,
  type TextLayout,
} from '../layout.ts';
import {
  artById,
  artFit,
  boxMatrix,
  IDENTITY,
  paintColor,
  patternById,
  patternPaths,
  perforatedPath,
  rectPath,
  shapePath,
  type Matrix,
} from '../art.ts';
import { qrPath } from '../qr.ts';

export interface FillPaint {
  color: string;
  opacity: number;
}

export interface StrokePaint extends FillPaint {
  width: number;
  dash?: number[];
  cap: 'butt' | 'round';
  join: 'miter' | 'round';
}

export type Prim =
  | { t: 'path'; d: string; fill?: FillPaint; stroke?: StrokePaint; evenOdd?: boolean; crisp?: boolean }
  | { t: 'text'; x: number; y: number; text: string; face: FaceRef; size: number; color: string; opacity: number }
  | { t: 'image'; asset: Asset; x: number; y: number; width: number; height: number; opacity: number }
  | { t: 'group'; matrix: Matrix; clip?: { d: string; evenOdd: boolean }; id?: string; children: Prim[] };

export type GroupPrim = Extract<Prim, { t: 'group' }>;

export const DEFAULT_STAMP_LABEL = 'Place\nstamp\nhere';

const clamp01 = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? 1 : Math.min(1, Math.max(0, n)));

/** Draw a text layout: one group per region (its box transform), pieces as text, underlines as filled rectangles. */
export function textPrims(layout: TextLayout, opacity = 1): Prim[] {
  return layout.regions.map((region, r) => {
    const children: Prim[] = [];
    for (const line of layout.lines) {
      if (line.region !== r) continue;
      for (const u of line.underlines) {
        children.push({
          t: 'path',
          d: rectPath(u.x, line.baseline + u.y - u.thickness / 2, u.width, u.thickness),
          fill: { color: u.color, opacity },
        });
      }
      for (const p of line.pieces) {
        children.push({
          t: 'text',
          x: p.x,
          y: line.baseline,
          text: p.text,
          face: p.face,
          size: p.size,
          color: p.color,
          opacity,
        });
      }
    }
    return { t: 'group', matrix: boxMatrix(region), children };
  });
}

/** Where an image of `iw` x `ih` pixels lands in a `w` x `h` box. */
export function fitImage(iw: number, ih: number, w: number, h: number, fit: 'cover' | 'contain') {
  const aspect = iw > 0 && ih > 0 ? iw / ih : w / h;
  const s = fit === 'cover' ? Math.max(w / aspect, h) : Math.min(w / aspect, h);
  const height = s;
  const width = s * aspect;
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}

const MISSING: Prim[] = [];

const RASTER = ['image/png', 'image/jpeg'];

function imagePrims(
  asset: Asset | undefined,
  w: number,
  h: number,
  fit: 'cover' | 'contain',
  radius: number,
  opacity: number,
): Prim[] {
  // Only raster pictures: an SVG asset is drawn as shapes by an art element, never as an image.
  if (!asset || !RASTER.includes(asset.mime))
    return [{ t: 'path', d: rectPath(0, 0, w, h, radius), fill: { color: '#d9d4cc', opacity } }];
  const place = fitImage(asset.width, asset.height, w, h, fit);
  const image: Prim = { t: 'image', asset, ...place, opacity };
  // Cover crops to the box; contain only needs a clip to round its corners.
  if (fit === 'cover')
    return [
      { t: 'group', matrix: IDENTITY, clip: { d: rectPath(0, 0, w, h, radius), evenOdd: false }, children: [image] },
    ];
  if (radius > 0) {
    return [
      {
        t: 'group',
        matrix: IDENTITY,
        clip: { d: rectPath(place.x, place.y, place.width, place.height, radius), evenOdd: false },
        children: [image],
      },
    ];
  }
  return [image];
}

/** The primitives of one element in its own frame (0,0 at its box's top-left), before its box transform. */
export function elementContent(e: Element, assets: Record<string, Asset>, metrics: MetricsProvider | null): Prim[] {
  const w = e.width;
  const h = e.height;
  const opacity = clamp01(e.opacity);
  switch (e.kind) {
    case 'text':
      return metrics ? textPrims(layoutTextElement(e, metrics), opacity) : MISSING;
    case 'address':
      return metrics ? textPrims(layoutAddress(e, metrics), opacity) : MISSING;
    case 'image':
      return imagePrims(assets[e.asset], w, h, e.fit, Math.max(0, e.radius ?? 0), opacity);
    case 'stamp': {
      if (e.asset) {
        // A picture stamp: white paper with perforated edges, the picture inset inside it.
        const r = Math.min(1.2, Math.max(0.5, Math.min(w, h) * 0.035));
        const inset = r * 2.4;
        const paper: Prim = {
          t: 'path',
          d: perforatedPath(w, h, r),
          fill: { color: '#ffffff', opacity },
          stroke: { color: e.color, opacity: opacity * 0.5, width: 0.15, cap: 'butt', join: 'miter' },
        };
        const inner = imagePrims(
          assets[e.asset],
          Math.max(0.1, w - 2 * inset),
          Math.max(0.1, h - 2 * inset),
          'cover',
          0,
          opacity,
        );
        return [paper, { t: 'group', matrix: [1, 0, 0, 1, inset, inset], children: inner }];
      }
      const sw = 0.35;
      const frame: Prim = {
        t: 'path',
        d: rectPath(sw / 2, sw / 2, Math.max(0, w - sw), Math.max(0, h - sw), 0.8),
        stroke: { color: e.color, opacity, width: sw, dash: [1.6, 1.1], cap: 'butt', join: 'miter' },
      };
      if (!metrics) return [frame];
      const pad = 1.5;
      const label = layoutLabel(
        e.label ?? DEFAULT_STAMP_LABEL,
        { ...STAMP_LABEL_STYLE, color: e.color },
        Math.max(1, w - 2 * pad),
        h,
        metrics,
      );
      return [frame, { t: 'group', matrix: [1, 0, 0, 1, pad, 0], children: textPrims(label, opacity) }];
    }
    case 'art': {
      const assetId = artAsset(e);
      if (assetId) {
        const asset = assets[assetId];
        const vector = asset ? assetVector(asset) : null;
        if (!vector) return MISSING;
        // Parts drawn in currentColor take the element's colour; with `tint`, every part does.
        const paint = (p: { color: string; opacity: number }) => ({
          color: e.tint || p.color === 'current' ? e.color : p.color,
          opacity: p.opacity * opacity,
        });
        const children: Prim[] = vector.parts.map((part) => {
          const prim: Prim = { t: 'path', d: part.d };
          if (part.fill) {
            prim.fill = paint(part.fill);
            if (part.evenOdd) prim.evenOdd = true;
          }
          if (part.stroke) {
            const s = part.stroke;
            prim.stroke = { ...paint(s), width: s.width, cap: s.cap, join: s.join, ...(s.dash ? { dash: s.dash } : {}) };
          }
          return prim;
        });
        return [{ t: 'group', matrix: artFit(vector, w, h), children }];
      }
      const art = artById(e.art);
      if (!art) return MISSING;
      const children: Prim[] = art.parts.map((part) => {
        const paint = paintColor(part.paint, e.color, part.alpha);
        const p = { color: paint.color, opacity: paint.opacity * opacity };
        return part.stroke
          ? { t: 'path', d: part.d, stroke: { ...p, width: part.stroke, cap: 'round', join: 'round' } }
          : { t: 'path', d: part.d, fill: p, evenOdd: part.evenOdd };
      });
      return [{ t: 'group', matrix: artFit(art, w, h), children }];
    }
    case 'shape': {
      const d = shapePath(e.shape, w, h, e.radius ?? 0);
      const line = e.shape === 'line';
      const prim: Prim = { t: 'path', d };
      if (e.fill && !line) prim.fill = { color: e.fill, opacity };
      if (e.stroke && e.strokeWidth > 0) {
        prim.stroke = { color: e.stroke, opacity, width: e.strokeWidth, cap: line ? 'round' : 'butt', join: 'miter' };
      }
      return prim.fill || prim.stroke ? [prim] : MISSING;
    }
    case 'pattern': {
      const pattern = patternById(e.pattern);
      if (!pattern || w <= 0 || h <= 0) return MISSING;
      const { parts, clip } = patternPaths(pattern, w, h, e.scale);
      const children: Prim[] = parts.map((part) => {
        const paint = paintColor(part.paint, e.color, part.alpha);
        return { t: 'path', d: part.d, fill: { color: paint.color, opacity: paint.opacity * opacity } };
      });
      return [{ t: 'group', matrix: IDENTITY, clip, children }];
    }
    case 'qr': {
      if (!e.data) return MISSING;
      let code: ReturnType<typeof qrPath>;
      try {
        code = qrPath(e.data);
      } catch {
        // Too much data for a QR code: draw nothing rather than break the side.
        return MISSING;
      }
      // A caption sits under the code; the code takes the square that is left above it.
      const caption = e.caption?.trim() && metrics ? layoutCaption(e.caption.trim(), { ...QR_CAPTION_STYLE, color: e.color }, w, metrics) : null;
      const gap = caption ? 1 : 0;
      const room = Math.max(1, h - (caption ? caption.height + gap : 0));
      const side = Math.min(w, room);
      const k = side / code.size;
      const ox = (w - side) / 2;
      const oy = caption ? Math.max(0, (h - side - gap - caption.height) / 2) : (h - side) / 2;
      const out: Prim[] = [];
      if (caption) out.push({ t: 'group', matrix: [1, 0, 0, 1, 0, oy + side + gap], children: textPrims(caption, opacity) });
      if (e.background)
        out.push({ t: 'path', d: rectPath(ox, oy, side, side), fill: { color: e.background, opacity } });
      out.push({
        t: 'group',
        matrix: [k, 0, 0, k, ox, oy],
        children: [{ t: 'path', d: code.d, fill: { color: e.color, opacity }, crisp: true }],
      });
      return out;
    }
  }
}

/** One element, in side coordinates: its box transform around its content. */
export function elementScene(e: Element, assets: Record<string, Asset>, metrics: MetricsProvider | null): GroupPrim {
  return { t: 'group', matrix: boxMatrix(e), id: e.id, children: elementContent(e, assets, metrics) };
}

export interface SideSceneOptions {
  /** The body layout, when the caller already has it (the inside only). */
  body?: TextLayout;
  /** Leave out the sheet's own elements (the canvas draws them itself). */
  elements?: boolean;
  /** Leave out what the envelope's faces put on this side (default: included). */
  envelope?: boolean;
}

function polygonPath(poly: Point[]): string {
  return poly.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ') + ' Z';
}

/**
 * What the envelope's front and back put on one sheet side: for each piece
 * of paper seen on a face, that face's elements over it, clipped to the
 * piece and carried back to the sheet through its fold.
 */
export function envelopePrims(
  letter: Letter,
  fold: FoldLayout,
  side: SideId,
  metrics: MetricsProvider | null,
): Prim[] {
  if (!letter.front.elements.length && !letter.back.elements.length) return [];
  const faces = envelopeFaces(fold);
  const out: Prim[] = [];
  for (const id of FACES) {
    const elements = letter[id].elements;
    if (!elements.length) continue;
    // One clip per panel (its visible pieces together), so no hairline shows where pieces meet.
    const byPanel = new Map<string, (typeof faces)[typeof id]['pieces']>();
    for (const piece of faces[id].pieces) {
      if (piece.side !== side) continue;
      byPanel.set(piece.panel, [...(byPanel.get(piece.panel) ?? []), piece]);
    }
    for (const pieces of byPanel.values()) {
      const over = elements.filter((e) => pieces.some((p) => polygonsIntersect(boxCorners(e), p.polygon)));
      if (!over.length) continue;
      out.push({
        t: 'group',
        // Every piece of a panel shares the panel's fold, so one map serves them all.
        matrix: pieces[0].toSheet,
        clip: { d: pieces.map((p) => polygonPath(p.polygon)).join(' '), evenOdd: false },
        // No element ids: these are prints of face elements, not the elements the canvas picks.
        children: over.map((e) => ({ ...elementScene(e, letter.assets, metrics), id: undefined })),
      });
    }
  }
  return out;
}

/**
 * A whole side: the elements back to front and, on the inside, the letter
 * body on top of them so decorations never hide words. The paper is left
 * unprinted.
 */
export function sideScene(
  letter: Letter,
  fold: FoldLayout,
  side: SideId,
  metrics: MetricsProvider | null,
  options: SideSceneOptions = {},
): Prim[] {
  const s = letter[side];
  const out: Prim[] = [];
  if (options.elements !== false) for (const e of s.elements) out.push(elementScene(e, letter.assets, metrics));
  if (options.envelope !== false) out.push(...envelopePrims(letter, fold, side, metrics));
  if (side === 'inside' && metrics) out.push(...textPrims(options.body ?? layoutBody(letter, fold, metrics)));
  return out;
}

/** Every face a list of primitives draws text with. */
export function sceneFaces(prims: Prim[], out = new Map<string, FaceRef>()): Map<string, FaceRef> {
  for (const p of prims) {
    if (p.t === 'text') out.set(faceKey(p.face), p.face);
    else if (p.t === 'group') sceneFaces(p.children, out);
  }
  return out;
}

/** Every image asset a list of primitives draws. */
export function sceneImages(prims: Prim[], out = new Map<string, Asset>()): Map<string, Asset> {
  for (const p of prims) {
    if (p.t === 'image') out.set(p.asset.id, p.asset);
    else if (p.t === 'group') sceneImages(p.children, out);
  }
  return out;
}
