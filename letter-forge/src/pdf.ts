// The letter as a PDF at the paper's true size: page 1 the outside, page 2
// the inside (see `PAGE_ORDER`). It draws the same display list as the SVG
// renderer (render/scene.ts), with the same text layout, art paths and QR
// path, so screen, browser print and PDF agree. pdf-lib and fontkit are
// imported lazily so they stay out of the first paint.
//
// Drawing happens in millimetres with y down: one matrix at the start of each
// page maps that onto PDF points (y up), and every group's matrix is then
// concatenated exactly as SVG applies `transform`. Text and images, which PDF
// draws y-up, get a local flip at their baseline or box.
import type { PDFDocument, PDFFont, PDFImage, PDFName, PDFOperator, PDFPage } from 'pdf-lib';
import type { Asset, Letter, SideId } from './model.ts';
import type { FoldLayout } from './folds/types.ts';
import {
  FONT_FEATURES,
  faceKey,
  loadFontBytes,
  loadFontkit,
  loadLetterMetrics,
  type FaceRef,
  type FontBytesLoader,
} from './fonts.ts';
import type { MetricsProvider } from './layout.ts';
import { mul, parsePath, rotate } from './art.ts';
import { sceneFaces, sceneImages, sideScene, type Prim } from './render/scene.ts';

export const PT_PER_MM = 72 / 25.4;

export type FlipEdge = 'long-edge' | 'short-edge';
export type DuplexSides = 'two-sided-long-edge' | 'two-sided-short-edge';

/**
 * Page 1 is the outside, page 2 the inside.
 *
 * A duplex printer puts page 2 on the back of page 1, oriented so that it
 * reads upright once the sheet is turned over the binding edge
 * (`two-sided-long-edge`: turned like a book page; `-short-edge`: like a
 * notepad). The model stores both sides upright as seen after turning the
 * sheet over the fold's `flip` edge, and turning over an edge is its own
 * inverse, so the two pages register correctly in either order as long as the
 * job asks for `two-sided-<flip>`. No page is rotated.
 *
 * Outside first because printers deliver the first page face down on the
 * output tray in most cases, so the sheet comes out with the inside (the
 * words) facing up and the envelope face below, ready to fold in the
 * template's step order (which starts "with the inside facing up"); for
 * manual duplex it also means the envelope side, whose margins matter most,
 * is printed and checked first.
 */
export const PAGE_ORDER: readonly SideId[] = ['outside', 'inside'];

/** The IPP `sides` value that turns the sheet over the fold's flip edge. */
export function duplexSides(flip: FlipEdge): DuplexSides {
  return flip === 'long-edge' ? 'two-sided-long-edge' : 'two-sided-short-edge';
}

/**
 * How far to turn the back page (page 2) when the queue only offers the
 * other duplex edge: on a portrait sheet, turning over the long edge then
 * rotating half round is the same as turning over the short edge. So a fold
 * that needs one edge can print on a queue that only has the other with the
 * back page rotated 180°.
 */
export function backRotation(flip: FlipEdge, sides: DuplexSides): 0 | 180 {
  return sides === duplexSides(flip) ? 0 : 180;
}

export interface PdfOptions {
  /** Font files (tests read them from disk). */
  loader?: FontBytesLoader;
  /** Already loaded metrics for this letter. */
  metrics?: MetricsProvider;
  /** Turn page 2 half round, for a queue that duplexes on the other edge (see `backRotation`). */
  backRotation?: 0 | 180;
}

/** Both sides: page 1 the outside, page 2 the inside. */
export async function letterPdf(letter: Letter, fold: FoldLayout, options: PdfOptions = {}): Promise<Uint8Array> {
  const back = options.backRotation ?? 0;
  return renderPdf(
    letter,
    fold,
    PAGE_ORDER.map((side, i) => ({ side, rotation: i === 1 ? back : 0 })),
    options,
  );
}

/** One side on its own, for a manual duplex pass. `rotation` turns it half round when the reinsertion needs it. */
export async function sidePdf(
  letter: Letter,
  fold: FoldLayout,
  side: SideId,
  options: Omit<PdfOptions, 'backRotation'> & { rotation?: 0 | 180 } = {},
): Promise<Uint8Array> {
  return renderPdf(letter, fold, [{ side, rotation: options.rotation ?? 0 }], options);
}

type PdfLib = typeof import('pdf-lib');

async function renderPdf(
  letter: Letter,
  fold: FoldLayout,
  pages: { side: SideId; rotation: 0 | 180 }[],
  options: PdfOptions,
): Promise<Uint8Array> {
  const [lib, fontkit] = await Promise.all([import('pdf-lib'), loadFontkit()]);
  const loader = options.loader ?? loadFontBytes;
  const metrics = options.metrics ?? (await loadLetterMetrics(letter, { loader }));
  const scenes = pages.map((p) => sideScene(letter, fold, p.side, metrics));

  const doc = await lib.PDFDocument.create();
  doc.registerFontkit(fontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0]);
  doc.setTitle(letter.title || 'Letter');
  doc.setCreator('Letter Forge');
  doc.setCreationDate(new Date(letter.created || Date.now()));
  doc.setModificationDate(new Date(letter.updated || Date.now()));

  const faces = new Map<string, FaceRef>();
  const images = new Map<string, Asset>();
  for (const scene of scenes) {
    sceneFaces(scene, faces);
    sceneImages(scene, images);
  }
  const fonts = new Map<string, PDFFont>();
  await Promise.all(
    [...faces].map(async ([key, face]) => {
      const bytes = await loader(face, letter.assets);
      // Subset: only the glyphs used are embedded. Ligatures and contextual
      // alternates are off, as in measuring and on screen.
      fonts.set(key, await doc.embedFont(bytes, { subset: true, features: { ...FONT_FEATURES } }));
    }),
  );
  const pictures = new Map<string, PDFImage | null>();
  await Promise.all([...images].map(async ([id, asset]) => pictures.set(id, await embedImage(doc, asset))));

  const { width, height } = letter.paper;
  for (let i = 0; i < pages.length; i++) {
    const page = doc.addPage([width * PT_PER_MM, height * PT_PER_MM]);
    const ctx: Ctx = { lib, page, doc, fonts, pictures, states: new Map() };
    const { pushGraphicsState, popGraphicsState, concatTransformationMatrix } = lib;
    // mm, y down -> points, y up; then an optional half turn about the page centre.
    let base: [number, number, number, number, number, number] = [PT_PER_MM, 0, 0, -PT_PER_MM, 0, height * PT_PER_MM];
    if (pages[i]!.rotation === 180) base = mul(base, rotate(180, width / 2, height / 2));
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...base));
    drawPrims(ctx, scenes[i]!);
    page.pushOperators(popGraphicsState());
  }
  return doc.save();
}

interface Ctx {
  lib: PdfLib;
  doc: PDFDocument;
  page: PDFPage;
  fonts: Map<string, PDFFont>;
  pictures: Map<string, PDFImage | null>;
  /** ExtGState names by opacity pair, per page. */
  states: Map<string, PDFName>;
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** PNG or JPEG by magic bytes (the mime may be stale); other formats are not drawn. */
async function embedImage(doc: PDFDocument, asset: Asset): Promise<PDFImage | null> {
  const bytes = decodeBase64(asset.data);
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
      return await doc.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await doc.embedJpg(bytes);
  } catch (e) {
    console.warn(`Could not embed the picture ${asset.name ?? asset.id}`, e);
  }
  return null;
}

/** "#rrggbb" to 0..1 channels; anything else is black. */
export function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function pathOps(lib: PdfLib, d: string): PDFOperator[] {
  const ops: PDFOperator[] = [];
  for (const s of parsePath(d)) {
    if (s.c === 'M') ops.push(lib.moveTo(s.x, s.y));
    else if (s.c === 'L') ops.push(lib.lineTo(s.x, s.y));
    else if (s.c === 'C') ops.push(lib.appendBezierCurve(s.x1, s.y1, s.x2, s.y2, s.x, s.y));
    else ops.push(lib.closePath());
  }
  return ops;
}

/** An ExtGState for fill (`ca`) and stroke (`CA`) opacity, or null when both are opaque. */
function opacityState(ctx: Ctx, fill: number, stroke: number): PDFOperator | null {
  if (fill >= 1 && stroke >= 1) return null;
  const key = `${fill.toFixed(4)}:${stroke.toFixed(4)}`;
  let name = ctx.states.get(key);
  if (!name) {
    const dict = ctx.doc.context.obj({ Type: 'ExtGState', ca: fill, CA: stroke });
    name = ctx.page.node.newExtGState('GS', ctx.doc.context.register(dict));
    ctx.states.set(key, name);
  }
  return ctx.lib.setGraphicsState(name);
}

function drawPrims(ctx: Ctx, prims: Prim[]): void {
  for (const p of prims) drawPrim(ctx, p);
}

function drawPrim(ctx: Ctx, p: Prim): void {
  const { lib, page } = ctx;
  switch (p.t) {
    case 'group': {
      page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(...p.matrix));
      if (p.clip)
        page.pushOperators(...pathOps(lib, p.clip.d), p.clip.evenOdd ? lib.clipEvenOdd() : lib.clip(), lib.endPath());
      drawPrims(ctx, p.children);
      page.pushOperators(lib.popGraphicsState());
      return;
    }
    case 'path': {
      if (!p.fill && !p.stroke) return;
      const ops: PDFOperator[] = [lib.pushGraphicsState()];
      const gs = opacityState(ctx, p.fill?.opacity ?? 1, p.stroke?.opacity ?? 1);
      if (gs) ops.push(gs);
      if (p.fill) ops.push(lib.setFillingRgbColor(...hexRgb(p.fill.color)));
      if (p.stroke) {
        const s = p.stroke;
        ops.push(
          lib.setStrokingRgbColor(...hexRgb(s.color)),
          lib.setLineWidth(s.width),
          lib.setLineCap(s.cap === 'round' ? lib.LineCapStyle.Round : lib.LineCapStyle.Butt),
          lib.setLineJoin(s.join === 'round' ? lib.LineJoinStyle.Round : lib.LineJoinStyle.Miter),
          lib.setDashPattern(s.dash ?? [], 0),
        );
      }
      ops.push(...pathOps(lib, p.d));
      const N = lib.PDFOperatorNames;
      const paint =
        p.fill && p.stroke
          ? p.evenOdd
            ? N.FillEvenOddAndStroke
            : N.FillNonZeroAndStroke
          : p.fill
            ? p.evenOdd
              ? N.FillEvenOdd
              : N.FillNonZero
            : N.StrokePath;
      ops.push(lib.PDFOperator.of(paint), lib.popGraphicsState());
      page.pushOperators(...ops);
      return;
    }
    case 'text': {
      const font = ctx.fonts.get(faceKey(p.face));
      if (!font) return;
      // Flip back to y up at the baseline so glyphs stand upright.
      page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(1, 0, 0, -1, p.x, p.y));
      page.drawText(p.text, { x: 0, y: 0, size: p.size, font, color: lib.rgb(...hexRgb(p.color)), opacity: p.opacity });
      page.pushOperators(lib.popGraphicsState());
      return;
    }
    case 'image': {
      const image = ctx.pictures.get(p.asset.id);
      if (!image) return;
      // The unit square, y up, onto the image's box, y down.
      page.pushOperators(
        lib.pushGraphicsState(),
        lib.concatTransformationMatrix(p.width, 0, 0, -p.height, p.x, p.y + p.height),
      );
      page.drawImage(image, { x: 0, y: 0, width: 1, height: 1, opacity: p.opacity });
      page.pushOperators(lib.popGraphicsState());
      return;
    }
  }
}
