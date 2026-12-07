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

type Source = ImageBitmap | HTMLImageElement;
type Canvas = OffscreenCanvas | HTMLCanvasElement;

/** Decode a picture without the network: createImageBitmap, else an <img> on a `blob:` URL (SVG needs the latter). */
async function decode(blob: Blob): Promise<{ source: Source; width: number; height: number; close(): void }> {
  if (typeof createImageBitmap === 'function' && blob.type !== 'image/svg+xml') {
    try {
      const bitmap = await createImageBitmap(blob);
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
  const decoded = await decode(file);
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
