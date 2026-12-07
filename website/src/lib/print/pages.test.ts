import { describe, expect, it } from 'vitest';
import { LANDSCAPE, PORTRAIT } from '../../../../napplet/src/print-options';
import {
  clickPage,
  pagesFromRange,
  paperCount,
  printedPages,
  rangeError,
  rangeFromPages,
  sheetLayout,
  sheetsOf,
} from './pages';

const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);

describe('page range and selection', () => {
  it('turns a selection into a compact range', () => {
    expect(rangeFromPages([1, 2, 3, 5, 7, 8], 10)).toBe('1-3,5,7-8');
    expect(rangeFromPages([4], 10)).toBe('4');
    expect(rangeFromPages([], 10)).toBe('');
    // Every page selected is the same as no range at all.
    expect(rangeFromPages([1, 2, 3], 3)).toBe('');
    expect(rangeFromPages([3, 1, 2, 2, 12], 10)).toBe('1-3');
  });

  it('turns a typed range into selected pages, clipped to the document', () => {
    expect(sorted(pagesFromRange('1-3, 5', 10))).toEqual([1, 2, 3, 5]);
    expect(sorted(pagesFromRange('8-', 10))).toEqual([8, 9, 10]);
    expect(pagesFromRange('', 10).size).toBe(0);
    expect(() => pagesFromRange('3-1', 10)).toThrow();
  });

  it('round-trips both ways', () => {
    const selected = pagesFromRange('2-4,6', 9);
    expect(rangeFromPages(selected, 9)).toBe('2-4,6');
    const next = clickPage(selected, 5, 4, false);
    expect(rangeFromPages(next, 9)).toBe('2-6');
  });

  it('toggles on click and extends on shift-click', () => {
    let s = clickPage(new Set(), 2, undefined, false);
    expect([...s]).toEqual([2]);
    s = clickPage(s, 6, 2, true);
    expect(rangeFromPages(s, 10)).toBe('2-6');
    s = clickPage(s, 4, 6, false);
    expect(rangeFromPages(s, 10)).toBe('2-3,5-6');
    s = clickPage(s, 1, undefined, true);
    expect(rangeFromPages(s, 10)).toBe('1-3,5-6');
  });

  it('reports range errors kindly', () => {
    expect(rangeError('1-3')).toBe('');
    expect(rangeError('')).toBe('');
    expect(rangeError('abc')).toMatch(/not a page/);
  });

  it('lists printed pages: the selection, or all', () => {
    expect(printedPages(new Set(), 3)).toEqual([1, 2, 3]);
    expect(printedPages(new Set([3, 1]), 3)).toEqual([1, 3]);
  });
});

describe('sheet simulation', () => {
  it('lays out N-up grids along the paper', () => {
    expect(sheetLayout(1)).toMatchObject({ cols: 1, rows: 1 });
    expect(sheetLayout(2, PORTRAIT)).toMatchObject({ cols: 1, rows: 2 });
    expect(sheetLayout(2, LANDSCAPE)).toMatchObject({ cols: 2, rows: 1 });
    expect(sheetLayout(6, LANDSCAPE)).toMatchObject({ cols: 3, rows: 2 });
    expect(sheetLayout(4).aspect).toBeCloseTo(210 / 297);
    expect(sheetLayout(1, LANDSCAPE, 'na_letter_8.5x11in').aspect).toBeCloseTo(11 / 8.5);
  });

  it('groups pages into sheets and counts paper', () => {
    expect(sheetsOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(paperCount(5, 2)).toBe(3);
    expect(paperCount(5, 1, 'two-sided-long-edge', 2)).toBe(6);
  });
});
