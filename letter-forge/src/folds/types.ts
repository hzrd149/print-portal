// Fold templates as data: how one sheet folds into a letter and its own
// envelope. Pure. Geometry is in sheet millimetres (see model.ts), computed
// for a given paper size by a template's `layout`.
import type { Paper, Point, SideId } from '../model.ts';

/** A straight crease from `a` to `b` across a side. */
export interface FoldLine {
  id: string;
  a: Point;
  b: Point;
  /** Seen from the inside: a valley folds towards you, a mountain away. */
  kind: 'valley' | 'mountain';
}

/**
 * What a region of the sheet becomes once folded:
 * - `letter`: inside, where the words go (text regions sit in these);
 * - `front`: outside, the envelope's address face;
 * - `back`: outside, the envelope's back (return address, seal);
 * - `flap`: a closing or tuck flap, partly visible;
 * - `hidden`: covered once folded, never seen.
 */
export type PanelRole = 'letter' | 'front' | 'back' | 'flap' | 'hidden';

/** A region of one side between creases. */
export interface Panel {
  id: string;
  side: SideId;
  role: PanelRole;
  /** Corners in order, sheet mm. */
  polygon: Point[];
  /** A short label for the canvas ("Envelope front", "Tuck flap"). */
  label: string;
  /**
   * Degrees clockwise to turn content so it reads upright once folded: 180
   * for a panel that ends up upside down, 45 for a diagonal envelope face.
   */
  upright: number;
}

/** A rectangle the body text flows into, in reading order. */
export interface TextRegion {
  id: string;
  /** The panel it lies in. */
  panel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees clockwise about the region centre; text inside reads upright after folding. */
  rotation: number;
}

/**
 * The `fold` of a last step that turns the folded envelope over (about its
 * own up–down axis) to show the front. It names no `FoldLine`: nothing is creased.
 */
export const TURN_OVER = 'turn-over';

/** One step of the folding sequence, for the animated preview and the folding instructions. */
export interface FoldStep {
  /** The crease folded in this step, or `TURN_OVER`. */
  fold: string;
  /** Panels that swing over the crease (with everything already stacked on them). */
  moving: string[];
  /** Turn the moving part towards the viewer of the side being folded on (valley) or away (mountain). */
  direction: 'valley' | 'mountain';
  /** Panels the moving part tucks under: they stay on top of it where they overlap. */
  tuck?: string[];
  /** A one-line instruction ("Fold the bottom third up"). */
  instruction: string;
}

/** A template's geometry for one paper size. */
export interface FoldLayout {
  paper: Paper;
  folds: FoldLine[];
  panels: Panel[];
  /** Inside text regions, in reading order. */
  textRegions: TextRegion[];
  /** Steps in order, starting from the flat sheet with the inside facing up. */
  steps: FoldStep[];
  /** Which edge to turn the sheet over between the inside and the outside: duplex `two-sided-long-edge` or `-short-edge`. */
  flip: 'long-edge' | 'short-edge';
  /** Where a recipient address goes by default (sheet mm, outside), with the rotation that reads upright. */
  addressSpot: { x: number; y: number; width: number; height: number; rotation: number };
  /** Where a stamp goes by default. */
  stampSpot: { x: number; y: number; width: number; height: number; rotation: number };
}

export interface FoldTemplate {
  id: string;
  name: string;
  /** A sentence on how it looks and folds. */
  description: string;
  layout(paper: Paper): FoldLayout;
}
