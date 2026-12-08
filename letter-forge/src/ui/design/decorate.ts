// Adding SVG files as decorations: kept in the collection for other letters,
// and placed on the letter being designed.
import type { Point } from '../../model.ts';
import { decorationAsset, decorationElement } from '../../decorations.ts';
import type { Design } from './context.tsx';
import type { Decorations } from './library.ts';

export const isSvgFile = (f: File) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);

/** Keep each SVG in the collection and put it on the letter; reports files that could not be read. */
export async function addSvgDecorations(files: File[], decorations: Decorations, design: Design, at?: Point) {
  try {
    const { added, errors } = await decorations.add(files);
    added.forEach((d, i) => {
      const point = at ? { x: at.x + i * 6, y: at.y + i * 6 } : undefined;
      design.add({ ...decorationElement(d), asset: decorationAsset(d) }, { at: point });
    });
    if (errors.length) design.notify(errors.join('; '));
  } catch (e) {
    design.notify(e instanceof Error ? e.message : String(e));
  }
}
