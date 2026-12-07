// Printer margins as a no-print zone. Pure. The zone is only drawn and warned
// about: nothing is ever scaled or moved to fit it, so a design can go as
// close to the paper's edge as the printer allows (and past it, knowingly).
import type { MediaMargins } from '@print-portal/client/print-options';
import { boxCorners } from './folds/geometry.ts';
import type { Box, Paper, SideId } from './model.ts';

/** What to assume for an edge the printer does not report: a common quarter inch. */
export const DEFAULT_MARGIN = 6.35;

export type Edge = 'top' | 'bottom' | 'left' | 'right';

export const EDGES: Edge[] = ['top', 'bottom', 'left', 'right'];

/** A side's unprintable strips in mm, in that side's own upright coordinates. */
export interface SideMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** False when any edge is an assumption rather than the printer's word. */
  known: boolean;
}

/** One unprintable strip along an edge, sheet mm. */
export interface Zone {
  edge: Edge;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A side's margins from the queue's (hundredths of a millimetre, per edge,
 * `null` or all `undefined` when unknown).
 *
 * The inside is the page the printer takes as it comes, so its margins are
 * the reported ones. The outside is the back, turned over the template's
 * `flip` edge (model.ts). Its left and right are tied to the sheet's long
 * sides, which the paper guides hold whichever face is up: turned over a
 * long edge they trade places (the outside's left is the inside's right),
 * turned over a short edge they stay. Its top and bottom are the edges the
 * sheet leads and trails with, and whether a duplexer (or a person feeding
 * the sheet again) reverses the sheet differs from printer to printer, so the
 * outside takes the larger of the two at both ends rather than guess.
 */
export function resolveMargins(
  m: MediaMargins | undefined,
  side: SideId,
  flip: 'long-edge' | 'short-edge',
): SideMargins {
  const mm = (v: number | null | undefined) => (v === null || v === undefined ? null : v / 100);
  const reported = { top: mm(m?.top), bottom: mm(m?.bottom), left: mm(m?.left), right: mm(m?.right) };
  const known = EDGES.every((e) => reported[e] !== null);
  const edge = (e: Edge) => reported[e] ?? DEFAULT_MARGIN;
  if (side === 'inside')
    return { top: edge('top'), bottom: edge('bottom'), left: edge('left'), right: edge('right'), known };
  const ends = Math.max(edge('top'), edge('bottom'));
  const swap = flip === 'long-edge';
  return {
    top: ends,
    bottom: ends,
    left: swap ? edge('right') : edge('left'),
    right: swap ? edge('left') : edge('right'),
    known,
  };
}

/** The strips the printer cannot reach; edges without one are left out. */
export function noPrintZones(paper: Pick<Paper, 'width' | 'height'>, margins: SideMargins): Zone[] {
  const { width: w, height: h } = paper;
  const zones: Zone[] = [
    { edge: 'top', x: 0, y: 0, width: w, height: margins.top },
    { edge: 'bottom', x: 0, y: h - margins.bottom, width: w, height: margins.bottom },
    { edge: 'left', x: 0, y: 0, width: margins.left, height: h },
    { edge: 'right', x: w - margins.right, y: 0, width: margins.right, height: h },
  ];
  return zones.filter((z) => z.width > 0 && z.height > 0);
}

/**
 * The edges whose no-print strip a (rotated) box reaches into, in the order
 * top, bottom, left, right. A box that crosses the paper's edge reaches into
 * that edge's strip even where the margin is zero.
 */
export function intrudes(box: Box, paper: Pick<Paper, 'width' | 'height'>, margins: SideMargins): Edge[] {
  const corners = boxCorners(box);
  // Rounding slack, so a box laid exactly on the margin line does not warn.
  const e = 1e-6;
  const out: Edge[] = [];
  if (corners.some((p) => p.y < margins.top - e)) out.push('top');
  if (corners.some((p) => p.y > paper.height - margins.bottom + e)) out.push('bottom');
  if (corners.some((p) => p.x < margins.left - e)) out.push('left');
  if (corners.some((p) => p.x > paper.width - margins.right + e)) out.push('right');
  return out;
}
