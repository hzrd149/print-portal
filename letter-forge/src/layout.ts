// Text layout: rich text set into rectangular regions with real font metrics.
// Lay out once, render twice: the SVG renderer and the PDF renderer both draw
// the positioned pieces this produces, and neither wraps or shapes text on its
// own. Pure: fonts come in through an injected `MetricsProvider`, so tests run
// without the DOM or font files.
//
// Units: lengths are millimetres, `TextStyle.size` is points. A line's pieces
// carry their font size in millimetres (both renderers draw in mm).
//
// A line is drawn as pieces: runs of characters in one face with no space
// inside and no kerned pair between them. Each piece gets an explicit x, so
// the browser and the PDF only ever draw unkerned, unjustified glyph strings
// and still agree exactly with kerning and justification.
import type { FaceRef } from './fonts.ts';
import type { AddressElement, Align, BlockType, FontId, Letter, RichText, TextElement, TextStyle } from './model.ts';
import type { FoldLayout } from './folds/types.ts';

export const MM_PER_PT = 25.4 / 72;

/** A face's metrics in font units. */
export interface FontMetrics {
  unitsPerEm: number;
  /** Above the baseline, positive. */
  ascent: number;
  /** Below the baseline, negative (as in the font's tables). */
  descent: number;
  /** Underline centre, negative below the baseline. */
  underlinePosition: number;
  underlineThickness: number;
  /**
   * Per code point of `text`: the glyph advance without kerning, and the
   * kerning adjustment applied after it (0 for none).
   */
  measure(text: string): { advance: number; kern: number }[];
}

export interface MetricsProvider {
  /** The face actually used for a font and style (fonts.ts `resolveFace`). */
  resolve(font: FontId, bold: boolean, italic: boolean): FaceRef;
  metrics(face: FaceRef): FontMetrics;
}

/** A rectangle text flows into: `TextRegion` and element boxes both fit. Rotation is about the centre. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** How each block type looks, relative to the base style. Spacing is in ems of the base size. */
export const BLOCK_STYLES: Record<
  BlockType,
  { scale: number; bold: boolean; italic: boolean; indent: number; before: number; after: number }
> = {
  p: { scale: 1, bold: false, italic: false, indent: 0, before: 0, after: 0.6 },
  h1: { scale: 1.6, bold: true, italic: false, indent: 0, before: 0.8, after: 0.35 },
  h2: { scale: 1.25, bold: true, italic: false, indent: 0, before: 0.6, after: 0.3 },
  quote: { scale: 1, bold: false, italic: true, indent: 1.5, before: 0, after: 0.6 },
};

/** The label of a stamp spot without a picture. */
export const STAMP_LABEL_STYLE: TextStyle = { font: 'inter', size: 6.5, lineHeight: 1.2, color: '#000000' };

/** One piece of a line: glyphs drawn from `x` (region-local mm) on the line's baseline. */
export interface Piece {
  x: number;
  text: string;
  face: FaceRef;
  /** Font size in mm. */
  size: number;
  color: string;
}

/** An underline stroke, a filled rectangle from `x` to `x + width`, centred `y` below the baseline. */
export interface Underline {
  x: number;
  width: number;
  /** Offset of the stroke centre below the baseline, mm. */
  y: number;
  thickness: number;
  color: string;
}

export interface Line {
  /** Index into `TextLayout.regions`. */
  region: number;
  /** The block (paragraph) it belongs to. */
  block: number;
  /** Top of the line box, region-local mm. */
  top: number;
  height: number;
  /** Baseline, region-local mm. */
  baseline: number;
  /** Ink extent along the line. */
  left: number;
  width: number;
  pieces: Piece[];
  underlines: Underline[];
}

/** Where the text stopped fitting. */
export interface Overflow {
  /** The first block not fully set. */
  block: number;
  /** Code point offset into that block's text where setting stopped. */
  offset: number;
  /** Code points (all blocks, paragraph breaks not counted) left unset. */
  chars: number;
}

export interface TextLayout {
  regions: Rect[];
  lines: Line[];
  overflow: Overflow | null;
  /** Bottom of the last line in its region (region-local mm); 0 for no lines. */
  height: number;
}

export interface LayoutOptions {
  /**
   * `clip` (default): text that does not fit the last region is left out and
   * reported in `overflow`. `visible`: the last region grows downwards, so
   * nothing is dropped (free text boxes, which the canvas grows to fit).
   */
  overflow?: 'clip' | 'visible';
  /** Space between paragraphs and around headings (`BLOCK_STYLES`); default true. Off for address lines and labels. */
  paragraphSpacing?: boolean;
}

const EPS = 1e-6;

/** One block flattened to code points with their style and advances (mm). */
interface Flat {
  chars: string[];
  faces: FaceRef[];
  underline: boolean[];
  adv: number[];
  /** Kerning after each char, mm (already included in `adv`). */
  kern: number[];
  size: number;
  lineHeight: number;
  ascent: number;
  descent: number;
  ulPos: number;
  ulThick: number;
  indent: number;
  before: number;
  after: number;
  align: Align;
}

function flatten(block: RichText[number], style: TextStyle, metrics: MetricsProvider): Flat {
  const b = BLOCK_STYLES[block.type] ?? BLOCK_STYLES.p;
  const size = style.size * b.scale * MM_PER_PT;
  const base = metrics.resolve(style.font, b.bold, b.italic);
  const bm = metrics.metrics(base);
  const flat: Flat = {
    chars: [],
    faces: [],
    underline: [],
    adv: [],
    kern: [],
    size,
    lineHeight: size * style.lineHeight,
    ascent: (bm.ascent / bm.unitsPerEm) * size,
    descent: (-bm.descent / bm.unitsPerEm) * size,
    ulPos: (-bm.underlinePosition / bm.unitsPerEm) * size,
    ulThick: (bm.underlineThickness / bm.unitsPerEm) * size,
    indent: b.indent * style.size * MM_PER_PT,
    before: b.before * style.size * MM_PER_PT,
    after: b.after * style.size * MM_PER_PT,
    align: block.align,
  };
  for (const run of block.runs) {
    // Runs never hold line breaks; tabs and stray breaks become spaces.
    const text = run.text.replace(/[\t\r\n]/g, ' ');
    if (!text) continue;
    const face = metrics.resolve(style.font, b.bold || !!run.bold, b.italic || !!run.italic);
    const m = metrics.metrics(face);
    const k = size / m.unitsPerEm;
    const chars = Array.from(text);
    const measured = m.measure(text);
    chars.forEach((c, i) => {
      const g = measured[i] ?? { advance: 0, kern: 0 };
      flat.chars.push(c);
      flat.faces.push(face);
      flat.underline.push(!!run.underline);
      flat.adv.push((g.advance + g.kern) * k);
      flat.kern.push(g.kern * k);
    });
  }
  return flat;
}

const isSpace = (c: string | undefined) => c === ' ';
/** A line may break after a hyphen or dash inside a word. */
const isHyphen = (c: string | undefined) => c === '-' || c === '‐' || c === '–' || c === '—';

/**
 * Find where a line starting at `start` ends for `avail` mm. Returns `end`
 * (where the next line starts, past any spaces) and `vis` (the end of the
 * visible text). Always takes at least one character.
 */
function breakLine(f: Flat, start: number, avail: number): { end: number; vis: number } {
  const n = f.chars.length;
  let x = 0;
  let last: { end: number; vis: number } | null = null;
  let i = start;
  while (i < n) {
    const c = f.chars[i];
    if (isSpace(c)) {
      const vis = i;
      while (i < n && isSpace(f.chars[i])) x += f.adv[i++]!;
      if (vis > start) last = { end: i, vis };
      continue;
    }
    // The kern after the last visible character does not take room.
    if (x + f.adv[i]! - f.kern[i]! > avail + EPS) {
      if (last) return last;
      const cut = Math.max(i, start + 1);
      return { end: cut, vis: cut };
    }
    x += f.adv[i]!;
    i++;
    if (isHyphen(c) && i < n && !isSpace(f.chars[i])) last = { end: i, vis: i };
  }
  let vis = n;
  while (vis > start && isSpace(f.chars[vis - 1])) vis--;
  return { end: n, vis };
}

/** Position the characters `[start, vis)` and cut them into pieces and underlines. */
function setLine(
  f: Flat,
  start: number,
  vis: number,
  avail: number,
  justify: boolean,
  color: string,
): { pieces: Piece[]; underlines: Underline[]; left: number; width: number } {
  let natural = 0;
  for (let i = start; i < vis; i++) natural += f.adv[i]!;
  if (vis > start) natural -= f.kern[vis - 1]!;
  // Gaps between words inside the line (not leading spaces) take the slack when justifying.
  const ink = firstInk(f, start, vis);
  let gaps = 0;
  for (let i = ink + 1; i < vis; i++) if (isSpace(f.chars[i]) && !isSpace(f.chars[i - 1])) gaps++;
  let x = f.indent;
  let extra = 0;
  const align = f.align === 'justify' && !justify ? 'left' : f.align;
  if (align === 'center') x += (avail - natural) / 2;
  else if (align === 'right') x += avail - natural;
  else if (align === 'justify' && gaps > 0) extra = Math.max(0, avail - natural) / gaps;
  const left = x;
  const xs: number[] = [];
  for (let i = start; i < vis; i++) {
    xs[i] = x;
    x += f.adv[i]!;
    if (extra && isSpace(f.chars[i]) && !isSpace(f.chars[i + 1]) && i >= ink) x += extra;
  }
  const width = vis > start ? x - left - f.kern[vis - 1]! : 0;

  const pieces: Piece[] = [];
  let piece: Piece | null = null;
  for (let i = start; i < vis; i++) {
    const c = f.chars[i]!;
    if (isSpace(c)) {
      piece = null;
      continue;
    }
    if (!piece || piece.face !== f.faces[i]) {
      piece = { x: xs[i]!, text: '', face: f.faces[i]!, size: f.size, color };
      pieces.push(piece);
    }
    piece.text += c;
    // A kerned pair is split, so each side lands at its kerned position.
    if (f.kern[i] !== 0) piece = null;
  }

  const underlines: Underline[] = [];
  let from = -1;
  for (let i = start; i <= vis; i++) {
    const on = i < vis && f.underline[i];
    if (on && from < 0) from = i;
    if (!on && from >= 0) {
      // Trim spaces at the ends of the underlined stretch.
      let a = from;
      let b = i;
      while (a < b && isSpace(f.chars[a])) a++;
      while (b > a && isSpace(f.chars[b - 1])) b--;
      if (b > a) {
        const x0 = xs[a]!;
        const x1 = xs[b - 1]! + f.adv[b - 1]! - f.kern[b - 1]!;
        underlines.push({ x: x0, width: x1 - x0, y: f.ulPos, thickness: f.ulThick, color });
      }
      from = -1;
    }
  }
  return { pieces, underlines, left, width };
}

function firstInk(f: Flat, start: number, vis: number): number {
  let i = start;
  while (i < vis && isSpace(f.chars[i])) i++;
  return i;
}

/**
 * Set rich text into `regions` in order: each line goes into the current
 * region if it fits below the previous one, else into the next region (with
 * that region's width). Line coordinates are local to their region's
 * unrotated top-left corner.
 */
export function layoutRichText(
  text: RichText,
  style: TextStyle,
  regions: Rect[],
  metrics: MetricsProvider,
  options: LayoutOptions = {},
): TextLayout {
  const visible = options.overflow === 'visible';
  const spacing = options.paragraphSpacing ?? true;
  const lines: Line[] = [];
  const flats = text.map((block) => flatten(block, style, metrics));
  let r = 0;
  let y = 0;
  let pendingGap = 0;

  const overflowAt = (block: number, offset: number): TextLayout => {
    let chars = flats[block]!.chars.length - offset;
    for (let b = block + 1; b < flats.length; b++) chars += flats[b]!.chars.length;
    return done({ block, offset, chars });
  };
  const done = (overflow: Overflow | null): TextLayout => {
    const lastLine = lines[lines.length - 1];
    return { regions, lines, overflow, height: lastLine ? lastLine.top + lastLine.height : 0 };
  };

  if (!regions.length) return flats.some((f) => f.chars.length) ? overflowAt(0, 0) : done(null);

  for (let b = 0; b < flats.length; b++) {
    const f = flats[b]!;
    let start = 0;
    // Space before a heading, but never at the top of a region.
    if (y > 0 && spacing) pendingGap = Math.max(pendingGap, f.before);
    do {
      let region = regions[r]!;
      let gap = y > 0 ? pendingGap : 0;
      // Move on while this line does not fit below what is already in the region.
      while (y + gap + f.lineHeight > region.height + EPS && !(visible && r === regions.length - 1)) {
        if (y === 0 && r === regions.length - 1) return overflowAt(b, start);
        r++;
        if (r >= regions.length) return overflowAt(b, start);
        region = regions[r]!;
        y = 0;
        gap = 0;
      }
      const avail = Math.max(0, region.width - f.indent);
      const { end, vis } = f.chars.length ? breakLine(f, start, avail) : { end: 0, vis: 0 };
      const top = y + gap;
      const lastOfBlock = end >= f.chars.length;
      const set = setLine(f, start, vis, avail, !lastOfBlock, style.color);
      const half = (f.lineHeight - (f.ascent + f.descent)) / 2;
      lines.push({
        region: r,
        block: b,
        top,
        height: f.lineHeight,
        baseline: top + half + f.ascent,
        ...set,
      });
      y = top + f.lineHeight;
      pendingGap = 0;
      start = end;
    } while (start < f.chars.length);
    pendingGap = spacing ? f.after : 0;
  }
  return done(null);
}

/** The letter body flowed through the fold template's inside text regions. */
export function layoutBody(letter: Letter, fold: FoldLayout, metrics: MetricsProvider): TextLayout {
  return layoutRichText(letter.body, letter.bodyStyle, fold.textRegions, metrics);
}

/** A free text box, laid out in its own box (region-local = element-local). Grows downwards past the box. */
export function layoutTextElement(
  e: TextElement,
  metrics: MetricsProvider,
  options: LayoutOptions = { overflow: 'visible' },
): TextLayout {
  return layoutRichText(
    e.text,
    e.style,
    [{ x: 0, y: 0, width: e.width, height: e.height, rotation: 0 }],
    metrics,
    options,
  );
}

/** An address block: one paragraph per line, no paragraph spacing. Grows downwards past the box. */
export function layoutAddress(
  e: AddressElement,
  metrics: MetricsProvider,
  options: LayoutOptions = { overflow: 'visible' },
): TextLayout {
  const text: RichText = (e.lines.length ? e.lines : ['']).map((line) => ({
    type: 'p',
    align: e.align,
    runs: [{ text: line }],
  }));
  const region = { x: 0, y: 0, width: e.width, height: e.height, rotation: 0 };
  return layoutRichText(text, e.style, [region], metrics, { ...options, paragraphSpacing: false });
}

/** Style of a QR code's caption; its colour is the code's. */
export const QR_CAPTION_STYLE: TextStyle = { font: 'inter', size: 7, lineHeight: 1.2, color: '#000000' };

/** A centred caption `width` wide, from the top; its `height` is the text's. */
export function layoutCaption(text: string, style: TextStyle, width: number, metrics: MetricsProvider): TextLayout {
  const rich: RichText = text.split('\n').map((line) => ({ type: 'p', align: 'center', runs: [{ text: line }] }));
  const region = { x: 0, y: 0, width, height: 1e4, rotation: 0 };
  return layoutRichText(rich, style, [region], metrics, { overflow: 'visible', paragraphSpacing: false });
}

/** A short centred label (a stamp spot's), centred vertically in `width` x `height`. */
export function layoutLabel(
  text: string,
  style: TextStyle,
  width: number,
  height: number,
  metrics: MetricsProvider,
): TextLayout {
  const rich: RichText = text.split('\n').map((line) => ({ type: 'p', align: 'center', runs: [{ text: line }] }));
  const region = { x: 0, y: 0, width, height, rotation: 0 };
  const layout = layoutRichText(rich, style, [region], metrics, { overflow: 'visible', paragraphSpacing: false });
  const dy = (height - layout.height) / 2;
  return {
    ...layout,
    height: layout.height + dy,
    lines: layout.lines.map((l) => ({ ...l, top: l.top + dy, baseline: l.baseline + dy })),
  };
}
