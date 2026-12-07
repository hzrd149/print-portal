// The letter document. Pure and serializable: drafts store it as JSON in
// NAP-STORAGE, and the canvas, the browser print view and the PDF all render
// from it. No `@napplet/sdk` imports.
//
// Units: lengths are millimetres on the sheet, font sizes are points. The
// origin is the top-left corner of a side as you look at it, y grows down.
// Both sides are described upright as printed: the outside is the back of
// the inside, turned over the fold template's `flip` edge.

export const LETTER_VERSION = 1;

export type SideId = 'inside' | 'outside';

/** A paper size, always portrait (`width <= height`). */
export interface Paper {
  /** An IPP media keyword (`na_letter_8.5x11in`), or `custom`. */
  id: string;
  width: number;
  height: number;
}

export const LETTER_PAPER: Paper = { id: 'na_letter_8.5x11in', width: 215.9, height: 279.4 };
export const A4_PAPER: Paper = { id: 'iso_a4_210x297mm', width: 210, height: 297 };

/** A point on a side, in millimetres. */
export interface Point {
  x: number;
  y: number;
}

/** An element's box. `rotation` is degrees clockwise about the box centre. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** A font: a built-in family id (see fonts.ts) or `user:<asset id>` for a font the user added. */
export type FontId = string;

export type Align = 'left' | 'center' | 'right' | 'justify';

/** One styled stretch of text. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type BlockType = 'p' | 'h1' | 'h2' | 'quote';

/** A paragraph. Runs never contain line breaks; a new block is a new paragraph. */
export interface Block {
  type: BlockType;
  align: Align;
  runs: Run[];
}

/** Text with paragraphs and inline styles. */
export type RichText = Block[];

export interface TextStyle {
  font: FontId;
  /** Points. */
  size: number;
  /** Multiple of the font size. */
  lineHeight: number;
  /** CSS hex `#rrggbb`. */
  color: string;
}

interface Base extends Box {
  id: string;
  /** 0..1, default 1. */
  opacity?: number;
  locked?: boolean;
}

/** A free text box. */
export interface TextElement extends Base {
  kind: 'text';
  text: RichText;
  style: TextStyle;
}

/** A recipient or return address block, one line per entry. */
export interface AddressElement extends Base {
  kind: 'address';
  role: 'recipient' | 'return';
  lines: string[];
  style: TextStyle;
  align: Align;
}

/** A picture from the letter's assets. */
export interface ImageElement extends Base {
  kind: 'image';
  asset: string;
  fit: 'cover' | 'contain';
  /** Corner radius in mm; half the shorter side makes a circle. */
  radius?: number;
}

/** A postage stamp spot: a dashed frame with a label, or a picture in a perforated frame. */
export interface StampElement extends Base {
  kind: 'stamp';
  asset?: string;
  label?: string;
  color: string;
}

/** A built-in piece of decorative art (stickers, wax seals, flourishes): see art.ts. */
export interface ArtElement extends Base {
  kind: 'art';
  art: string;
  color: string;
}

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'heart' | 'star';

export interface ShapeElement extends Base {
  kind: 'shape';
  shape: ShapeKind;
  fill: string | null;
  stroke: string | null;
  /** Millimetres. */
  strokeWidth: number;
  /** Rect corner radius, mm. */
  radius?: number;
}

/** A repeating pattern or frame filling its box: see art.ts. */
export interface PatternElement extends Base {
  kind: 'pattern';
  pattern: string;
  color: string;
  /** Pattern tile size in mm. */
  scale: number;
}

/** A QR code, such as an npub or a `nostr:` link. */
export interface QrElement extends Base {
  kind: 'qr';
  data: string;
  color: string;
  background: string | null;
}

export type Element =
  TextElement | AddressElement | ImageElement | StampElement | ArtElement | ShapeElement | PatternElement | QrElement;

export type ElementKind = Element['kind'];

/** A picture or font the letter carries, base64 encoded. Pictures are stored downscaled. */
export interface Asset {
  id: string;
  mime: string;
  /** Base64 bytes. */
  data: string;
  /** Pixel size for pictures, 0 for fonts. */
  width: number;
  height: number;
  /** A font's family name or a picture's file name, for display only. */
  name?: string;
  /**
   * Where the bytes are kept off the device: NAP-STORAGE holds only ~512 KiB
   * per napplet, so pictures and fonts are uploaded encrypted (AES-256-GCM, as
   * `encryptDocument` in `@print-portal/client/blob`) through NAP-UPLOAD and
   * read back through NAP-RESOURCE. Drafts store this reference and drop
   * `data`; a loaded letter always has `data` filled in, so renderers never
   * see the difference.
   */
  remote?: AssetRef;
}

export interface AssetRef {
  /** A BUD-10 `blossom:` URI of the ciphertext. */
  uri: string;
  /** Hex AES-256-GCM key and nonce. */
  key: string;
  nonce: string;
}

/** One printed side: a paper colour and elements, back to front. */
export interface Side {
  background: string;
  elements: Element[];
}

export interface Letter {
  version: typeof LETTER_VERSION;
  id: string;
  title: string;
  /** Unix ms. */
  created: number;
  updated: number;
  paper: Paper;
  /** A fold template id from folds/. */
  fold: string;
  /** The letter's words, flowed through the template's inside text regions. */
  body: RichText;
  bodyStyle: TextStyle;
  inside: Side;
  outside: Side;
  assets: Record<string, Asset>;
}

export const DEFAULT_BODY_STYLE: TextStyle = { font: 'lora', size: 11, lineHeight: 1.45, color: '#1f2328' };

export function newId(): string {
  return crypto.randomUUID();
}

export function emptyLetter(paper: Paper = LETTER_PAPER, fold = 'trifold-tuck', now = Date.now()): Letter {
  return {
    version: LETTER_VERSION,
    id: newId(),
    title: 'Untitled letter',
    created: now,
    updated: now,
    paper,
    fold,
    body: [{ type: 'p', align: 'left', runs: [{ text: '' }] }],
    bodyStyle: { ...DEFAULT_BODY_STYLE },
    inside: { background: '#ffffff', elements: [] },
    outside: { background: '#ffffff', elements: [] },
    assets: {},
  };
}

/** The plain text of rich text, paragraphs separated by newlines. */
export function plainText(text: RichText): string {
  return text.map((b) => b.runs.map((r) => r.text).join('')).join('\n');
}

/** Rich text from plain text, one paragraph per line. */
export function richText(text: string, align: Align = 'left'): RichText {
  return text.split('\n').map((line) => ({ type: 'p', align, runs: [{ text: line }] }));
}

/** Asset ids an element refers to. */
export function elementAssets(e: Element): string[] {
  if (e.kind === 'image') return [e.asset];
  if (e.kind === 'stamp' && e.asset) return [e.asset];
  const fonts = e.kind === 'text' || e.kind === 'address' ? [e.style.font] : [];
  return fonts.filter((f) => f.startsWith('user:')).map((f) => f.slice(5));
}

/** Drop assets no element, nor the body style, refers to. */
export function pruneAssets(letter: Letter): Letter {
  const used = new Set([...letter.inside.elements, ...letter.outside.elements].flatMap(elementAssets));
  if (letter.bodyStyle.font.startsWith('user:')) used.add(letter.bodyStyle.font.slice(5));
  const assets = Object.fromEntries(Object.entries(letter.assets).filter(([id]) => used.has(id)));
  return { ...letter, assets };
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Check a stored or imported letter enough that the renderers cannot crash on
 * it: returns the letter or throws a readable error. Newer versions are refused.
 */
export function parseLetter(value: unknown): Letter {
  const l = value as Letter;
  if (!l || typeof l !== 'object') throw Error('Not a letter');
  if (l.version !== LETTER_VERSION) throw Error(`Unsupported letter version ${String(l.version)}`);
  if (typeof l.id !== 'string' || typeof l.title !== 'string') throw Error('Letter is missing its id or title');
  const p = l.paper;
  if (!p || !(p.width > 0) || !(p.height > 0)) throw Error('Letter has no paper size');
  if (typeof l.fold !== 'string') throw Error('Letter has no fold');
  if (!Array.isArray(l.body)) throw Error('Letter has no body');
  for (const side of [l.inside, l.outside]) {
    if (!side || !Array.isArray(side.elements) || !HEX.test(side.background)) throw Error('Letter side is damaged');
  }
  if (!l.assets || typeof l.assets !== 'object') throw Error('Letter assets are damaged');
  return l;
}
