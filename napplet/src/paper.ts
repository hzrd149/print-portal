import {
  checkOptions,
  mediaSize,
  type MediaDimensions,
  type PrintCapabilities,
  type PrintOptions,
} from '@print-portal/client/print-options';

export const SLIP: MediaDimensions = { x: 7620, y: 21590 };
export const STANDARD_PAPERS = ['iso_a4_210x297mm', 'na_letter_8.5x11in'];
export type Paper = Pick<PrintOptions, 'media' | 'mediaSize'>;

export function withPaper(options: PrintOptions, paper: Paper): PrintOptions {
  const next = { ...options };
  delete next.media;
  delete next.mediaSize;
  return { ...next, ...paper };
}

export function paperError(paper: Paper, caps: PrintCapabilities) {
  try {
    checkOptions({ media: paper.media, mediaSize: paper.mediaSize }, caps);
    return '';
  } catch (error) {
    const message = (error as Error).message;
    if (!paper.mediaSize || !caps.mediaSizes?.length) return message;
    const interval = ([min, max]: [number, number]) => (min === max ? String(min / 100) : `${min / 100}–${max / 100}`);
    const pairs = caps.mediaSizes.map((range) => `${interval(range.x)} × ${interval(range.y)} mm`);
    return `${message}. Supported width × height: ${pairs.join('; ')}.`;
  }
}

export function initialPaper(caps: PrintCapabilities | null, current: Paper): Paper {
  if (current.mediaSize || current.media)
    return current.mediaSize ? { mediaSize: current.mediaSize } : { media: current.media };
  const named = caps?.media.default ?? caps?.media.supported.find((m) => mediaSize(m));
  if (named) return { media: named };
  const range = caps?.mediaSizes?.[0];
  if (caps && range)
    return { mediaSize: !paperError({ mediaSize: SLIP }, caps) ? SLIP : { x: range.x[0], y: range.y[0] } };
  return { media: STANDARD_PAPERS[0] };
}

export function layoutPaper(paper: Paper) {
  const dimensions = paper.mediaSize ?? (paper.media && mediaSize(paper.media));
  if (!dimensions) throw Error('Select paper with known width and height.');
  return dimensions;
}
