// The Art of Manliness "Standard Envelope" fold
// (https://www.artofmanliness.com/skills/just-for-fun/2-ways-to-fold-a-letter-into-its-own-envelope/),
// kept under the id `trifold-tuck`: the sheet is folded into a pointed
// "house", the bottom band rolled up twice, the sides squared in, and the
// triangle tip folded down and tucked under the band, like a classic
// envelope's closing flap.
//
// The folding works on the sheet held landscape with the inside up (u along
// the long edge, v down the short one). With W the long side and H the short:
// - the top corners fold to the centre crease along 45° lines from (W/2, 0),
//   making a triangle whose base lies at v = W/2;
// - the band below it (H − W/2 tall) folds up in half, then up again onto the
//   triangle, along v = W/2;
// - folding the tip down to v = W/2 puts its crease at v = W/4, where the
//   triangle is W/2 wide, so the sides fold in square at u = W/4 and 3W/4;
// - what is left is a W/2 × W/4 envelope; the untouched middle of the sheet,
//   [W/4, 3W/4] × [W/4, W/2], lies face down and its outside is the front.
// The article folds the tip down first to find the side lines, folds the
// sides and their tabs, then lifts the tip and lays it back over them (its
// steps 6 to 9); folding the sides first gives the same creases and layers.
// Its tabs, "roughly perpendicular" to the triangle's edge, fold up at 45°
// here, which stands each one along a side edge, just reaching the top. The
// article trims US Letter to 8 × 11 in first; that only shortens the band,
// so any portrait sheet with height < 2 × width works untrimmed.
import type { Paper, Point } from '../model.ts';
import { buildLayout, halfPageRegions } from './geometry.ts';
import type { FoldLayout, FoldTemplate } from './types.ts';

/** Text keeps this far from the sheet edges and the centre crease, mm. */
const INSET = 7;

export function trifoldTuckLayout(paper: Paper): FoldLayout {
  const W = paper.height;
  const H = paper.width;
  if (H <= W / 2) throw Error('This fold needs paper less than twice as long as it is wide');
  // Landscape folding coordinates to the portrait sheet: the long edge at the top
  // is the sheet's right edge, turned counter-clockwise.
  const P = (u: number, v: number): Point => ({ x: H - v, y: u });
  const band = (W / 2 + H) / 2;
  return buildLayout({
    paper,
    flip: 'long-edge',
    guides: [{ id: 'centre', a: P(W / 2, 0), b: P(W / 2, H), kind: 'valley' }],
    steps: [
      {
        id: 'corner-right',
        a: P(W / 2, 0),
        b: P(W, W / 2),
        toward: P(W, 0),
        direction: 'valley',
        instruction:
          'Fold the sheet in half and unfold it. Hold it with a long edge at the top and fold the top right corner down to the centre crease.',
      },
      {
        id: 'corner-left',
        a: P(0, W / 2),
        b: P(W / 2, 0),
        toward: P(0, 0),
        direction: 'valley',
        instruction: 'Fold the top left corner down to the centre crease, making a triangle.',
      },
      {
        id: 'band-1',
        a: P(0, band),
        b: P(W, band),
        toward: P(W / 2, H),
        direction: 'valley',
        instruction: 'Fold the bottom edge up to meet the base of the triangle.',
      },
      {
        id: 'band-2',
        a: P(0, W / 2),
        b: P(W, W / 2),
        toward: P(W / 2, H),
        direction: 'valley',
        instruction: 'Fold the bottom up again, along the base of the triangle.',
      },
      {
        id: 'side-left',
        a: P(W / 4, W / 4),
        b: P(W / 4, W / 2),
        toward: P(0, W / 2),
        direction: 'valley',
        instruction:
          'Fold the tip down to the bottom edge to find the sides, unfold it, then fold the left side in square where the tip’s crease meets the edge.',
      },
      {
        id: 'side-right',
        a: P((3 * W) / 4, W / 2),
        b: P((3 * W) / 4, W / 4),
        toward: P(W, W / 2),
        direction: 'valley',
        instruction: 'Fold the right side in the same way.',
      },
      {
        id: 'tab-left',
        a: P(W / 4, W / 2),
        b: P((3 * W) / 8, (3 * W) / 8),
        toward: P((3 * W) / 8, W / 2),
        direction: 'valley',
        instruction: 'Fold the inner end of the left side tab up at 45°, so it stands along the side edge.',
        only: ['side-left'],
      },
      {
        id: 'tab-right',
        a: P((3 * W) / 4, W / 2),
        b: P((5 * W) / 8, (3 * W) / 8),
        toward: P((5 * W) / 8, W / 2),
        direction: 'valley',
        instruction: 'Fold the right side tab up the same way.',
        only: ['side-right'],
      },
      {
        id: 'tip',
        a: P((3 * W) / 4, W / 4),
        b: P(W / 4, W / 4),
        toward: P(W / 2, 0),
        direction: 'valley',
        instruction: 'Fold the triangle down over the side tabs and tuck its tip under the bottom band.',
        flap: true,
        tuck: ['band-2'],
      },
    ],
    turnOver: 'Turn it over: the plain side is the envelope front.',
    // The tip's hinge is the envelope's top edge.
    up: { x: 1, y: 0 },
    flapLabel: 'Closing flap',
    textRegions: (panels) => halfPageRegions(panels, paper, INSET),
  });
}

export const trifoldTuck: FoldTemplate = {
  id: 'trifold-tuck',
  name: 'Tucked envelope',
  description:
    'Corners fold to a point, the bottom rolls up into a band, the sides square in and the point tucks under the band: a classic envelope with a pointed flap.',
  layout: trifoldTuckLayout,
};
