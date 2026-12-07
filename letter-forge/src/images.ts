// Pictures and fonts the user adds become `Asset`s. Pictures are decoded
// locally (createImageBitmap, or an <img> on a `blob:` URL; never fetch),
// downscaled and re-encoded so drafts fit the shell's small storage quota
// (Kehto gives each napplet 512 KiB in all, see storage.ts). Asset ids are
// the SHA-256 of the stored bytes, so storage dedupes them across drafts.
import { runtimeHasDomain } from './domain-availability.ts';
import type { Asset } from './model.ts';

/** Longest side, in pixels, per kind of picture. */
export const IMAGE_SIDES = { picture: 1600, stamp: 600, avatar: 400 } as const;

export interface ImageOptions {
  /** Longest side in pixels; 1600 by default (see `IMAGE_SIDES`). */
  maxSide?: number;
  /** JPEG quality, 0.85 by default. */
  quality?: number;
  /**
   * Encoded size the picture should fit in; quality, then size, is lowered
   * until it does (never below a quarter of `maxSide`). 200 KiB by default.
   */
  maxBytes?: number;
}

/** Font files larger than this are refused. */
export const MAX_FONT_BYTES = 2 * 1024 * 1024;
/** The cap when the font must be stored inline in NAP-STORAGE (about 512 KiB in all on Kehto). */
export const MAX_INLINE_FONT_BYTES = 300 * 1024;

/**
 * Whether asset bytes can be kept off the device (encrypted, through
 * NAP-UPLOAD, read back through NAP-RESOURCE); see storage.ts.
 */
export function canOffloadAssets(): boolean {
  return typeof window !== 'undefined' && runtimeHasDomain('upload') && runtimeHasDomain('resource');
}

/** The largest font file to accept: 2 MiB when it will be uploaded, 1 MiB when stored inline. */
export function fontLimit(offload = canOffloadAssets()): number {
  return offload ? MAX_FONT_BYTES : MAX_INLINE_FONT_BYTES;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(data: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}

/** An asset as a `data:` URL, for <img>, CSS `@font-face` and canvas use. */
export function assetDataUrl(asset: Asset): string {
  return `data:${asset.mime};base64,${asset.data}`;
}

/** The pixel size an image of `width` × `height` gets when its longer side is capped at `maxSide`. */
export function fitSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Picture files larger than this are refused before decoding: a huge file can exhaust the frame's memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/** Pictures with more pixels than this (as their header says) are refused too. */
export const MAX_IMAGE_PIXELS = 120_000_000;
/** How much of a file is read to find its pixel size. */
const HEADER_BYTES = 256 * 1024;

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** The EXIF orientation in a JPEG APP1 segment body (after `Exif\0\0`), 1 when absent or unreadable. */
function exifOrientation(b: Uint8Array, start: number, end: number): number {
  const tiff = start;
  if (end - tiff < 8) return 1;
  const le = ascii(b, tiff, 2) === 'II';
  const u16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const u32 = (i: number) => (le ? (u16le(b, i) | (u16le(b, i + 2) << 16)) >>> 0 : u32be(b, i));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return 1;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > end) break;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return 1;
}

/**
 * The pixel size a picture's first bytes announce (PNG, JPEG, GIF, WebP), as
 * displayed (a JPEG's EXIF orientation may swap the sides), or null.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length >= 24 && u32be(b, 0) === 0x89504e47 && ascii(b, 12, 4) === 'IHDR')
    return { width: u32be(b, 16), height: u32be(b, 20) };
  if (b.length >= 10 && ascii(b, 0, 4) === 'GIF8') return { width: u16le(b, 6), height: u16le(b, 8) };
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8 ') return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (chunk === 'VP8L')
      return {
        width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
        height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
      };
    if (chunk === 'VP8X') return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let orientation = 1;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const length = u16be(b, i + 2);
      if (marker === 0xe1 && ascii(b, i + 4, 6) === 'Exif\0\0')
        orientation = exifOrientation(b, i + 10, Math.min(b.length, i + 2 + length));
      // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = u16be(b, i + 5);
        const width = u16be(b, i + 7);
        return orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
      }
      i += 2 + length;
    }
  }
  return null;
}

type Source = ImageBitmap | HTMLImageElement;
type Canvas = OffscreenCanvas | HTMLCanvasElement;

/**
 * Decode a picture without the network: createImageBitmap, else an <img> on a
 * `blob:` URL (SVG needs the latter). With `longSide`, createImageBitmap
 * scales while decoding, so a large photo never sits in memory at full size;
 * only that one side is given, so the aspect ratio holds whatever the
 * orientation.
 */
async function decode(
  blob: Blob,
  longSide?: { side: 'width' | 'height'; px: number },
): Promise<{ source: Source; width: number; height: number; close(): void }> {
  if (typeof createImageBitmap === 'function' && blob.type !== 'image/svg+xml') {
    try {
      const bitmap = longSide
        ? await createImageBitmap(
            blob,
            longSide.side === 'width'
              ? { resizeWidth: longSide.px, resizeQuality: 'high' }
              : { resizeHeight: longSide.px, resizeQuality: 'high' },
          )
        : await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall back to <img>, which decodes a few more formats in some browsers.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    // An SVG without intrinsic size reports 0; give it a usable one.
    const width = img.naturalWidth || 1000;
    const height = img.naturalHeight || 1000;
    return { source: img, width, height, close: () => undefined };
  } catch {
    throw Error('That picture could not be read; choose a JPEG, PNG, WebP or GIF');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function makeCanvas(width: number, height: number): Canvas {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function draw(source: Source, width: number, height: number) {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw Error('This browser cannot process pictures');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  return { canvas, ctx };
}

/** Whether any pixel is not fully opaque. */
function hasTransparency(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number) {
  const { data } = ctx.getImageData(0, 0, w, h);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

async function encode(canvas: Canvas, mime: string, quality: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: mime, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('That picture could not be encoded'))), mime, quality),
  );
}

/** Formats that may carry an alpha channel; JPEGs never do, so they skip the pixel scan. */
const ALPHA_TYPES = /^image\/(png|webp|gif|avif|svg\+xml|apng)$/;

/**
 * Turn a picked picture into an asset: downscaled to `maxSide`, JPEG unless
 * it has transparency (then PNG), shrunk further until it fits `maxBytes`.
 */
export async function imageAsset(file: Blob, options: ImageOptions = {}): Promise<Asset> {
  const { maxSide = IMAGE_SIDES.picture, quality = 0.85, maxBytes = 200 * 1024 } = options;
  if (!file.size) throw Error('That file is empty');
  if (file.size > MAX_IMAGE_BYTES)
    throw Error(`That picture is too large; choose one under ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
  const header = imageSize(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));
  if (header && header.width * header.height > MAX_IMAGE_PIXELS)
    throw Error('That picture has too many pixels; choose a smaller one');
  // Scale while decoding when the picture is larger than it will be stored.
  const longSide =
    header && Math.max(header.width, header.height) > maxSide
      ? ({ side: header.width >= header.height ? 'width' : 'height', px: maxSide } as const)
      : undefined;
  const decoded = await decode(file, longSide);
  try {
    let size = fitSize(decoded.width, decoded.height, maxSide);
    let drawn = draw(decoded.source, size.width, size.height);
    const alpha = ALPHA_TYPES.test(file.type) && hasTransparency(drawn.ctx, size.width, size.height);
    const mime = alpha ? 'image/png' : 'image/jpeg';
    let q = quality;
    let blob = await encode(drawn.canvas, mime, q);
    const floor = maxSide / 4;
    // Lower the JPEG quality a little first, then the pixel size, until it fits.
    while (blob.size > maxBytes) {
      if (mime === 'image/jpeg' && q > 0.6) q = Math.round((q - 0.1) * 100) / 100;
      else {
        const side = Math.max(size.width, size.height) * 0.8;
        if (side < floor) break;
        size = fitSize(decoded.width, decoded.height, side);
        drawn = draw(decoded.source, size.width, size.height);
      }
      blob = await encode(drawn.canvas, mime, q);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const name = 'name' in file && typeof file.name === 'string' && file.name ? file.name : undefined;
    return {
      id: await sha256Hex(bytes),
      mime,
      data: toBase64(bytes),
      width: size.width,
      height: size.height,
      ...(name ? { name } : {}),
    };
  } finally {
    decoded.close();
  }
}

/** The font format a file's first bytes announce, or null. TrueType collections are not accepted. */
export function sniffFont(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length < 4) return null;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (tag === '\x00\x01\x00\x00' || tag === 'true') return { mime: 'font/ttf', ext: 'ttf' };
  if (tag === 'OTTO') return { mime: 'font/otf', ext: 'otf' };
  if (tag === 'wOFF') return { mime: 'font/woff', ext: 'woff' };
  return null;
}

/** A user font file as an asset, checked by its bytes (not its name) and size (`fontLimit()` by default). */
export async function fontAsset(file: Blob, maxBytes = fontLimit()): Promise<Asset> {
  if (!file.size) throw Error('That file is empty');
  if (file.size > maxBytes) throw Error(`Fonts up to ${Math.round(maxBytes / 1024)} KiB can be added`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = sniffFont(bytes);
  if (!format) throw Error('That is not a font file; choose a TTF, OTF or WOFF file (WOFF2 prints blank)');
  const fileName = 'name' in file && typeof file.name === 'string' ? file.name : '';
  const name = fileName.replace(/\.[^.]*$/, '').trim() || 'My font';
  return { id: await sha256Hex(bytes), mime: format.mime, data: toBase64(bytes), width: 0, height: 0, name };
}
