// The fold templates. Pure.
import type { Letter, Paper } from '../model.ts';
import { diagonalLock } from './diagonal-lock.ts';
import { trifoldTuck } from './trifold-tuck.ts';
import type { FoldLayout, FoldTemplate } from './types.ts';

export const FOLDS: FoldTemplate[] = [trifoldTuck, diagonalLock];

export const DEFAULT_FOLD = trifoldTuck.id;

/** A template by id, or the tucked envelope for an unknown one (an old or damaged draft). */
export function foldById(id: string): FoldTemplate {
  return FOLDS.find((f) => f.id === id) ?? trifoldTuck;
}

const cache = new Map<string, FoldLayout>();

/**
 * The layout of a letter's fold (or a fold id) on its paper. Layouts are
 * computed once per template and paper size: callers may compare them by
 * identity, and must not change them.
 */
export function layoutFor(letter: Letter): FoldLayout;
export function layoutFor(paper: Paper, foldId: string): FoldLayout;
export function layoutFor(source: Letter | Paper, foldId?: string): FoldLayout {
  const paper = 'paper' in source ? source.paper : source;
  const fold = foldById('paper' in source ? source.fold : (foldId ?? DEFAULT_FOLD));
  const key = `${fold.id}:${paper.id}:${paper.width}x${paper.height}`;
  let layout = cache.get(key);
  if (!layout) {
    layout = fold.layout(paper);
    cache.set(key, layout);
  }
  return layout;
}

export type * from './types.ts';
export { TURN_OVER } from './types.ts';
