import { describe, expect, test } from 'bun:test';
import {
  emptyLetter,
  parseLetter,
  parseLetterReport,
  usedAssetIds,
  validAsset,
  validElement,
  type Asset,
  type Element,
  type Letter,
} from '../src/model.ts';

const box = { x: 10, y: 10, width: 40, height: 20, rotation: 0 };
const style = { font: 'lora', size: 11, lineHeight: 1.3, color: '#1f2328' };
const assetId = 'a'.repeat(64);

const good: Element[] = [
  { id: 't', kind: 'text', ...box, text: [{ type: 'p', align: 'center', runs: [{ text: 'Hi', bold: true }] }], style },
  { id: 'ad', kind: 'address', ...box, role: 'recipient', lines: ['A', 'B'], style, align: 'left' },
  { id: 'i', kind: 'image', ...box, asset: assetId, fit: 'cover', radius: 2 },
  { id: 's', kind: 'stamp', ...box, color: '#6b7280' },
  { id: 'ar', kind: 'art', ...box, art: 'seal', color: '#8b1e2d', opacity: 0.5, locked: true },
  { id: 'sh', kind: 'shape', ...box, shape: 'rect', fill: null, stroke: '#000000', strokeWidth: 0.5, radius: 0 },
  { id: 'p', kind: 'pattern', ...box, pattern: 'dots', color: '#c9b79c', scale: 8 },
  { id: 'q', kind: 'qr', ...box, data: 'nostr:npub1x', color: '#000000', background: null },
];

const picture: Asset = { id: assetId, mime: 'image/png', data: 'AAAA', width: 2, height: 2 };

function full(): Letter {
  const l = emptyLetter(undefined, 'trifold-tuck', 1000);
  l.inside.elements = good.map((e) => structuredClone(e));
  l.assets = { [assetId]: { ...picture } };
  return l;
}

describe('parseLetter', () => {
  test('a well-formed letter passes unchanged', () => {
    const l = full();
    expect(parseLetterReport(structuredClone(l))).toEqual({ letter: l, dropped: 0, droppedAssets: [] });
  });

  test("an older draft's paper colour is dropped: the paper is never printed", () => {
    const l = full();
    const old = structuredClone(l) as unknown as Record<string, Record<string, unknown>>;
    old.inside.background = '#e3d3b4';
    old.outside.background = '#fbf6ea';
    expect(parseLetter(old)).toEqual(l);
  });

  test('every element kind is accepted', () => {
    for (const e of good) expect(validElement(e)).toBe(true);
  });

  test('an invalid element is left out and counted, the rest of the letter kept', () => {
    const l = full() as unknown as { inside: { elements: unknown[] }; outside: { elements: unknown[] } };
    l.inside.elements.push(
      { ...good[0], kind: 'script' },
      { ...good[2], width: Infinity },
      { ...good[2], asset: '../x' },
      { ...good[5], fill: 'red' },
      { ...good[1], lines: 'not an array' },
      { ...good[0], style: { ...style, size: Number.NaN } },
      { ...good[0], text: [{ type: 'p', align: 'left" onclick="x', runs: [] }] },
      { ...good[7], data: 'x'.repeat(10_000) },
      null,
    );
    l.outside.elements.push({ ...good[3], color: 'url(javascript:x)' });
    const { letter, dropped } = parseLetterReport(l);
    expect(dropped).toBe(10);
    expect(letter.inside.elements.map((e) => e.id)).toEqual(good.map((e) => e.id));
    expect(letter.outside.elements).toEqual([]);
  });

  test('invalid assets are left out and named', () => {
    const l = full();
    const bad = 'b'.repeat(64);
    (l.assets as Record<string, unknown>)[bad] = { ...picture, id: bad, mime: 'text/html' };
    (l.assets as Record<string, unknown>)['x:y'] = { ...picture, id: 'x:y' };
    (l.assets as Record<string, unknown>)['c'] = { ...picture, id: 'd' };
    (l.assets as Record<string, unknown>)['e'] = { ...picture, id: 'e', data: 5 };
    const { letter, droppedAssets } = parseLetterReport(l);
    expect(Object.keys(letter.assets)).toEqual([assetId]);
    expect(droppedAssets.sort()).toEqual([bad, 'c', 'e', 'x:y'].sort());
  });

  test('asset checks', () => {
    expect(validAsset(picture)).toBe(true);
    expect(validAsset({ ...picture, mime: 'font/woff', width: 0, height: 0, name: 'Mine' })).toBe(true);
    // An SVG asset is valid (a decoration), but drawn only as parsed shapes, never as a picture.
    expect(validAsset({ ...picture, mime: 'image/svg+xml' })).toBe(true);
    expect(validAsset({ ...picture, mime: 'text/html' })).toBe(false);
    expect(validAsset({ ...picture, id: 'a'.repeat(129) })).toBe(false);
    expect(validAsset({ ...picture, remote: { uri: 'https://x', key: 'ab', nonce: 'cd' } })).toBe(false);
    expect(validAsset({ ...picture, remote: { uri: 'blossom:abc', key: 'ab', nonce: 'cd' } })).toBe(true);
  });

  test('structurally broken letters are refused', () => {
    const cases: [string, (l: Record<string, unknown>) => void][] = [
      ['Not a letter', () => undefined],
      ['Unsupported letter version', (l) => (l.version = 2)],
      ['missing its id', (l) => (l.id = 5)],
      ['no dates', (l) => (l.updated = Number.NaN)],
      ['no paper size', (l) => (l.paper = { id: 'x', width: Infinity, height: 10 })],
      ['no fold', (l) => (l.fold = null)],
      ['body is damaged', (l) => (l.body = [{ type: 'script', align: 'left', runs: [] }])],
      ['body is damaged', (l) => (l.body = [{ type: 'p', align: 'left', runs: [{ text: 5 }] }])],
      ['text style is damaged', (l) => (l.bodyStyle = { ...style, color: 'red' })],
      ['text style is damaged', (l) => (l.bodyStyle = { ...style, lineHeight: Infinity })],
      ['side is damaged', (l) => (l.inside = { elements: 'none' } as never)],
      ['too many elements', (l) => (l.outside = { elements: Array(1001).fill(good[3]) })],
      ['assets are damaged', (l) => (l.assets = null)],
    ];
    expect(() => parseLetter(null)).toThrow('Not a letter');
    for (const [message, damage] of cases.slice(1)) {
      const l = full() as unknown as Record<string, unknown>;
      damage(l);
      expect(() => parseLetter(l)).toThrow(message);
    }
  });
});

test('usedAssetIds names element pictures, stamps, user fonts and the body font', () => {
  const l = full();
  l.outside.elements.push({ ...(good[3] as Element & { kind: 'stamp' }), asset: 'stamp1' });
  l.outside.elements.push({ ...(good[0] as Element & { kind: 'text' }), style: { ...style, font: 'user:font1' } });
  l.bodyStyle = { ...l.bodyStyle, font: 'user:font2' };
  expect([...usedAssetIds(l)].sort()).toEqual([assetId, 'font1', 'font2', 'stamp1'].sort());
});
