// What the designer works on: the inside of the sheet, or one face of the
// folded envelope. Pure. A surface gives the canvas, snapping and placement
// one geometry whichever it is: its size, the panels to label and turn
// elements upright on, the lines to draw and snap to (creases inside, seams
// and flap edges on the envelope) and the no-print zones as polygons.
import { envelopeFaces, intersectConvex, type FaceId } from './envelope.ts';
import { apply, boxCorners, invert, polygonContainsBox, polygonsIntersect } from './folds/geometry.ts';
import type { FoldLayout, FoldLine, Panel, TextRegion } from './folds/types.ts';
import type { MediaMargins } from '@print-portal/client/print-options';
import { noPrintZones, resolveMargins, type Edge, type SideMargins } from './margins.ts';
import type { Box, DesignSurface, Point, SideId } from './model.ts';

/** A no-print area of a surface, in surface mm, from one edge of the sheet. */
export interface ZonePoly {
  edge: Edge;
  polygon: Point[];
}

/** A spot where something goes by default, upright on the surface. */
export type Spot = Omit<Box, 'rotation'> & { rotation: number };

export interface Surface {
  id: DesignSurface;
  /** Whether this is a face of the folded envelope (else the inside of the sheet). */
  envelope: boolean;
  width: number;
  height: number;
  /** Panels in surface mm, nearest first; `upright` turns content to read the right way. */
  panels: Panel[];
  /** Lines to draw and snap to. */
  lines: FoldLine[];
  /** Where the printer cannot reach. */
  zones: ZonePoly[];
  /** Straight printable-edge lines to snap to (the inside's margins). */
  marginLines: { x: number[]; y: number[] };
  /** False when a margin is assumed rather than reported. */
  known: boolean;
  /** Inside text regions, for placing things where the words are. */
  textRegions: TextRegion[];
  /** Default places for an address, a return address and a stamp (envelope faces only). */
  spots: { address?: Spot; returnAddress?: Spot; stamp?: Spot };
}

const rect = (x: number, y: number, width: number, height: number): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

/** The inside of the sheet. */
export function insideSurface(layout: FoldLayout, margins: SideMargins): Surface {
  const { width, height } = layout.paper;
  return {
    id: 'inside',
    envelope: false,
    width,
    height,
    panels: layout.panels.filter((p) => p.side === 'inside'),
    lines: layout.folds,
    zones: noPrintZones(layout.paper, margins).map((z) => ({ edge: z.edge, polygon: rect(z.x, z.y, z.width, z.height) })),
    marginLines: { x: [margins.left, width - margins.right], y: [margins.top, height - margins.bottom] },
    known: margins.known,
    textRegions: layout.textRegions,
    spots: {},
  };
}

/** A face of the folded envelope, its no-print zones carried over from each sheet side's margins. */
export function faceSurface(layout: FoldLayout, id: FaceId, margins: Record<SideId, SideMargins>): Surface {
  const face = envelopeFaces(layout)[id];
  // The visible pieces stand in for panels: they never overlap, so tints, labels and hit tests agree with what shows.
  const source = new Map(layout.panels.map((p) => [p.id, p]));
  const largest = new Map<string, number>();
  face.pieces.forEach((piece, i) => {
    const best = largest.get(piece.panel);
    if (best === undefined || area(piece.polygon) > area(face.pieces[best].polygon)) largest.set(piece.panel, i);
  });
  const panels: Panel[] = face.pieces.map((piece, i) => {
    const panel = source.get(piece.panel)!;
    return {
      ...panel,
      id: `${piece.panel}#${i}`,
      polygon: piece.polygon,
      upright: 0,
      // One label per panel, on its biggest visible piece.
      label: largest.get(piece.panel) === i ? faceLabel(panel.role, id, panel.label) : '',
    };
  });
  const lines: FoldLine[] = face.seams.map((seam, i) => ({ id: `seam-${i}`, a: seam.a, b: seam.b, kind: 'mountain' }));
  const zones: ZonePoly[] = [];
  for (const piece of face.pieces) {
    const fromSheet = invert(piece.toSheet);
    for (const z of noPrintZones(layout.paper, margins[piece.side])) {
      const strip = rect(z.x, z.y, z.width, z.height).map((q) => apply(fromSheet, q));
      const part = intersectConvex(strip, piece.polygon);
      if (part.length >= 3) zones.push({ edge: z.edge, polygon: part });
    }
  }
  const w = face.width;
  const h = face.height;
  const mainRole = id === 'front' ? 'front' : 'back';
  const main = panels.find((p) => p.role === mainRole) ?? panels[0];
  const m = main ? boxOf(main.polygon) : { x: 0, y: 0, width: w, height: h };
  const paper = face.pieces.map((p) => p.polygon);
  const spot = (width: number, height: number, at: Point) => findSpot(paper, zones, width, height, at);
  const spots: Surface['spots'] =
    id === 'front'
      ? {
          address: spot(Math.min(90, m.width * 0.5), Math.min(30, m.height * 0.36), {
            x: m.x + m.width * 0.55,
            y: m.y + m.height * 0.62,
          }),
          returnAddress: spot(Math.min(56, m.width * 0.4), 14, { x: m.x + m.width * 0.25, y: m.y + m.height * 0.18 }),
          stamp: spot(20, 24, { x: m.x + m.width - 16, y: m.y + 18 }),
        }
      : { returnAddress: spot(56, 14, { x: m.x + m.width / 2, y: m.y + m.height * 0.6 }) };
  return {
    id,
    envelope: true,
    width: w,
    height: h,
    panels,
    lines,
    zones,
    marginLines: { x: [], y: [] },
    known: margins.inside.known && margins.outside.known,
    textRegions: [],
    spots,
  };
}

/** How far in from a piece's edge a default spot stays, mm. */
const SPOT_INSET = 3;

/**
 * A box of about the given size near `at` that lies wholly on one piece of
 * paper and clear of the no-print zones: searched outwards from `at`, and
 * shrunk a little at a time when nothing fits.
 */
function findSpot(paper: Point[][], zones: ZonePoly[], width: number, height: number, at: Point): Spot | undefined {
  for (let k = 1; k > 0.35; k *= 0.88) {
    const w = width * k;
    const h = height * k;
    for (let r = 0; r <= 120; r += 2) {
      const n = r === 0 ? 1 : Math.max(8, Math.round(r));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        const box = { x: at.x + r * Math.cos(a) - w / 2, y: at.y + r * Math.sin(a) - h / 2, width: w, height: h, rotation: 0 };
        const corners = boxCorners(box);
        if (!paper.some((poly) => polygonContainsBox(poly, box, -SPOT_INSET))) continue;
        if (zones.some((z) => polygonsIntersect(corners, z.polygon, 1e-6))) continue;
        return box;
      }
    }
  }
  return undefined;
}

function area(poly: Point[]): number {
  let s = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  });
  return Math.abs(s / 2);
}

function boxOf(poly: Point[]) {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function faceLabel(role: Panel['role'], face: FaceId, fallback: string): string {
  if (role === 'front') return 'Front';
  if (role === 'back') return 'Back';
  if (role === 'flap') return fallback || 'Flap';
  return face === 'front' ? 'Front' : 'Back';
}

/** The edges whose no-print zone a (rotated) box reaches into, in the order top, bottom, left, right. */
export function intrudesSurface(box: Box, surface: Surface): Edge[] {
  const corners = boxCorners(box);
  const edges = new Set<Edge>();
  for (const z of surface.zones) if (polygonsIntersect(corners, z.polygon, 1e-6)) edges.add(z.edge);
  if (!surface.envelope) {
    // A box that crosses the sheet's edge reaches into that edge's zone even where the margin is zero.
    const e = 1e-6;
    if (corners.some((p) => p.y < -e)) edges.add('top');
    if (corners.some((p) => p.y > surface.height + e)) edges.add('bottom');
    if (corners.some((p) => p.x < -e)) edges.add('left');
    if (corners.some((p) => p.x > surface.width + e)) edges.add('right');
  }
  return (['top', 'bottom', 'left', 'right'] as const).filter((e) => edges.has(e));
}

/** The surface being designed, its margins resolved from the printer's (or assumed). */
export function surfaceFor(layout: FoldLayout, id: DesignSurface, media: MediaMargins | undefined): Surface {
  const margins = { inside: resolveMargins(media, 'inside'), outside: resolveMargins(media, 'outside') };
  return id === 'inside' ? insideSurface(layout, margins.inside) : faceSurface(layout, id, margins);
}

export const DESIGN_SURFACES: DesignSurface[] = ['inside', 'front', 'back'];

export const SURFACE_NAMES: Record<DesignSurface, string> = {
  inside: 'Inside',
  front: 'Envelope front',
  back: 'Envelope back',
};
