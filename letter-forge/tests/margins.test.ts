import { describe, expect, test } from 'bun:test';
import { DEFAULT_MARGIN, intrudes, noPrintZones, resolveMargins } from '../src/margins.ts';
import { LETTER_PAPER } from '../src/model.ts';
import { PAGE_ORDER } from '../src/pages.ts';

// Hundredths of a millimetre, as the server reports them.
const UNEVEN = { top: 300, bottom: 1270, left: 420, right: 510 };

describe('resolveMargins', () => {
  test('the outside is printed first', () => {
    expect(PAGE_ORDER[0]).toBe('outside');
  });

  test('unknown margins assume a quarter inch and say so', () => {
    expect(resolveMargins(undefined, 'outside')).toEqual({
      top: DEFAULT_MARGIN,
      bottom: DEFAULT_MARGIN,
      left: DEFAULT_MARGIN,
      right: DEFAULT_MARGIN,
      known: false,
    });
    const partial = resolveMargins({ top: 500, bottom: null, left: 500, right: 500 }, 'outside');
    expect(partial).toEqual({ top: 5, bottom: DEFAULT_MARGIN, left: 5, right: 5, known: false });
  });

  test('the side printed first (page 1, manual pass 1) takes the reported margins, in millimetres', () => {
    expect(resolveMargins(UNEVEN, PAGE_ORDER[0]!)).toEqual({
      top: 3,
      bottom: 12.7,
      left: 4.2,
      right: 5.1,
      known: true,
    });
  });

  test('the back may arrive upright or turned half round, so it takes the larger of each pair', () => {
    // A long-edge back is turned half round by a reversing duplexer but fed
    // upright in a manual flip; a short-edge back the other way about. Either
    // flip edge resolves the same.
    expect(resolveMargins(UNEVEN, PAGE_ORDER[1]!)).toEqual({
      top: 12.7,
      bottom: 12.7,
      left: 5.1,
      right: 5.1,
      known: true,
    });
  });

  test('the back covers both feeds: upright and turned half round', () => {
    const back = resolveMargins(UNEVEN, 'inside');
    const upright = resolveMargins(UNEVEN, 'outside');
    const turned = { top: upright.bottom, bottom: upright.top, left: upright.right, right: upright.left };
    for (const feed of [upright, turned])
      for (const e of ['top', 'bottom', 'left', 'right'] as const) expect(back[e]).toBeGreaterThanOrEqual(feed[e]);
  });

  test('zero is a real margin, not an unknown one', () => {
    expect(resolveMargins({ top: 0, bottom: 0, left: 0, right: 0 }, 'inside')).toEqual({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      known: true,
    });
  });
});

describe('noPrintZones', () => {
  test('one strip per edge with a margin, at the true paper size', () => {
    const m = resolveMargins(UNEVEN, 'outside');
    const zones = noPrintZones(LETTER_PAPER, m);
    expect(zones).toEqual([
      { edge: 'top', x: 0, y: 0, width: LETTER_PAPER.width, height: 3 },
      { edge: 'bottom', x: 0, y: LETTER_PAPER.height - 12.7, width: LETTER_PAPER.width, height: 12.7 },
      { edge: 'left', x: 0, y: 0, width: 4.2, height: LETTER_PAPER.height },
      { edge: 'right', x: LETTER_PAPER.width - 5.1, y: 0, width: 5.1, height: LETTER_PAPER.height },
    ]);
  });

  test('borderless edges have no strip', () => {
    const zones = noPrintZones(LETTER_PAPER, { top: 0, bottom: 0, left: 3, right: 0, known: true });
    expect(zones.map((z) => z.edge)).toEqual(['left']);
  });
});

describe('intrudes', () => {
  const m = resolveMargins(UNEVEN, 'outside');

  test('a box clear of every strip is fine, even touching the margin line', () => {
    expect(intrudes({ x: 50, y: 50, width: 40, height: 20, rotation: 0 }, LETTER_PAPER, m)).toEqual([]);
    expect(intrudes({ x: 4.2, y: 3, width: 40, height: 20, rotation: 0 }, LETTER_PAPER, m)).toEqual([]);
  });

  test('names each edge a box reaches into', () => {
    expect(intrudes({ x: 2, y: 1, width: 40, height: 20, rotation: 0 }, LETTER_PAPER, m)).toEqual(['top', 'left']);
    const low = { x: LETTER_PAPER.width - 20, y: LETTER_PAPER.height - 15, width: 30, height: 10, rotation: 0 };
    expect(intrudes(low, LETTER_PAPER, m)).toEqual(['bottom', 'right']);
  });

  test('a rotated box intrudes by its turned corners', () => {
    // 10 × 40, centred 8 mm inside the left margin line: clear upright, but turned it reaches past it.
    const box = { x: 4.2 + 8 - 5, y: 100, width: 10, height: 40, rotation: 0 };
    expect(intrudes(box, LETTER_PAPER, m)).toEqual([]);
    expect(intrudes({ ...box, rotation: 90 }, LETTER_PAPER, m)).toEqual(['left']);
    expect(intrudes({ ...box, rotation: 45 }, LETTER_PAPER, m)).toEqual(['left']);
    expect(intrudes({ ...box, rotation: 180 }, LETTER_PAPER, m)).toEqual([]);
  });

  test('a box past the paper edge intrudes even with no margin', () => {
    const none = { top: 0, bottom: 0, left: 0, right: 0, known: true };
    expect(intrudes({ x: -1, y: 10, width: 20, height: 20, rotation: 0 }, LETTER_PAPER, none)).toEqual(['left']);
    expect(
      intrudes({ x: 0, y: 0, width: LETTER_PAPER.width, height: LETTER_PAPER.height, rotation: 0 }, LETTER_PAPER, none),
    ).toEqual([]);
  });
});
