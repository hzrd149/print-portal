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

/**
 * Where elements live: on a sheet side (`inside`, and `outside` for paper
 * that is hidden once folded, kept from older drafts) or on a face of the
 * folded envelope (`front`, `back`; see envelope.ts), each upright.
 */
export type SurfaceId = SideId | 'front' | 'back';

/** The surfaces the designer edits, in order. */
export type DesignSurface = 'inside' | 'front' | 'back';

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
/**
 * A decoration: built-in art (an id from art.ts), or an SVG the user added
 * (`asset:<asset id>`, an `image/svg+xml` asset holding the sanitized SVG).
 * `color` paints the parts drawn in `currentColor` (all of built-in art);
 * with `tint`, every part is painted in it.
 */
export interface ArtElement extends Base {
  kind: 'art';
  art: string;
  color: string;
  tint?: boolean;
}

/** The prefix of an `ArtElement.art` that names an SVG asset. */
export const ART_ASSET = 'asset:';

/** The asset id an art element draws, or null for built-in art. */
export function artAsset(e: ArtElement): string | null {
  return e.art.startsWith(ART_ASSET) ? e.art.slice(ART_ASSET.length) : null;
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
/** A QR code holding any text (a link, an npub, a note), with an optional caption printed under it. */
export interface QrElement extends Base {
  kind: 'qr';
  data: string;
  color: string;
  background: string | null;
  caption?: string;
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

/**
 * One printed side: its elements, back to front. The paper itself is never
 * printed: its colour is whatever paper is in the printer, so the sheet stays
 * unprinted (white on screen) and no ink is spent on a background.
 */
export interface Side {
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
  /** Sheet-space outside elements; new drafts design the envelope on `front` and `back` instead. */
  outside: Side;
  /** The folded envelope's front and back, in face mm, upright (envelope.ts). */
  front: Side;
  back: Side;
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
    inside: { elements: [] },
    outside: { elements: [] },
    front: { elements: [] },
    back: { elements: [] },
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
  if (e.kind === 'art') {
    const id = artAsset(e);
    return id ? [id] : [];
  }
  const fonts = e.kind === 'text' || e.kind === 'address' ? [e.style.font] : [];
  return fonts.filter((f) => f.startsWith('user:')).map((f) => f.slice(5));
}

/** Every element on every surface. */
export function allElements(letter: Pick<Letter, SurfaceId>): Element[] {
  return [...letter.inside.elements, ...letter.outside.elements, ...letter.front.elements, ...letter.back.elements];
}

/** Ids of the assets the letter's elements and body style refer to, whether or not `letter.assets` holds them. */
export function usedAssetIds(letter: Pick<Letter, SurfaceId | 'bodyStyle'>): Set<string> {
  const used = new Set(allElements(letter).flatMap(elementAssets));
  if (letter.bodyStyle.font.startsWith('user:')) used.add(letter.bodyStyle.font.slice(5));
  return used;
}

/** Drop assets no element, nor the body style, refers to. */
export function pruneAssets(letter: Letter): Letter {
  const used = usedAssetIds(letter);
  const assets = Object.fromEntries(Object.entries(letter.assets).filter(([id]) => used.has(id)));
  return { ...letter, assets };
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Asset ids become storage keys and `user:` font ids. */
export const ASSET_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** The only asset types the napplet makes: pictures are re-encoded to PNG or JPEG, fonts are sniffed. */
export const ASSET_MIMES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/svg+xml',
  'font/ttf',
  'font/otf',
  'font/woff',
];

/** An SVG decoration's asset type: its data is the sanitized SVG text (svg-import.ts), base64 encoded. */
export const SVG_MIME = 'image/svg+xml';

// Caps that keep a crafted draft from exhausting memory or the renderers.
const MAX_ELEMENTS = 1000;
const MAX_BLOCKS = 5000;
const MAX_RUNS = 2000;
const MAX_TEXT = 100_000;
const MAX_LINES = 100;
const MAX_LINE = 1000;
const MAX_SHORT = 200;
const MAX_QR = 4096;
const MAX_CAPTION = 200;
/** Millimetres; far beyond any sheet, but finite. */
const MAX_MM = 10_000;

const ALIGNS: readonly string[] = ['left', 'center', 'right', 'justify'];
const BLOCK_TYPES: readonly string[] = ['p', 'h1', 'h2', 'quote'];
const SHAPES: readonly string[] = ['rect', 'ellipse', 'line', 'heart', 'star'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = MAX_SHORT): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const hex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const hexOrNull = (v: unknown) => v === null || hex(v);
const bool = (v: unknown) => typeof v === 'boolean';

function validRun(v: unknown): boolean {
  return (
    isObj(v) &&
    str(v.text, MAX_TEXT) &&
    optional(v.bold, bool) &&
    optional(v.italic, bool) &&
    optional(v.underline, bool)
  );
}

function validBlock(v: unknown): boolean {
  return (
    isObj(v) &&
    BLOCK_TYPES.includes(v.type as string) &&
    ALIGNS.includes(v.align as string) &&
    Array.isArray(v.runs) &&
    v.runs.length <= MAX_RUNS &&
    v.runs.every(validRun)
  );
}

/** Whether `v` is rich text the renderers and the writing view can take. */
export function validRichText(v: unknown): v is RichText {
  return Array.isArray(v) && v.length <= MAX_BLOCKS && v.every(validBlock);
}

function validFont(v: unknown): boolean {
  if (!str(v)) return false;
  return v.startsWith('user:') ? ASSET_ID.test(v.slice(5)) : /^[a-z0-9-]{1,64}$/i.test(v);
}

/** Whether `v` is a text style: a font id, a finite size and line height, a hex colour. */
export function validTextStyle(v: unknown): v is TextStyle {
  return isObj(v) && validFont(v.font) && num(v.size, 0.1, 1000) && num(v.lineHeight, 0.1, 20) && hex(v.color);
}

function validBase(v: Obj): boolean {
  return (
    str(v.id, 128) &&
    v.id.length > 0 &&
    num(v.x, -MAX_MM, MAX_MM) &&
    num(v.y, -MAX_MM, MAX_MM) &&
    num(v.width, 0, MAX_MM) &&
    num(v.height, 0, MAX_MM) &&
    num(v.rotation, -1e6, 1e6) &&
    optional(v.opacity, (o) => num(o, 0, 1)) &&
    optional(v.locked, bool)
  );
}

const assetId = (v: unknown): v is string => typeof v === 'string' && ASSET_ID.test(v);
const radius = (v: unknown) => optional(v, (r) => num(r, 0, MAX_MM));

/** Whether `v` is an element of a known kind with every field it needs, of the right type and in bounds. */
export function validElement(v: unknown): v is Element {
  if (!isObj(v) || !validBase(v)) return false;
  switch (v.kind) {
    case 'text':
      return validRichText(v.text) && validTextStyle(v.style);
    case 'address':
      return (
        (v.role === 'recipient' || v.role === 'return') &&
        Array.isArray(v.lines) &&
        v.lines.length <= MAX_LINES &&
        v.lines.every((line) => str(line, MAX_LINE)) &&
        validTextStyle(v.style) &&
        ALIGNS.includes(v.align as string)
      );
    case 'image':
      return assetId(v.asset) && (v.fit === 'cover' || v.fit === 'contain') && radius(v.radius);
    case 'stamp':
      return optional(v.asset, assetId) && optional(v.label, (l) => str(l)) && hex(v.color);
    case 'art':
      return (
        str(v.art) &&
        hex(v.color) &&
        optional(v.tint, (t) => typeof t === 'boolean') &&
        (!v.art.startsWith(ART_ASSET) || assetId(v.art.slice(ART_ASSET.length)))
      );
    case 'shape':
      return (
        SHAPES.includes(v.shape as string) &&
        hexOrNull(v.fill) &&
        hexOrNull(v.stroke) &&
        num(v.strokeWidth, 0, 1000) &&
        radius(v.radius)
      );
    case 'pattern':
      return str(v.pattern) && hex(v.color) && num(v.scale, 0.01, 1000);
    case 'qr':
      return str(v.data, MAX_QR) && hex(v.color) && hexOrNull(v.background) && optional(v.caption, (c) => str(c, MAX_CAPTION));
    default:
      return false;
  }
}

function validRef(v: unknown): boolean {
  return (
    isObj(v) &&
    str(v.uri, 4096) &&
    v.uri.startsWith('blossom:') &&
    str(v.key, 256) &&
    /^[0-9a-f]+$/i.test(v.key) &&
    str(v.nonce, 256) &&
    /^[0-9a-f]+$/i.test(v.nonce)
  );
}

/** Whether `v` is an asset the napplet could have made: a plain id, a known type, base64 data as a string. */
export function validAsset(v: unknown): v is Asset {
  return (
    isObj(v) &&
    assetId(v.id) &&
    ASSET_MIMES.includes(v.mime as string) &&
    typeof v.data === 'string' &&
    num(v.width, 0, 100_000) &&
    num(v.height, 0, 100_000) &&
    optional(v.name, (n) => str(n, 1000)) &&
    optional(v.remote, validRef)
  );
}

export interface ParsedLetter {
  letter: Letter;
  /** How many elements were left out because they were invalid. */
  dropped: number;
  /** Ids of assets left out because they were invalid (renderers show a placeholder). */
  droppedAssets: string[];
}

/**
 * Check a stored or imported letter so the renderers and the writing view
 * can trust it. A structurally broken letter (no id, bad paper, damaged body,
 * sides or style; a newer version) throws a readable error; an individual
 * invalid element or asset is left out and counted, so one bad element does
 * not lose the letter.
 */
export function parseLetterReport(value: unknown): ParsedLetter {
  if (!isObj(value)) throw Error('Not a letter');
  const l = value;
  if (l.version !== LETTER_VERSION) throw Error(`Unsupported letter version ${String(l.version)}`);
  if (!str(l.id, 128) || !l.id || !str(l.title, 1000)) throw Error('Letter is missing its id or title');
  if (!num(l.created, -8.64e15, 8.64e15) || !num(l.updated, -8.64e15, 8.64e15)) throw Error('Letter has no dates');
  const p = l.paper;
  if (!isObj(p) || !str(p.id) || !num(p.width, 1, 2000) || !num(p.height, 1, 2000))
    throw Error('Letter has no paper size');
  if (!str(l.fold)) throw Error('Letter has no fold');
  if (!validRichText(l.body)) throw Error('Letter body is damaged');
  if (!validTextStyle(l.bodyStyle)) throw Error('Letter text style is damaged');
  let dropped = 0;
  const sides: Side[] = [];
  // Drafts from before the envelope was designed folded have no faces yet.
  for (const side of [l.inside, l.outside, l.front ?? { elements: [] }, l.back ?? { elements: [] }]) {
    if (!isObj(side) || !Array.isArray(side.elements)) throw Error('Letter side is damaged');
    if (side.elements.length > MAX_ELEMENTS) throw Error('Letter has too many elements');
    const elements = side.elements.filter(validElement);
    dropped += side.elements.length - elements.length;
    // Older drafts carried a paper colour; it is dropped, the paper is never printed.
    sides.push({ elements });
  }
  if (!isObj(l.assets)) throw Error('Letter assets are damaged');
  const assets: Record<string, Asset> = {};
  const droppedAssets: string[] = [];
  for (const [id, asset] of Object.entries(l.assets)) {
    if (validAsset(asset) && asset.id === id) assets[id] = asset;
    else droppedAssets.push(id);
  }
  const letter = { ...(l as unknown as Letter), inside: sides[0], outside: sides[1], front: sides[2], back: sides[3], assets };
  return { letter, dropped, droppedAssets };
}

/** `parseLetterReport` without the count. */
export function parseLetter(value: unknown): Letter {
  return parseLetterReport(value).letter;
}
