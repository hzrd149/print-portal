// Page selection in the preview, kept in step with the `pages` print option.
// A click toggles one page, a shift-click selects everything from the last
// clicked page; the selection becomes a compact range string such as "1-3,5",
// and a typed range becomes the highlighted pages. No selection means "all".
import {
  type MediaDimensions,
  LANDSCAPE,
  MAX_RANGES,
  mediaSize,
  parsePageRanges,
} from '../../../../napplet/src/print-options';

/**
 * The pages (1-based) a range string picks from a document of `count` pages.
 * Empty means every page. Throws when the string does not parse, or when it
 * picks no page of this document (it lies past the last page).
 */
export function pagesFromRange(text: string | undefined, count: number): Set<number> {
  const out = new Set<number>();
  if (!text?.trim()) return out;
  for (const [from, to] of parsePageRanges(text)) for (let p = from; p <= Math.min(to, count); p++) out.add(p);
  if (!out.size) throw Error(`This document has only ${count} page${count === 1 ? '' : 's'}`);
  return out;
}

/** How many ranges `pages` makes as a range string ("1-3,5" is two). */
export function rangeCount(pages: Iterable<number>) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  return sorted.filter((p, i) => i === 0 || p !== sorted[i - 1] + 1).length;
}

/** The hint shown when a click would need more ranges than the server takes. */
export const TOO_MANY_RANGES = `At most ${MAX_RANGES} separate page ranges. Shift-click to select runs of pages instead.`;

/**
 * The shortest range string for `pages`, or '' when nothing or every page is
 * selected (both mean "print it all").
 */
export function rangeFromPages(pages: Iterable<number>, count: number): string {
  const sorted = [...new Set(pages)].filter((p) => p >= 1 && p <= count).sort((a, b) => a - b);
  if (!sorted.length || sorted.length === count) return '';
  const parts: string[] = [];
  let start = sorted[0];
  let prev = start;
  for (const p of [...sorted.slice(1), Infinity]) {
    if (p === prev + 1) {
      prev = p;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = prev = p;
  }
  return parts.join(',');
}

/**
 * Apply a click on `page`. A plain click toggles it; with `extend` (shift) the
 * whole run from `anchor` to `page` takes the anchor page's new state, like a
 * file manager. Returns the new selection, or null when it would need more
 * than `MAX_RANGES` ranges (the click is refused; see `TOO_MANY_RANGES`).
 */
export function clickPage(
  selected: Set<number>,
  page: number,
  anchor: number | undefined,
  extend: boolean,
): Set<number> | null {
  const next = new Set(selected);
  if (extend && anchor !== undefined) {
    const [a, b] = anchor < page ? [anchor, page] : [page, anchor];
    for (let p = a; p <= b; p++) next.add(p);
  } else if (next.has(page)) next.delete(page);
  else next.add(page);
  return rangeCount(next) > MAX_RANGES ? null : next;
}

/** A range string error, or '' when it is fine (or empty). */
export function rangeError(text: string | undefined): string {
  if (!text?.trim()) return '';
  try {
    parsePageRanges(text);
    return '';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export interface SheetLayout {
  cols: number;
  rows: number;
  /** Sheet width / height. */
  aspect: number;
}

const GRIDS: Record<number, [number, number]> = { 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] };

/**
 * How a sheet looks with `numberUp` pages on it: the sheet keeps the paper's
 * orientation, and 2-up or 6-up lay the pages along its long side, as CUPS does.
 */
export function sheetLayout(numberUp = 1, orientation?: number, media?: string, custom?: MediaDimensions): SheetLayout {
  const size = (custom && custom.x > 0 && custom.y > 0 && custom) ||
    (media && mediaSize(media)) || { x: 21000, y: 29700 };
  const short = Math.min(size.x, size.y);
  const long = Math.max(size.x, size.y);
  const landscape = orientation === LANDSCAPE || (!orientation && size.x > size.y);
  const aspect = landscape ? long / short : short / long;
  const [a, b] = GRIDS[numberUp] ?? [
    Math.ceil(Math.sqrt(numberUp)),
    Math.ceil(numberUp / Math.ceil(Math.sqrt(numberUp))),
  ];
  // The longer side of the grid runs along the sheet's longer side.
  const wide = landscape;
  const cols = wide ? Math.max(a, b) : Math.min(a, b);
  const rows = wide ? Math.min(a, b) : Math.max(a, b);
  return { cols, rows, aspect };
}

/** Split the printed pages into sheets of `numberUp`. */
export function sheetsOf(pages: number[], numberUp = 1): number[][] {
  const n = Math.max(1, numberUp);
  const out: number[][] = [];
  for (let i = 0; i < pages.length; i += n) out.push(pages.slice(i, i + n));
  return out;
}

/** The pages that print, in order: the selection, or every page. */
export function printedPages(selected: Set<number>, count: number): number[] {
  if (!selected.size) return Array.from({ length: count }, (_, i) => i + 1);
  return [...selected].filter((p) => p <= count).sort((a, b) => a - b);
}

/** Sheets of paper for one copy: two-sided printing halves them. */
export function paperCount(pages: number, numberUp = 1, sides?: string, copies = 1) {
  const faces = Math.ceil(pages / Math.max(1, numberUp));
  const sheets = sides && sides !== 'one-sided' ? Math.ceil(faces / 2) : faces;
  return sheets * Math.max(1, copies);
}
