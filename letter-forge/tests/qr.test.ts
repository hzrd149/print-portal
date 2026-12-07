import { describe, expect, test } from 'bun:test';
import { parsePath } from '../src/art.ts';
import { QR_QUIET, qrMatrix, qrPath } from '../src/qr.ts';

describe('qr', () => {
  test('a version 1 code for short data, with finder patterns', () => {
    const m = qrMatrix('hello');
    expect(m).toHaveLength(21);
    // Finder pattern corners: dark ring, light ring, dark centre.
    for (const [r, c] of [
      [0, 0],
      [0, 14],
      [14, 0],
    ] as const) {
      expect(m[r]![c]).toBe(true);
      expect(m[r + 1]![c + 1]).toBe(false);
      expect(m[r + 3]![c + 3]).toBe(true);
    }
  });

  test('encodes non-Latin text as UTF-8 (longer than its UTF-16 code units)', () => {
    const ascii = qrMatrix('a'.repeat(14), 'M').length;
    const utf8 = qrMatrix('é'.repeat(14), 'M').length;
    expect(utf8).toBeGreaterThan(ascii);
  });

  test('the path merges each row run and covers exactly the dark modules', () => {
    const data = 'nostr:npub1sg6plzptd64u62a878hep2kev88swjh3tw00gjsfl8f237lmu63q0uf63m';
    const m = qrMatrix(data);
    const { d, size, modules } = qrPath(data);
    expect(modules).toBe(m.length);
    expect(size).toBe(m.length + 2 * QR_QUIET);
    const segs = parsePath(d);
    const covered = m.map((row) => row.map(() => false));
    for (let i = 0; i < segs.length; i += 5) {
      const [a, b, c] = [segs[i]!, segs[i + 1]!, segs[i + 2]!];
      if (a.c !== 'M' || b.c !== 'L' || c.c !== 'L') throw Error('Unexpected segment');
      const row = a.y - QR_QUIET;
      for (let col = a.x - QR_QUIET; col < b.x - QR_QUIET; col++) {
        expect(covered[row]![col]).toBe(false);
        covered[row]![col] = true;
      }
      expect(c.y).toBe(a.y + 1);
    }
    expect(covered).toEqual(m);
    // Runs are merged: never two rectangles touching in one row.
    expect(segs.length / 5).toBeLessThan(m.flat().filter(Boolean).length);
  });

  test('refuses data that cannot fit', () => {
    expect(() => qrMatrix('x'.repeat(5000))).toThrow();
  });
});
