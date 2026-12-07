// Which side is which page. Pure and tiny, so the margin rules (margins.ts)
// can share it without pulling in the PDF writer.
import type { SideId } from './model.ts';

/**
 * Page 1 is the outside, page 2 the inside.
 *
 * A duplex printer puts page 2 on the back of page 1, oriented so that it
 * reads upright once the sheet is turned over the binding edge
 * (`two-sided-long-edge`: turned like a book page; `-short-edge`: like a
 * notepad). The model stores both sides upright as seen after turning the
 * sheet over the fold's `flip` edge, and turning over an edge is its own
 * inverse, so the two pages register correctly in either order as long as the
 * job asks for `two-sided-<flip>`. No page is rotated.
 *
 * Outside first because printers deliver the first page face down on the
 * output tray in most cases, so the sheet comes out with the inside (the
 * words) facing up and the envelope face below, ready to fold in the
 * template's step order (which starts "with the inside facing up"); for
 * manual duplex it also means the envelope side, whose margins matter most,
 * is printed and checked first.
 */
export const PAGE_ORDER: readonly SideId[] = ['outside', 'inside'];
