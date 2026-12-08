// A draft's small preview for the drafts list: one side rendered with
// `SideSvg`, serialized, drawn as an image onto a ~120 px canvas and kept as a
// JPEG data URL under `MAX_THUMBNAIL_CHARS`. Fonts registered with the
// document do not reach an SVG drawn as an image, so text falls back to a
// generic face: close enough at this size.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createElement } from 'react';
import type { FoldLayout } from '../folds/types.ts';
import type { MetricsProvider } from '../layout.ts';
import type { Letter, SideId } from '../model.ts';
import { SideSvg } from '../render/SideSvg.tsx';
import { MAX_THUMBNAIL_CHARS } from '../storage.ts';

const WIDTH = 120;

/** The side that says most about the letter: the outside once it is decorated, else the words. */
export function thumbnailSide(letter: Letter): SideId {
  return letter.front.elements.length || letter.back.elements.length || letter.outside.elements.length
    ? 'outside'
    : 'inside';
}

function serialize(letter: Letter, fold: FoldLayout, side: SideId, metrics: MetricsProvider | null): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(SideSvg, { letter, side, fold, metrics })));
    const svg = host.querySelector('svg');
    if (!svg) throw Error('Nothing rendered');
    svg.setAttribute('width', String(WIDTH));
    svg.setAttribute('height', String(Math.round((WIDTH * letter.paper.height) / letter.paper.width)));
    return new XMLSerializer().serializeToString(svg);
  } finally {
    root.unmount();
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(Error('Thumbnail timed out')), 4000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(Error('Thumbnail did not render'));
    };
    img.src = src;
  });
}

/** A JPEG data URL of one side, or undefined when the browser cannot make one (the list then shows a plain card). */
export async function letterThumbnail(
  letter: Letter,
  fold: FoldLayout,
  metrics: MetricsProvider | null,
): Promise<string | undefined> {
  try {
    const svg = serialize(letter, fold, thumbnailSide(letter), metrics);
    const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = Math.round((WIDTH * letter.paper.height) / letter.paper.width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.72, 0.55, 0.4]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= MAX_THUMBNAIL_CHARS) return url;
    }
    return undefined;
  } catch {
    return undefined;
  }
}
