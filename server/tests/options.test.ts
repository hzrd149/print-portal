import { expect, test } from 'bun:test';
import { IppTag } from '@pnosolutions/ipp-core';
import { capabilitiesFrom, jobTemplate } from '../src/cups.ts';
import {
  checkOptions,
  defaultOptions,
  describeOptions,
  mediaLabel,
  mediaSize,
  optionRows,
  NO_CAPABILITIES,
  parsePageRanges,
} from '@print-portal/client/print-options';

const range = (lo: number, hi: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setInt32(0, lo);
  new DataView(b.buffer).setInt32(4, hi);
  return b;
};

// Shaped after a real Brother HL-L8360CDW queue, including its out-of-range orientation default.
const brother = capabilitiesFrom({
  'copies-supported': range(1, 9999),
  'media-supported': ['iso_a4_210x297mm', 'na_letter_8.5x11in', 'custom_min_3x5in', 'custom_max_8.5x14in'],
  'media-default': 'na_letter_8.5x11in',
  'sides-supported': ['one-sided', 'two-sided-long-edge', 'two-sided-short-edge'],
  'sides-default': 'one-sided',
  'print-color-mode-supported': ['monochrome', 'color'],
  'print-color-mode-default': 'color',
  'orientation-requested-supported': [3, 4, 5, 6],
  'orientation-requested-default': 0,
  'print-scaling-supported': ['auto', 'auto-fit', 'fill', 'fit', 'none'],
  'number-up-supported': [1, 2, 4, 6, 9, 16],
  'number-up-default': 1,
  'page-ranges-supported': true,
  'media-bottom-margin-supported': 432,
  'media-left-margin-supported': 432,
  'media-right-margin-supported': 432,
  'media-top-margin-supported': 432,
});

test('reads a queue into the settings it can offer', () => {
  expect(brother).toEqual({
    copies: 9999,
    mediaSizes: [{ x: [7620, 21590], y: [12700, 35560] }],
    media: { supported: ['iso_a4_210x297mm', 'na_letter_8.5x11in'], default: 'na_letter_8.5x11in' },
    sides: { supported: ['one-sided', 'two-sided-long-edge', 'two-sided-short-edge'], default: 'one-sided' },
    color: { supported: ['monochrome', 'color'], default: 'color' },
    orientation: { supported: [3, 4], default: null },
    scaling: { supported: ['auto', 'auto-fit', 'fill', 'fit', 'none'], default: null },
    numberUp: { supported: [1, 2, 4, 6, 9, 16], default: 1 },
    pageRanges: true,
    borderless: false,
    margins: { top: 432, bottom: 432, left: 432, right: 432 },
  });
  expect(capabilitiesFrom({})).toEqual(NO_CAPABILITIES);
  const photo = capabilitiesFrom({
    'media-left-margin-supported': [0, 300],
    'media-right-margin-supported': 0,
    'media-top-margin-supported': 0,
    'media-bottom-margin-supported': [500, 0, 300],
  });
  expect(photo.borderless).toBe(true);
  // The usual strip is the narrowest non-zero margin; zero alone means the edge is always printable.
  expect(photo.margins).toEqual({ top: 0, bottom: 300, left: 300, right: 0 });
  expect(capabilitiesFrom({ 'media-top-margin-supported': 500 }).margins).toEqual({
    top: 500,
    bottom: null,
    left: null,
    right: null,
  });
  expect(defaultOptions(brother)).toEqual({
    copies: 1,
    media: 'na_letter_8.5x11in',
    sides: 'one-sided',
    color: 'color',
    numberUp: 1,
  });
});

test('checks options against the queue and normalizes them', () => {
  expect(checkOptions({ copies: 1, pages: ' 5, 1-2 ,7-', scaling: 'fit' }, brother)).toEqual({
    scaling: 'fit',
    pages: '1-2,5,7-9999',
  });
  expect(() => checkOptions({ copies: 0 }, brother)).toThrow('between 1 and 10');
  expect(() => checkOptions({ copies: 2 }, NO_CAPABILITIES)).toThrow('between 1 and 1');
  expect(() => checkOptions({ orientation: 5 }, brother)).toThrow('orientation');
  expect(() => checkOptions({ media: 'custom_min_3x5in' }, brother)).toThrow('paper size');
  expect(() => checkOptions({ borderless: true }, brother)).toThrow('borderless');
  expect(() => checkOptions({ pages: '1-3' }, NO_CAPABILITIES)).toThrow('page ranges');
  expect(checkOptions({ borderless: true }, { ...brother, borderless: true })).toEqual({
    media: 'na_letter_8.5x11in',
    borderless: true,
  });
});

test('parses page ranges', () => {
  expect(parsePageRanges('3,1-2')).toEqual([
    [1, 2],
    [3, 3],
  ]);
  for (const bad of ['', '0', '3-1', 'a', '1-3,2', '1--2']) expect(() => parsePageRanges(bad)).toThrow();
});

test('names and measures media', () => {
  expect(mediaLabel('iso_a4_210x297mm')).toBe('A4 (210 × 297 mm)');
  expect(mediaLabel('na_number-10_4.125x9.5in')).toBe('Number 10 (4.125 × 9.5 in)');
  expect(mediaLabel('oddball')).toBe('oddball');
  expect(mediaSize('na_letter_8.5x11in')).toEqual({ x: 21590, y: 27940 });
  expect(describeOptions({ copies: 2, media: 'iso_a4_210x297mm', sides: 'two-sided-long-edge', numberUp: 1 })).toBe(
    '2 copies · A4 · two-sided',
  );
});

test('encodes options as IPP job template attributes', () => {
  const attrs = jobTemplate({ copies: 2, media: 'iso_a4_210x297mm', orientation: 4, pages: '1-2,5' });
  expect(attrs.map((a) => [a.name, a.tag])).toEqual([
    ['copies', IppTag.Integer],
    ['media', IppTag.Keyword],
    ['orientation-requested', IppTag.Enum],
    ['page-ranges', IppTag.RangeOfInteger],
  ]);
  expect(attrs[3].value).toEqual([range(1, 2), range(5, 5)]);
  const [col] = jobTemplate({ media: 'iso_a4_210x297mm', borderless: true });
  expect(col).toMatchObject({ name: 'media-col', tag: IppTag.BegCollection });
  expect(col.value).toMatchObject({
    'media-size': { 'x-dimension': 21000, 'y-dimension': 29700 },
    'media-top-margin': 0,
  });
  expect(jobTemplate({})).toEqual([]);
});

test('custom paper must match one entire size collection, including both endpoints', () => {
  const caps = capabilitiesFrom({
    'media-size-supported': [
      { 'x-dimension': 7620, 'y-dimension': range(20000, 21590) },
      { 'x-dimension': 21000, 'y-dimension': 29700 },
      { 'x-dimension': range(3, 2), 'y-dimension': 5 },
    ],
    'media-supported': ['custom_min_1x1in', 'custom_max_15x15in'],
  });
  expect(caps.mediaSizes).toEqual([
    { x: [7620, 7620], y: [20000, 21590] },
    { x: [21000, 21000], y: [29700, 29700] },
  ]);
  const options = { mediaSize: { x: 7620, y: 21590 } };
  expect(checkOptions(options, caps)).toEqual(options);
  expect(checkOptions(options, brother)).toEqual(options);
  for (const mediaSize of [
    { x: 7620, y: 29700 },
    { x: 7620, y: 21591 },
    { x: 7620, y: 21000.5 },
  ])
    expect(() => checkOptions({ mediaSize }, caps)).toThrow('paper size');
  expect(() => checkOptions(options, NO_CAPABILITIES)).toThrow('paper size');
  expect(() => checkOptions({ ...options, media: 'na_letter_8.5x11in' }, brother)).toThrow('either');
  expect(describeOptions(options)).toBe('76.2 × 215.9 mm');
  expect(optionRows(options)).toEqual([['Paper', '76.2 × 215.9 mm']]);
  const collection = { 'media-size': { 'x-dimension': 7620, 'y-dimension': 21590 } };
  expect(jobTemplate(options)).toEqual([{ name: 'media-col', tag: IppTag.BegCollection, value: collection }]);
  const borderless = checkOptions({ ...options, borderless: true }, { ...brother, borderless: true });
  expect(borderless).toEqual({ ...options, borderless: true });
  expect(jobTemplate(borderless)[0].value).toEqual({
    ...collection,
    'media-top-margin': 0,
    'media-bottom-margin': 0,
    'media-left-margin': 0,
    'media-right-margin': 0,
  });
});
