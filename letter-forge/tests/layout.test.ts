import { describe, expect, test } from 'bun:test';
import type { FaceRef } from '../src/fonts.ts';
import {
  layoutAddress,
  layoutLabel,
  layoutRichText,
  MM_PER_PT,
  type FontMetrics,
  type MetricsProvider,
  type Rect,
  type TextLayout,
} from '../src/layout.ts';
import { richText, type RichText, type TextStyle } from '../src/model.ts';

// A monospaced fake: every character is half an em, a space a quarter, and
// the pair "AV" kerns by -0.1 em. Bold faces are a tenth wider.
function fakeMetrics(): MetricsProvider {
  const make = (bold: boolean): FontMetrics => ({
    unitsPerEm: 1000,
    ascent: 800,
    descent: -200,
    underlinePosition: -100,
    underlineThickness: 50,
    measure(text) {
      const chars = Array.from(text);
      return chars.map((c, i) => ({
        advance: (c === ' ' ? 250 : 500) * (bold ? 1.1 : 1),
        kern: c === 'A' && chars[i + 1] === 'V' ? -100 : 0,
      }));
    },
  });
  const regular = make(false);
  const bold = make(true);
  return {
    resolve: (font, b, italic): FaceRef => ({ font, bold: b, italic }),
    metrics: (face) => (face.bold ? bold : regular),
  };
}

const metrics = fakeMetrics();
// 10 pt: one character is 5 pt = 1.7639 mm, a space 0.882 mm.
const style: TextStyle = { font: 'fake', size: 10, lineHeight: 1.5, color: '#112233' };
const CH = 5 * MM_PER_PT;
const SP = 2.5 * MM_PER_PT;
const LINE = 10 * MM_PER_PT * 1.5;
const region = (width: number, height = 1000, extra: Partial<Rect> = {}): Rect => ({
  x: 0,
  y: 0,
  width,
  height,
  rotation: 0,
  ...extra,
});

const lineText = (layout: TextLayout) => layout.lines.map((l) => l.pieces.map((p) => p.text).join(' '));

describe('wrapping', () => {
  test('breaks between words at the region width', () => {
    // 4 chars + space + 4 chars = 8 CH + SP; a width of 10 CH fits two words, not three.
    const layout = layoutRichText(richText('aaaa bbbb cccc dddd'), style, [region(10 * CH)], metrics);
    expect(lineText(layout)).toEqual(['aaaa bbbb', 'cccc dddd']);
    expect(layout.overflow).toBeNull();
    expect(layout.lines[1]!.top).toBeCloseTo(LINE);
    // Each word is its own piece at an explicit x.
    expect(layout.lines[0]!.pieces.map((p) => p.x)).toEqual([0, 4 * CH + SP]);
  });

  test('splits a word longer than the line', () => {
    const layout = layoutRichText(richText('abcdefghij'), style, [region(4 * CH)], metrics);
    expect(lineText(layout)).toEqual(['abcd', 'efgh', 'ij']);
  });

  test('breaks after a hyphen inside a word', () => {
    const layout = layoutRichText(richText('well-known'), style, [region(7 * CH)], metrics);
    expect(lineText(layout)).toEqual(['well-', 'known']);
  });

  test('keeps empty paragraphs as blank lines and spaces paragraphs', () => {
    const layout = layoutRichText(richText('one\n\ntwo'), style, [region(50)], metrics);
    expect(layout.lines).toHaveLength(3);
    expect(layout.lines[1]!.pieces).toHaveLength(0);
    const gap = 0.6 * 10 * MM_PER_PT;
    expect(layout.lines[1]!.top).toBeCloseTo(LINE + gap);
    expect(layout.lines[2]!.top).toBeCloseTo(2 * LINE + 2 * gap);
  });

  test('puts the baseline at half leading plus the ascent', () => {
    const layout = layoutRichText(richText('x'), style, [region(50)], metrics);
    const size = 10 * MM_PER_PT;
    expect(layout.lines[0]!.baseline).toBeCloseTo((LINE - size) / 2 + 0.8 * size);
  });

  test('splits pieces at kerned pairs and applies the kerning', () => {
    const layout = layoutRichText(richText('AVA'), style, [region(50)], metrics);
    const pieces = layout.lines[0]!.pieces;
    expect(pieces.map((p) => p.text)).toEqual(['A', 'VA']);
    expect(pieces[1]!.x).toBeCloseTo(CH - 0.1 * 10 * MM_PER_PT);
  });

  test('splits pieces at style changes and carries the face', () => {
    const text: RichText = [
      { type: 'p', align: 'left', runs: [{ text: 'ab' }, { text: 'cd', bold: true }, { text: ' e', italic: true }] },
    ];
    const layout = layoutRichText(text, style, [region(50)], metrics);
    const pieces = layout.lines[0]!.pieces;
    expect(pieces.map((p) => [p.text, p.face.bold, p.face.italic])).toEqual([
      ['ab', false, false],
      ['cd', true, false],
      ['e', false, true],
    ]);
    expect(pieces[2]!.x).toBeCloseTo(2 * CH + 2 * CH * 1.1 + SP);
    expect(pieces[0]!.color).toBe('#112233');
  });
});

describe('alignment', () => {
  const width = 20 * CH;
  const natural = 7 * CH + SP; // "abc defg"
  test('centres and right-aligns the ink', () => {
    const center = layoutRichText(richText('abc defg', 'center'), style, [region(width)], metrics);
    expect(center.lines[0]!.left).toBeCloseTo((width - natural) / 2);
    expect(center.lines[0]!.width).toBeCloseTo(natural);
    const right = layoutRichText(richText('abc defg', 'right'), style, [region(width)], metrics);
    expect(right.lines[0]!.left + right.lines[0]!.width).toBeCloseTo(width);
  });

  test('justifies every line but the last of a paragraph', () => {
    const layout = layoutRichText(richText('aa bb cc dd ee ff gg', 'justify'), style, [region(9 * CH)], metrics);
    expect(lineText(layout)).toEqual(['aa bb cc', 'dd ee ff', 'gg']);
    for (const line of layout.lines.slice(0, 2)) {
      const last = line.pieces[line.pieces.length - 1]!;
      expect(last.x + last.text.length * CH).toBeCloseTo(9 * CH);
      expect(line.pieces[0]!.x).toBe(0);
    }
    // The middle word sits halfway between the edges' slack.
    const first = layout.lines[0]!;
    const gap = (9 * CH - 6 * CH) / 2;
    expect(first.pieces[1]!.x).toBeCloseTo(2 * CH + gap);
    expect(layout.lines[2]!.pieces[0]!.x).toBe(0);
  });

  test('underlines span the underlined words and the spaces between them', () => {
    const text: RichText = [
      { type: 'p', align: 'left', runs: [{ text: 'ab ' }, { text: 'cd ef', underline: true }, { text: ' gh' }] },
    ];
    const layout = layoutRichText(text, style, [region(50)], metrics);
    const [u] = layout.lines[0]!.underlines;
    expect(layout.lines[0]!.underlines).toHaveLength(1);
    expect(u!.x).toBeCloseTo(2 * CH + SP);
    expect(u!.width).toBeCloseTo(4 * CH + SP);
    expect(u!.y).toBeCloseTo(0.1 * 10 * MM_PER_PT);
  });
});

describe('regions and overflow', () => {
  test('flows into the next region with its own width', () => {
    const regions = [region(10 * CH, 2 * LINE), region(5 * CH, 10 * LINE, { x: 100, rotation: 180 })];
    const layout = layoutRichText(richText('aaaa bbbb cccc dddd eeee'), style, regions, metrics);
    expect(lineText(layout)).toEqual(['aaaa bbbb', 'cccc dddd', 'eeee']);
    expect(layout.lines.map((l) => l.region)).toEqual([0, 0, 1]);
    expect(layout.lines[2]!.top).toBe(0);
    expect(layout.overflow).toBeNull();
  });

  test('reports where text stopped fitting', () => {
    const layout = layoutRichText(richText('aaaa bbbb cccc\nzz'), style, [region(5 * CH, 2 * LINE)], metrics);
    expect(lineText(layout)).toEqual(['aaaa', 'bbbb']);
    expect(layout.overflow).toEqual({ block: 0, offset: 10, chars: 4 + 2 });
    expect(layout.height).toBeCloseTo(2 * LINE);
  });

  test('skips a region too short for one line', () => {
    const layout = layoutRichText(richText('abc'), style, [region(50, LINE / 2), region(50, 3 * LINE)], metrics);
    expect(layout.lines[0]!.region).toBe(1);
  });

  test('with no regions everything overflows', () => {
    const layout = layoutRichText(richText('abc'), style, [], metrics);
    expect(layout.overflow).toEqual({ block: 0, offset: 0, chars: 3 });
  });

  test('visible overflow grows the last region instead', () => {
    const layout = layoutRichText(richText('aaaa bbbb cccc'), style, [region(5 * CH, LINE)], metrics, {
      overflow: 'visible',
    });
    expect(layout.lines).toHaveLength(3);
    expect(layout.overflow).toBeNull();
    expect(layout.height).toBeCloseTo(3 * LINE);
  });
});

describe('block types', () => {
  test('headings are larger and bold, with space before but not at the top of a region', () => {
    const text: RichText = [
      { type: 'h1', align: 'left', runs: [{ text: 'Hi' }] },
      { type: 'p', align: 'left', runs: [{ text: 'body' }] },
      { type: 'h2', align: 'left', runs: [{ text: 'Sub' }] },
    ];
    const layout = layoutRichText(text, style, [region(100)], metrics);
    const [h1, p, h2] = layout.lines;
    expect(h1!.top).toBe(0);
    expect(h1!.pieces[0]!.size).toBeCloseTo(1.6 * 10 * MM_PER_PT);
    expect(h1!.pieces[0]!.face.bold).toBe(true);
    expect(h1!.height).toBeCloseTo(1.6 * LINE);
    expect(p!.top).toBeCloseTo(1.6 * LINE + 0.35 * 10 * MM_PER_PT);
    // The gap before h2 is the larger of the paragraph's after (0.6 em) and its before (0.6 em).
    expect(h2!.top).toBeCloseTo(p!.top + LINE + 0.6 * 10 * MM_PER_PT);
    expect(h2!.pieces[0]!.size).toBeCloseTo(1.25 * 10 * MM_PER_PT);
  });

  test('quotes are italic and indented', () => {
    const layout = layoutRichText(
      [{ type: 'quote', align: 'left', runs: [{ text: 'q' }] }],
      style,
      [region(100)],
      metrics,
    );
    const piece = layout.lines[0]!.pieces[0]!;
    expect(piece.face.italic).toBe(true);
    expect(piece.x).toBeCloseTo(1.5 * 10 * MM_PER_PT);
  });
});

describe('elements', () => {
  const base = { id: 'a', x: 10, y: 20, width: 40, height: 30, rotation: 0 };
  test('address lines have no paragraph spacing', () => {
    const layout = layoutAddress(
      { ...base, kind: 'address', role: 'recipient', lines: ['Ann', 'Street 1', 'Town'], style, align: 'left' },
      metrics,
    );
    expect(layout.lines.map((l) => l.top)).toEqual(
      [0, LINE, 2 * LINE].map((n) => expect.closeTo(n, 6) as unknown as number),
    );
  });

  test('labels are centred both ways', () => {
    const layout = layoutLabel('ab', style, 20, 30, metrics);
    const line = layout.lines[0]!;
    expect(line.top).toBeCloseTo((30 - LINE) / 2);
    expect(line.pieces[0]!.x).toBeCloseTo((20 - 2 * CH) / 2);
  });
});
