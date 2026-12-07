// The Art of Manliness "Envelope with Beveled Corners" fold
// (https://www.artofmanliness.com/skills/just-for-fun/2-ways-to-fold-a-letter-into-its-own-envelope/),
// kept under the id `diagonal-lock`: two opposite corners fold in at 45°,
// the long edges fold to the middle, and the two square corners left over
// fold across on the diagonal and lock by tucking under the long flaps.
//
// The folding works on the sheet held landscape with the inside up (u along
// the long edge, v down the short one). With W the long side, H the short one
// and g the article's half inch:
// - the top left and bottom right corners fold in at 45° until their tips
//   stop g short of the centre crease: creases u + v = d and
//   u + v = W + H − d, with d = W/2 − g;
// - the top and bottom edges fold in leaving a gap g to those folded corners,
//   which puts the creases at v = c and v = H − c with c = (H − W/2)/2: the
//   folded strip is then exactly W/2 tall, two W/2 squares side by side;
// - each square corner folds across its square's diagonal (v − c = u − W/2
//   and v − c = u), so its edge lies along the centre crease and its tip on
//   the opposite long edge, and tucks under the long flap there.
// The envelope's long sides are those two diagonal creases and its short
// ends the first two corner creases, so it lies at 45° to the sheet, a
// rectangle W/(2√2) wide with two corners cut off by the sheet's own edges.
// The untouched middle of the sheet lies face down, and its outside is the front.
import type { Paper, Point } from '../model.ts';
import { buildLayout, halfPageRegions } from './geometry.ts';
import type { FoldLayout, FoldTemplate } from './types.ts';

/** The article's half-inch gaps, mm. */
const GAP = 12.7;
/** Text keeps this far from the sheet edges and the centre crease, mm. */
const INSET = 7;

export function diagonalLockLayout(paper: Paper): FoldLayout {
  const W = paper.height;
  const H = paper.width;
  if (H <= W / 2 + GAP) throw Error('This fold needs paper less than twice as long as it is wide');
  // Landscape folding coordinates to the portrait sheet: the long edge at the top
  // is the sheet's right edge, turned counter-clockwise.
  const P = (u: number, v: number): Point => ({ x: H - v, y: u });
  const d = W / 2 - GAP;
  const c = (H - W / 2) / 2;
  // Where each diagonal crease meets the far corner crease, ending it on the paper.
  const rightEnd = (W + H - d + W / 2 - c) / 2;
  const leftEnd = (d - c) / 2;
  return buildLayout({
    paper,
    flip: 'long-edge',
    guides: [{ id: 'centre', a: P(W / 2, 0), b: P(W / 2, H), kind: 'valley' }],
    steps: [
      {
        id: 'corner-top',
        a: P(0, d),
        b: P(d, 0),
        toward: P(0, 0),
        direction: 'valley',
        instruction:
          'Fold the sheet in half and unfold it. Hold it with a long edge at the top and fold the top left corner in at 45°, until its tip is a half inch (13 mm) short of the centre crease.',
      },
      {
        id: 'corner-bottom',
        a: P(W, H - d),
        b: P(W - d, H),
        toward: P(W, H),
        direction: 'valley',
        instruction: 'Fold the opposite corner, bottom right, in the same way.',
      },
      {
        id: 'edge-top',
        a: P(W, c),
        b: P(0, c),
        toward: P(W / 2, 0),
        direction: 'valley',
        instruction:
          'Fold the top edge down towards the middle, leaving a half inch gap to the folded corner below it.',
      },
      {
        id: 'edge-bottom',
        a: P(0, H - c),
        b: P(W, H - c),
        toward: P(W / 2, H),
        direction: 'valley',
        instruction: 'Fold the bottom edge up the same way.',
      },
      {
        id: 'lock-right',
        a: P(W / 2, c),
        b: P(rightEnd, rightEnd - W / 2 + c),
        toward: P(W, c),
        direction: 'valley',
        instruction:
          'Fold the square top right corner across, so its top edge lies along the centre crease and its tip on the bottom edge. Lift the bottom flap and tuck the corner under it.',
        flap: true,
        tuck: ['edge-bottom'],
      },
      {
        id: 'lock-left',
        a: P(W / 2, H - c),
        b: P(leftEnd, leftEnd + c),
        toward: P(0, H - c),
        direction: 'valley',
        instruction: 'Fold the square bottom left corner across the same way and tuck it under the top flap.',
        flap: true,
        tuck: ['edge-top'],
      },
    ],
    turnOver: 'Turn it over: the plain side is the envelope front.',
    // Across the long sides. Seen from the front the cut-off corners fall top
    // right and bottom left whichever way is up, so the default stamp spot
    // slides in from the top right corner to clear its cut.
    up: { x: -1, y: -1 },
    flapLabel: 'Locking flap',
    textRegions: (panels) => halfPageRegions(panels, paper, INSET),
  });
}

export const diagonalLock: FoldTemplate = {
  id: 'diagonal-lock',
  name: 'Diagonal envelope',
  description:
    'Two corners fold in, the long edges fold to the middle and the square corners fold across and tuck in: a slim envelope lying at 45° to the sheet, with two cut-off corners.',
  layout: diagonalLockLayout,
};
