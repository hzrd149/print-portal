// What the design panels share besides the editor store: the fold layout, the
// surface being designed (the inside, or a face of the folded envelope), the
// loaded font metrics and the actions that add elements (with their pictures
// and fonts).
import { createContext, use } from 'react';
import { createElement, addElements, setHeightKeepTop, type ElementSpec } from '../../edit.ts';
import type { FoldLayout } from '../../folds/types.ts';
import { imageAsset, fontAsset, IMAGE_SIDES } from '../../images.ts';
import {
  layoutAddress,
  layoutCaption,
  layoutTextElement,
  MM_PER_PT,
  QR_CAPTION_STYLE,
  type MetricsProvider,
} from '../../layout.ts';
import type { Asset, Element, Letter, Point } from '../../model.ts';
import { offloadAsset } from '../../storage.ts';
import type { Surface } from '../../surface.ts';
import type { Editor } from '../store.tsx';

export interface Design {
  layout: FoldLayout;
  /** What is being designed: its size, panels, lines and no-print zones. */
  surface: Surface;
  metrics: MetricsProvider | null;
  /** Show a one-line message in the status strip. */
  notify(message: string): void;
  /** Add an element from a palette spec to the surface; returns it. */
  add(spec: ElementSpec, options?: { at?: Point }): Element;
  /** Add ready-made elements and their assets to the surface, selecting them. */
  addMany(elements: Element[], assets?: Asset[]): void;
  /** Decode picture files and add them (as pictures, stamps or round avatars). */
  addPictures(files: File[], options?: { at?: Point; as?: 'picture' | 'stamp' | 'avatar' }): Promise<void>;
  /** Add a font file to the letter; returns the asset or null when refused. */
  addFont(file: File): Promise<Asset | null>;
  /** Decode a picture into an asset (not yet in the letter), or null with a message shown. */
  decodePicture(file: File, as?: 'picture' | 'stamp' | 'avatar'): Promise<Asset | null>;
  /** Start uploading an asset just put in the letter (pictures, fonts). */
  keep(asset: Asset): void;
}

export const DesignContext = createContext<Design | null>(null);

export function useDesign(): Design {
  const d = use(DesignContext);
  if (!d) throw Error('useDesign needs a DesignContext');
  return d;
}

/**
 * Grow or shrink a text or address box's height to its laid-out text, and a
 * QR code's to its square plus caption, keeping the top edge.
 */
export function fitText<T extends Element>(e: T, metrics: MetricsProvider | null): T {
  if (metrics && e.kind === 'qr') {
    const caption = e.caption?.trim();
    const extra = caption ? 1 + layoutCaption(caption, QR_CAPTION_STYLE, e.width, metrics).height : 0;
    const height = Math.round((e.width + extra) * 100) / 100;
    return Math.abs(height - e.height) < 0.05 ? e : { ...e, ...setHeightKeepTop(e, height) };
  }
  if (!metrics || (e.kind !== 'text' && e.kind !== 'address')) return e;
  const laid = e.kind === 'text' ? layoutTextElement(e, metrics) : layoutAddress(e, metrics);
  const line = e.style.size * MM_PER_PT * e.style.lineHeight;
  const height = Math.round(Math.max(laid.height, line) * 100) / 100;
  if (Math.abs(height - e.height) < 0.05) return e;
  return { ...e, ...setHeightKeepTop(e, height) };
}

/** Upload a new asset in the background and keep its remote reference once it is stored. */
function offload(editor: Editor, asset: Asset) {
  offloadAsset(asset)
    .then((stored) => {
      if (!stored.remote) return;
      editor.patchAll((l: Letter) => {
        const current = l.assets[asset.id];
        if (!current || current.remote) return l;
        return { ...l, assets: { ...l.assets, [asset.id]: { ...current, remote: stored.remote } } };
      });
    })
    .catch((e: unknown) => console.warn('Could not upload the asset; it stays in the draft', e));
}

/** Build the design actions for the current editor state. */
export function makeDesign(
  editor: Editor,
  layout: FoldLayout,
  surface: Surface,
  metrics: MetricsProvider | null,
  notify: (message: string) => void,
): Design {
  const addMany: Design['addMany'] = (elements, assets = []) => {
    editor.update((l) => addElements(l, surface.id, elements, assets));
    for (const a of assets) offload(editor, a);
    editor.select(elements.map((e) => e.id));
  };
  const add: Design['add'] = (spec, options = {}) => {
    const created = createElement(spec, { letter: editor.letter, surface, at: options.at });
    const element = fitText(created, metrics);
    const assets = (spec.kind === 'image' || spec.kind === 'stamp' || spec.kind === 'art') && spec.asset ? [spec.asset] : [];
    addMany([element], assets);
    return element;
  };
  return {
    layout,
    surface,
    metrics,
    notify,
    add,
    addMany,
    async addPictures(files, options = {}) {
      const as = options.as ?? 'picture';
      const pictures = files.filter((f) => f.type.startsWith('image/') || !f.type);
      if (!pictures.length) {
        notify('Drop a picture (JPEG, PNG, WebP or GIF)');
        return;
      }
      for (const [i, file] of pictures.entries()) {
        try {
          const asset = await imageAsset(file, { maxSide: IMAGE_SIDES[as] });
          const at = options.at ? { x: options.at.x + i * 6, y: options.at.y + i * 6 } : undefined;
          if (as === 'stamp') add({ kind: 'stamp', asset }, { at });
          else add({ kind: 'image', asset, circle: as === 'avatar' }, { at });
        } catch (e) {
          notify(`Could not open ${file.name || 'that picture'}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    },
    async decodePicture(file, as = 'picture') {
      try {
        return await imageAsset(file, { maxSide: IMAGE_SIDES[as] });
      } catch (e) {
        notify(`Could not open ${file.name || 'that picture'}: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    },
    keep(asset) {
      offload(editor, asset);
    },
    async addFont(file) {
      try {
        const asset = await fontAsset(file);
        editor.update((l) => ({ ...l, assets: { ...l.assets, [asset.id]: asset } }));
        offload(editor, asset);
        notify(`Added the font ${asset.name ?? ''}`.trim());
        return asset;
      } catch (e) {
        notify(e instanceof Error ? e.message : String(e));
        return null;
      }
    },
  };
}
