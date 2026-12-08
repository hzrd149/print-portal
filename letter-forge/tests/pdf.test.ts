import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { ART, PATTERNS } from '../src/art.ts';
import type { FoldLayout } from '../src/folds/types.ts';
import { builtInFile, userAssetId, userFontId, type FontBytesLoader } from '../src/fonts.ts';
import { emptyLetter, LETTER_PAPER, A4_PAPER, type Asset, type Element, type Letter } from '../src/model.ts';
import { backRotation, duplexSides, letterPdf, PAGE_ORDER, PT_PER_MM, sidePdf } from '../src/pdf.ts';

// Built-in faces from node_modules (Vite's `?inline` imports do not exist under bun).
const loader: FontBytesLoader = async (face, assets) => {
  const user = userAssetId(face.font);
  if (user !== null) return Uint8Array.from(Buffer.from(assets[user]!.data, 'base64'));
  return new Uint8Array(readFileSync(Bun.resolveSync(builtInFile(face), import.meta.dir)));
};

// A 1x1 PNG and a minimal JPEG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPEG =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function fold(paper = LETTER_PAPER): FoldLayout {
  const third = paper.height / 3;
  return {
    paper,
    folds: [
      { id: 'f1', a: { x: 0, y: third }, b: { x: paper.width, y: third }, kind: 'valley' },
      { id: 'f2', a: { x: 0, y: 2 * third }, b: { x: paper.width, y: 2 * third }, kind: 'valley' },
    ],
    panels: [],
    textRegions: [
      { id: 'r1', panel: 'p1', x: 15, y: 15, width: paper.width - 30, height: third - 25, rotation: 0 },
      { id: 'r2', panel: 'p2', x: 15, y: third + 10, width: paper.width - 30, height: third - 20, rotation: 180 },
    ],
    steps: [],
    flip: 'short-edge',
    addressSpot: { x: 60, y: 120, width: 90, height: 40, rotation: 0 },
    stampSpot: { x: 170, y: 100, width: 22, height: 26, rotation: 0 },
  };
}

const style = { font: 'lora', size: 11, lineHeight: 1.4, color: '#223344' };

function everyElement(): Element[] {
  const box = (x: number, y: number, width: number, height: number, rotation = 0) => ({
    x,
    y,
    width,
    height,
    rotation,
  });
  return [
    {
      id: 'pattern',
      kind: 'pattern',
      ...box(0, 0, 215.9, 93),
      pattern: 'airmail-border',
      color: '#c0392b',
      scale: 8,
      opacity: 0.8,
    },
    { id: 'dots', kind: 'pattern', ...box(10, 200, 60, 40, 12), pattern: 'floral', color: '#5b8c5a', scale: 6 },
    {
      id: 'text',
      kind: 'text',
      ...box(20, 100, 80, 30, -8),
      text: [
        { type: 'h1', align: 'center', runs: [{ text: 'Dear friend' }] },
        {
          type: 'p',
          align: 'justify',
          runs: [
            { text: 'With ' },
            { text: 'love', bold: true, underline: true },
            { text: ' and ' },
            { text: 'AVAST kerning', italic: true },
          ],
        },
      ],
      style: { ...style, font: 'dancing' },
    },
    {
      id: 'address',
      kind: 'address',
      ...box(60, 140, 90, 30),
      role: 'recipient',
      lines: ['Ada Lovelace', '12 Analytical Way', 'London'],
      style: { ...style, font: 'inter' },
      align: 'left',
    },
    { id: 'image', kind: 'image', ...box(120, 200, 40, 30, 5), asset: 'png', fit: 'cover', radius: 4 },
    { id: 'image2', kind: 'image', ...box(165, 200, 40, 30), asset: 'jpeg', fit: 'contain' },
    { id: 'stamp', kind: 'stamp', ...box(180, 100, 22, 26), color: '#555555' },
    { id: 'stamp2', kind: 'stamp', ...box(150, 100, 22, 26, 3), color: '#555555', asset: 'jpeg' },
    ...ART.map((a, i): Element => ({
      id: `art-${a.id}`,
      kind: 'art',
      ...box(10 + (i % 6) * 32, 240 + Math.floor(i / 6) * 18, 30, 16, i * 7),
      art: a.id,
      color: '#8e44ad',
    })),
    ...(['rect', 'ellipse', 'line', 'heart', 'star'] as const).map((shape, i): Element => ({
      id: `shape-${shape}`,
      kind: 'shape',
      ...box(110 + i * 20, 20, 18, 14, i * 10),
      shape,
      fill: '#f1c40f',
      stroke: '#2c3e50',
      strokeWidth: 0.5,
      radius: 2,
      opacity: 0.9,
    })),
    {
      id: 'qr',
      kind: 'qr',
      ...box(20, 50, 25, 25),
      data: 'nostr:npub1sg6plzptd64u62a878hep2kev88swjh3tw00gjsfl8f237lmu63q0uf63m',
      color: '#000000',
      background: '#ffffff',
    },
    {
      id: 'user-font',
      kind: 'text',
      ...box(110, 60, 90, 20),
      text: [{ type: 'p', align: 'right', runs: [{ text: 'A user font' }] }],
      style: { ...style, font: userFontId('font') },
    },
  ];
}

function sampleLetter(paper = LETTER_PAPER): Letter {
  const letter = emptyLetter(paper, 'test', 1_700_000_000_000);
  const fredoka = readFileSync(
    Bun.resolveSync('@fontsource/fredoka/files/fredoka-latin-400-normal.woff', import.meta.dir),
  ).toString('base64');
  const assets: Record<string, Asset> = {
    png: { id: 'png', mime: 'image/png', data: PNG, width: 1, height: 1 },
    jpeg: { id: 'jpeg', mime: 'image/jpeg', data: JPEG, width: 1, height: 1 },
    font: { id: 'font', mime: 'font/woff', data: fredoka, width: 0, height: 0, name: 'Fredoka' },
  };
  const lorem =
    'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';
  const elements = everyElement();
  return {
    ...letter,
    title: 'Every element',
    assets,
    body: [
      { type: 'h1', align: 'left', runs: [{ text: 'Hello' }] },
      {
        type: 'p',
        align: 'justify',
        runs: [{ text: lorem.repeat(3) }, { text: 'bold ', bold: true }, { text: 'italic', italic: true }],
      },
      { type: 'quote', align: 'left', runs: [{ text: 'A quote, set in italics.' }] },
      { type: 'h2', align: 'center', runs: [{ text: 'Afterwards' }] },
      { type: 'p', align: 'right', runs: [{ text: lorem.repeat(4), underline: true }] },
    ],
    inside: { elements: elements.filter((_, i) => i % 2 === 0) },
    outside: { elements: elements.filter((_, i) => i % 3 === 1) },
    // The envelope's faces print onto the sheet through each piece's fold, clipped.
    front: { elements: elements.filter((_, i) => i % 3 === 2).map((e) => ({ ...e, x: 5, y: 5 })) },
    back: { elements: elements.filter((_, i) => i % 4 === 3).map((e) => ({ ...e, x: 10, y: 8 })) },
  };
}

describe('duplex', () => {
  test('outside first, and the job sides follow the fold flip edge', () => {
    expect(PAGE_ORDER).toEqual(['outside', 'inside']);
    expect(duplexSides('long-edge')).toBe('two-sided-long-edge');
    expect(duplexSides('short-edge')).toBe('two-sided-short-edge');
    expect(backRotation('short-edge', 'two-sided-short-edge')).toBe(0);
    expect(backRotation('short-edge', 'two-sided-long-edge')).toBe(180);
    expect(backRotation('long-edge', 'two-sided-short-edge')).toBe(180);
  });
});

describe('letterPdf', () => {
  test('two pages at the exact paper size, every element kind, real fonts', async () => {
    const letter = sampleLetter();
    const bytes = await letterPdf(letter, fold(), { loader });
    if (process.env.LF_PDF_OUT) writeFileSync(process.env.LF_PDF_OUT, bytes);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    for (const page of doc.getPages()) {
      expect(page.getWidth()).toBeCloseTo(215.9 * PT_PER_MM, 3);
      expect(page.getHeight()).toBeCloseTo(279.4 * PT_PER_MM, 3);
    }
    expect(doc.getTitle()).toBe('Every element');
    // Embedded TrueType fonts: Lora (body: regular, bold, italic), Dancing Script (regular, bold), Inter (address, stamp label), the user font.
    const names = doc.context
      .enumerateIndirectObjects()
      .map(([, obj]) => obj)
      .filter(
        (obj): obj is PDFDict =>
          obj instanceof PDFDict &&
          obj.get(PDFName.of('Type')) === PDFName.of('FontDescriptor') &&
          obj.has(PDFName.of('FontFile2')),
      )
      .map((d) =>
        d
          .get(PDFName.of('FontName'))!
          .toString()
          .replace(/^\/|-\d+$/g, ''),
      )
      .sort();
    expect(names).toEqual([
      'DancingScript-Bold',
      'DancingScript-Regular',
      'Fredoka-Regular',
      'Inter-Regular',
      'Lora-Bold',
      'Lora-Italic',
      'Lora-Regular',
    ]);
    const images = doc.context
      .enumerateIndirectObjects()
      .filter(([, obj]) => (obj as { dict?: PDFDict }).dict?.get(PDFName.of('Subtype')) === PDFName.of('Image'));
    expect(images.length).toBeGreaterThanOrEqual(2);
  }, 30_000);

  test('a single side on A4, and a rotated back page', async () => {
    const letter = sampleLetter(A4_PAPER);
    const one = await PDFDocument.load(await sidePdf(letter, fold(A4_PAPER), 'inside', { loader }));
    expect(one.getPageCount()).toBe(1);
    expect(one.getPage(0).getWidth()).toBeCloseTo(210 * PT_PER_MM, 3);
    expect(one.getPage(0).getHeight()).toBeCloseTo(297 * PT_PER_MM, 3);
    const turned = await PDFDocument.load(await letterPdf(letter, fold(A4_PAPER), { loader, backRotation: 180 }));
    expect(turned.getPageCount()).toBe(2);
  }, 30_000);

  test('an empty letter still makes two pages', async () => {
    const letter = emptyLetter();
    const doc = await PDFDocument.load(await letterPdf(letter, fold(), { loader }));
    expect(doc.getPageCount()).toBe(2);
  });
});

describe('patterns in PDFs', () => {
  test('every pattern renders', async () => {
    const letter = emptyLetter();
    letter.outside.elements = PATTERNS.map((p, i) => ({
      id: p.id,
      kind: 'pattern',
      x: 10,
      y: 10 + i * 25,
      width: 120,
      height: 22,
      rotation: 0,
      pattern: p.id,
      color: '#336699',
      scale: 6,
    }));
    const doc = await PDFDocument.load(await sidePdf(letter, fold(), 'outside', { loader }));
    expect(doc.getPageCount()).toBe(1);
  });
});
