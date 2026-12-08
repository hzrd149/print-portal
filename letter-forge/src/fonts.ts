// The built-in font registry, user fonts and font metrics. One font file per
// face feeds both the screen (a `FontFace` for the DOM) and the PDF (embedded
// with @pdf-lib/fontkit), and the same bytes give the layout engine its
// metrics, so text lines up identically everywhere.
//
// Files are the Latin subsets from `@fontsource/*` in WOFF (not WOFF2):
// @pdf-lib/fontkit 1.1.1 parses both, but its subsetter writes blank glyphs
// for WOFF2 input, so the PDF would come out empty. WOFF works for both.
//
// Every face gets its own CSS family name with normal weight and style, so the
// browser never synthesizes bold or italic (the PDF could not match that).
// Missing styles map to the nearest face that exists (see `resolveFace`):
// Caveat, Dancing Script and Fredoka have no italic, user fonts have one face.
import { allElements, type Asset, type FontId, type Letter, type RichText } from './model.ts';
import type { FontMetrics, MetricsProvider } from './layout.ts';
import { BLOCK_STYLES, QR_CAPTION_STYLE, STAMP_LABEL_STYLE } from './layout.ts';

export type FontCategory = 'serif' | 'sans' | 'handwriting' | 'script' | 'display';

export interface FontInfo {
  id: string;
  label: string;
  category: FontCategory;
  /** Whether real italic faces exist; otherwise italic text is set upright. */
  italic: boolean;
}

export const FONTS: readonly FontInfo[] = [
  { id: 'lora', label: 'Lora', category: 'serif', italic: true },
  { id: 'inter', label: 'Inter', category: 'sans', italic: true },
  { id: 'caveat', label: 'Caveat', category: 'handwriting', italic: false },
  { id: 'dancing', label: 'Dancing Script', category: 'script', italic: false },
  { id: 'fredoka', label: 'Fredoka', category: 'display', italic: false },
];

export const DEFAULT_FONT = 'lora';

/** A face that exists: what `resolveFace` returns, and what layout runs and the renderers carry. */
export interface FaceRef {
  font: FontId;
  bold: boolean;
  italic: boolean;
}

/**
 * OpenType features turned off in measuring, in the PDF and on screen (CSS
 * `font-variant-ligatures: none`), so one character is one glyph everywhere
 * and pieces of a line can be positioned independently. Kerning stays on: the
 * layout splits lines into pieces at kerned pairs instead (see layout.ts).
 */
export const FONT_FEATURES = { liga: false, clig: false, dlig: false, hlig: false, calt: false } as const;

/** CSS that makes the browser shape text the way the layout measured it. */
export const TEXT_CSS = {
  fontKerning: 'none',
  fontVariantLigatures: 'none',
  fontWeight: 'normal',
  fontStyle: 'normal',
  fontSynthesis: 'none',
  whiteSpace: 'pre',
  // Unhinted advances: at small screen sizes Chrome otherwise rounds glyph
  // advances to pixels and words drift from their measured width.
  textRendering: 'geometricPrecision',
} as const;

const USER = 'user:';

export function userFontId(assetId: string): FontId {
  return USER + assetId;
}

export function userAssetId(font: FontId): string | null {
  return font.startsWith(USER) ? font.slice(USER.length) : null;
}

export function fontInfo(id: FontId): FontInfo | undefined {
  return FONTS.find((f) => f.id === id);
}

/** The face that will actually be used for a font and style. Unknown fonts and missing user fonts fall back to Lora. */
export function resolveFace(font: FontId, bold: boolean, italic: boolean, assets: Record<string, Asset> = {}): FaceRef {
  const user = userAssetId(font);
  if (user !== null) {
    if (assets[user]) return { font, bold: false, italic: false };
    font = DEFAULT_FONT;
  }
  const info = fontInfo(font) ?? fontInfo(DEFAULT_FONT)!;
  return { font: info.id, bold, italic: italic && info.italic };
}

export function faceKey(face: FaceRef): string {
  return `${face.font}:${face.bold ? 700 : 400}:${face.italic ? 'i' : 'n'}`;
}

/** The CSS family name the face is registered under. */
export function faceFamily(face: FaceRef): string {
  const user = userAssetId(face.font);
  if (user !== null) return `LF user ${user}`;
  return `LF ${face.font} ${face.bold ? 700 : 400}${face.italic ? ' italic' : ''}`;
}

/** A CSS `font-family` value for the face (quoted, with a generic fallback while it loads). */
export function faceCss(face: FaceRef): string {
  return `"${faceFamily(face)}", ${fontInfo(face.font)?.category === 'sans' ? 'sans-serif' : 'serif'}`;
}

type Inline = () => Promise<{ default: string }>;

// Dynamic `?inline` imports: Vite inlines each file as a data URL, and nothing
// is decoded until a face is first used. Bun tests never call these (they
// inject a loader that reads node_modules).
const BUILT_IN: Record<string, Inline> = {
  'lora:400:n': () => import('@fontsource/lora/files/lora-latin-400-normal.woff?inline'),
  'lora:700:n': () => import('@fontsource/lora/files/lora-latin-700-normal.woff?inline'),
  'lora:400:i': () => import('@fontsource/lora/files/lora-latin-400-italic.woff?inline'),
  'lora:700:i': () => import('@fontsource/lora/files/lora-latin-700-italic.woff?inline'),
  'inter:400:n': () => import('@fontsource/inter/files/inter-latin-400-normal.woff?inline'),
  'inter:700:n': () => import('@fontsource/inter/files/inter-latin-700-normal.woff?inline'),
  'inter:400:i': () => import('@fontsource/inter/files/inter-latin-400-italic.woff?inline'),
  'inter:700:i': () => import('@fontsource/inter/files/inter-latin-700-italic.woff?inline'),
  'caveat:400:n': () => import('@fontsource/caveat/files/caveat-latin-400-normal.woff?inline'),
  'caveat:700:n': () => import('@fontsource/caveat/files/caveat-latin-700-normal.woff?inline'),
  'dancing:400:n': () => import('@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff?inline'),
  'dancing:700:n': () => import('@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff?inline'),
  'fredoka:400:n': () => import('@fontsource/fredoka/files/fredoka-latin-400-normal.woff?inline'),
  'fredoka:700:n': () => import('@fontsource/fredoka/files/fredoka-latin-700-normal.woff?inline'),
};

/** The node_modules path of a built-in face (`@fontsource/<pkg>/files/<file>`), for tests and tooling. */
export function builtInFile(face: FaceRef): string {
  const pkg = face.font === 'dancing' ? 'dancing-script' : face.font;
  return `@fontsource/${pkg}/files/${pkg}-latin-${face.bold ? 700 : 400}-${face.italic ? 'italic' : 'normal'}.woff`;
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Loads a face's font file. Injectable so tests can read fonts from disk. */
export type FontBytesLoader = (face: FaceRef, assets: Record<string, Asset>) => Promise<Uint8Array>;

const builtInBytes = new Map<string, Promise<Uint8Array>>();

export const loadFontBytes: FontBytesLoader = (face, assets) => {
  const user = userAssetId(face.font);
  if (user !== null) {
    const asset = assets[user];
    if (!asset) return Promise.reject(Error('The letter is missing one of its fonts'));
    return Promise.resolve(decodeBase64(asset.data));
  }
  const key = faceKey(face);
  let bytes = builtInBytes.get(key);
  if (!bytes) {
    const load = BUILT_IN[key];
    if (!load) return Promise.reject(Error(`No font file for ${key}`));
    bytes = load().then((m) => decodeBase64(m.default.slice(m.default.indexOf(',') + 1)));
    builtInBytes.set(key, bytes);
  }
  return bytes;
};

/** What a font file looks like, from its first bytes. */
export function fontFileKind(bytes: Uint8Array): 'ttf' | 'otf' | 'woff' | 'woff2' | 'collection' | null {
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'otf';
  if (tag === 'ttcf') return 'collection';
  if (tag === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'ttf';
  return null;
}

/**
 * Whether a picked font file can be used: TrueType, OpenType or WOFF. WOFF2
 * is refused because the PDF subsetter cannot write it (blank text), and
 * collections because they hold several fonts.
 */
export function usableFontFile(bytes: Uint8Array): boolean {
  const kind = fontFileKind(bytes);
  return kind === 'ttf' || kind === 'otf' || kind === 'woff';
}

// ---------------------------------------------------------------------------
// Which faces a letter needs

function richFaces(text: RichText, font: FontId, assets: Record<string, Asset>, out: Map<string, FaceRef>) {
  for (const block of text) {
    const b = BLOCK_STYLES[block.type];
    // An empty block still sets a line with its base face.
    const runs = block.runs.length ? block.runs : [{ text: '' }];
    for (const run of runs) {
      const face = resolveFace(font, b.bold || !!run.bold, b.italic || !!run.italic, assets);
      out.set(faceKey(face), face);
    }
    const base = resolveFace(font, b.bold, b.italic, assets);
    out.set(faceKey(base), base);
  }
}

/** Every face the letter's text uses: the body, text and address elements, and stamp labels. */
export function letterFaces(letter: Letter): FaceRef[] {
  const out = new Map<string, FaceRef>();
  const { assets } = letter;
  richFaces(letter.body, letter.bodyStyle.font, assets, out);
  for (const e of allElements(letter)) {
    if (e.kind === 'text') richFaces(e.text, e.style.font, assets, out);
    else if (e.kind === 'address') {
      const face = resolveFace(e.style.font, false, false, assets);
      out.set(faceKey(face), face);
    } else if (e.kind === 'qr' && e.caption?.trim()) {
      const face = resolveFace(QR_CAPTION_STYLE.font, false, false, assets);
      out.set(faceKey(face), face);
    } else if (e.kind === 'stamp' && !e.asset) {
      const face = resolveFace(STAMP_LABEL_STYLE.font, false, false, assets);
      out.set(faceKey(face), face);
    }
  }
  return [...out.values()];
}

/** Every built-in face (for font pickers that preview each family). */
export function builtInFaces(): FaceRef[] {
  return Object.keys(BUILT_IN).map((key) => {
    const [font, weight, style] = key.split(':');
    return { font: font!, bold: weight === '700', italic: style === 'i' };
  });
}

// ---------------------------------------------------------------------------
// Metrics through fontkit

type Fontkit = typeof import('@pdf-lib/fontkit');
type FkFont = ReturnType<Fontkit['create']>;

let fontkitPromise: Promise<Fontkit> | undefined;

/** @pdf-lib/fontkit, loaded on first use (about 700 KB of code, kept out of the first paint). */
export function loadFontkit(): Promise<Fontkit> {
  fontkitPromise ??= import('@pdf-lib/fontkit').then((m) => (m as unknown as { default: Fontkit }).default ?? m);
  return fontkitPromise;
}

/** Wrap a parsed font as `FontMetrics`: advances and kerning per code point. */
export function fontkitMetrics(font: FkFont): FontMetrics {
  const cache = new Map<string, { advance: number; kern: number }[]>();
  return {
    unitsPerEm: font.unitsPerEm,
    ascent: font.ascent,
    descent: font.descent,
    underlinePosition: font.underlinePosition || -0.1 * font.unitsPerEm,
    underlineThickness: font.underlineThickness || 0.05 * font.unitsPerEm,
    measure(text) {
      let hit = cache.get(text);
      if (hit) return hit;
      const chars = Array.from(text);
      const run = font.layout(text, { ...FONT_FEATURES });
      if (run.glyphs.length === chars.length) {
        hit = run.glyphs.map((g, i) => ({
          advance: g.advanceWidth,
          kern: run.positions[i]!.xAdvance - g.advanceWidth,
        }));
      } else {
        // A sequence the font composes or decomposes (rare in Latin text):
        // measure each code point alone and drop kerning.
        hit = chars.map((c) => ({ advance: font.layout(c, { ...FONT_FEATURES }).advanceWidth, kern: 0 }));
      }
      if (cache.size > 2000) cache.clear();
      cache.set(text, hit);
      return hit;
    },
  };
}

const metricsCache = new Map<string, Promise<FontMetrics>>();

function metricsKey(face: FaceRef, assets: Record<string, Asset>): string {
  const user = userAssetId(face.font);
  // Asset ids are content hashes, but guard against a replaced asset anyway.
  return user !== null ? `${face.font}:${assets[user]?.data.length ?? 0}` : faceKey(face);
}

/** Parse a face's file with fontkit (cached). */
export async function loadFaceMetrics(
  face: FaceRef,
  assets: Record<string, Asset>,
  loader: FontBytesLoader = loadFontBytes,
): Promise<FontMetrics> {
  const key = metricsKey(face, assets);
  let metrics = metricsCache.get(key);
  if (!metrics) {
    metrics = Promise.all([loadFontkit(), loader(face, assets)]).then(([fk, bytes]) =>
      fontkitMetrics(fk.create(bytes)),
    );
    metricsCache.set(key, metrics);
    metrics.catch(() => metricsCache.delete(key));
  }
  return metrics;
}

/** A `MetricsProvider` over already loaded faces. A face that was not loaded borrows the default font's metrics. */
export function metricsProvider(loaded: Map<string, FontMetrics>, assets: Record<string, Asset>): MetricsProvider {
  return {
    resolve: (font, bold, italic) => resolveFace(font, bold, italic, assets),
    metrics(face) {
      const m = loaded.get(faceKey(face)) ?? loaded.get(faceKey({ font: DEFAULT_FONT, bold: false, italic: false }));
      const any = m ?? loaded.values().next().value;
      if (!any) throw Error('No fonts are loaded');
      return any;
    },
  };
}

/** Load every face the letter needs (plus `extra`) and return a provider for the layout engine. */
export async function loadLetterMetrics(
  letter: Letter,
  options: { loader?: FontBytesLoader; extra?: FaceRef[] } = {},
): Promise<MetricsProvider> {
  const faces = [...letterFaces(letter), ...(options.extra ?? [])];
  const loaded = new Map<string, FontMetrics>();
  await Promise.all(
    faces.map(async (face) => loaded.set(faceKey(face), await loadFaceMetrics(face, letter.assets, options.loader))),
  );
  return metricsProvider(loaded, letter.assets);
}

// ---------------------------------------------------------------------------
// The DOM

const installed = new Map<string, Promise<void>>();

/**
 * Register faces with `document.fonts` so SVG text can use them (built-in
 * faces by default). Fonts are passed as bytes, so no `font-src` URL is
 * involved. Resolves once every face is ready; a face that fails is skipped.
 */
export async function installFontFaces(
  faces: FaceRef[] = builtInFaces(),
  assets: Record<string, Asset> = {},
  loader: FontBytesLoader = loadFontBytes,
): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  await Promise.all(
    faces.map((face) => {
      const family = faceFamily(face);
      const key = metricsKey(face, assets);
      let done = installed.get(key);
      if (!done) {
        done = loader(face, assets)
          .then(async (bytes) => {
            const ff = new FontFace(family, bytes.slice().buffer as ArrayBuffer);
            await ff.load();
            document.fonts.add(ff);
          })
          .catch((e: unknown) => {
            installed.delete(key);
            console.warn(`Could not load the font ${family}`, e);
          });
        installed.set(key, done);
      }
      return done;
    }),
  );
}

/** `fontFace(id, bold, italic)`: the face actually used, its CSS family and a loader for its bytes. */
export function fontFace(
  id: FontId,
  bold: boolean,
  italic: boolean,
  assets: Record<string, Asset> = {},
): { face: FaceRef; family: string; load: () => Promise<Uint8Array> } {
  const face = resolveFace(id, bold, italic, assets);
  return { face, family: faceFamily(face), load: () => loadFontBytes(face, assets) };
}
