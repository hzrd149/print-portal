import { describe, expect, test } from 'bun:test';
import { createLibrary, decorationAsset, decorationElement, decorationFrom } from '../src/decorations.ts';
import { layoutFor } from '../src/folds/index.ts';
import { emptyLetter, parseLetterReport, usedAssetIds, type Element } from '../src/model.ts';
import { sideScene, type Prim } from '../src/render/scene.ts';
import { memoryStore } from '../src/storage.ts';
import { assetVector } from '../src/vector-assets.ts';

const HEART = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" onload="alert(1)">
  <script>alert(1)</script>
  <rect width="10" height="10" fill="#e94e1b"/>
  <circle cx="15" cy="5" r="5" fill="currentColor"/>
</svg>`;

const paths = (prims: Prim[]): Prim[] => prims.flatMap((p) => (p.t === 'group' ? paths(p.children) : p.t === 'path' ? [p] : []));

describe('the decoration collection', () => {
  test('keeps a sanitized copy, once per drawing', async () => {
    const kv = memoryStore();
    const lib = createLibrary(kv);
    const a = await lib.add('heart.svg', HEART);
    const b = await lib.add('again.svg', HEART);
    expect(b.id).toBe(a.id);
    expect(a.name).toBe('heart');
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
    expect(a.svg).not.toContain('script');
    expect(a.svg).not.toContain('onload');
    expect(await lib.list()).toHaveLength(1);
    await lib.rename(a.id, 'Big heart');
    expect((await lib.list())[0].name).toBe('Big heart');
    await lib.remove(a.id);
    expect(await lib.list()).toEqual([]);
  });

  test('refuses files that are not SVG, and ignores a damaged store', async () => {
    const lib = createLibrary(memoryStore({ decorations: '{not json' }));
    expect(await lib.list()).toEqual([]);
    expect(lib.add('x.svg', 'hello')).rejects.toThrow();
  });

  test('two quick uploads both land', async () => {
    const lib = createLibrary(memoryStore());
    const other = HEART.replace('#e94e1b', '#00ff00');
    await Promise.all([lib.add('a.svg', HEART), lib.add('b.svg', other)]);
    expect(await lib.list()).toHaveLength(2);
  });
});

describe('a decoration on a letter', async () => {
  const d = await decorationFrom('heart.svg', HEART);
  const asset = decorationAsset(d);
  const fold = layoutFor(emptyLetter());
  const element = (extra: Partial<Element> = {}): Element =>
    ({ id: 'e', x: 10, y: 10, width: 40, height: 20, rotation: 0, ...decorationElement(d), color: '#0000ff', ...extra }) as Element;
  const letter = (e: Element) => ({ ...emptyLetter(), inside: { elements: [e] }, assets: { [asset.id]: asset } });

  test('its asset round-trips through a draft and reads back as shapes', () => {
    const parsed = parseLetterReport(JSON.parse(JSON.stringify(letter(element()))));
    expect(parsed.dropped).toBe(0);
    expect(parsed.droppedAssets).toEqual([]);
    expect(usedAssetIds(parsed.letter)).toContain(asset.id);
    expect(assetVector(parsed.letter.assets[asset.id])?.parts).toHaveLength(2);
  });

  test('keeps its own colours; currentColor takes the element colour', () => {
    const colors = paths(sideScene(letter(element()), fold, 'inside', null)).map((p) => (p.t === 'path' ? p.fill?.color : ''));
    expect(colors).toEqual(['#e94e1b', '#0000ff']);
  });

  test('with tint, every part takes the element colour', () => {
    const colors = paths(sideScene(letter(element({ tint: true } as Partial<Element>)), fold, 'inside', null)).map((p) =>
      p.t === 'path' ? p.fill?.color : '',
    );
    expect(colors).toEqual(['#0000ff', '#0000ff']);
  });

  test('a missing or unreadable asset draws a placeholder, not markup', () => {
    const broken = { ...letter(element()), assets: { [asset.id]: { ...asset, data: btoa('<svg><script/></svg>') } } };
    const prims = sideScene(broken, fold, 'inside', null);
    expect(JSON.stringify(prims)).not.toContain('script');
  });

  test('a bad asset reference is refused', () => {
    const bad = letter(element({ art: 'asset:../../etc' } as Partial<Element>));
    expect(parseLetterReport(JSON.parse(JSON.stringify(bad))).dropped).toBe(1);
  });
});

describe('a QR code with a caption', () => {
  const metrics = {
    resolve: (font: string, bold: boolean, italic: boolean) => ({ font, bold, italic }),
    metrics: () => ({
      unitsPerEm: 1000,
      ascent: 800,
      descent: -200,
      underlinePosition: -100,
      underlineThickness: 50,
      measure: (text: string) => Array.from(text, () => ({ advance: 500, kern: 0 })),
    }),
  };
  const qr = (caption?: string): Element => ({
    id: 'q',
    kind: 'qr',
    x: 0,
    y: 0,
    width: 24,
    height: 30,
    rotation: 0,
    data: 'any text at all',
    color: '#000000',
    background: null,
    ...(caption ? { caption } : {}),
  });
  const fold = layoutFor(emptyLetter());
  const scene = (e: Element) => sideScene({ ...emptyLetter(), inside: { elements: [e] } }, fold, 'inside', metrics as never);

  test('prints its caption under a smaller code', () => {
    const plain = JSON.stringify(scene(qr()));
    const captioned = JSON.stringify(scene(qr('Scan me')));
    expect(plain).not.toContain('"t":"text"');
    expect(captioned).toContain('"t":"text"');
  });

  test('round-trips through a draft; an overlong caption is refused', () => {
    const ok = parseLetterReport(JSON.parse(JSON.stringify({ ...emptyLetter(), inside: { elements: [qr('Hi')] } })));
    expect((ok.letter.inside.elements[0] as { caption?: string }).caption).toBe('Hi');
    const long = parseLetterReport(JSON.parse(JSON.stringify({ ...emptyLetter(), inside: { elements: [qr('x'.repeat(201))] } })));
    expect(long.dropped).toBe(1);
  });
});

test('an SVG asset named by a picture element is never drawn as an image', async () => {
  const d = await decorationFrom('x.svg', HEART);
  const asset = decorationAsset(d);
  const pic = { id: 'p', kind: 'image', x: 0, y: 0, width: 10, height: 10, rotation: 0, asset: asset.id, fit: 'cover' } as Element;
  const prims = sideScene({ ...emptyLetter(), inside: { elements: [pic] }, assets: { [asset.id]: asset } }, layoutFor(emptyLetter()), 'inside', null);
  expect(JSON.stringify(prims)).not.toContain('"t":"image"');
});
