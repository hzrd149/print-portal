// Print options in the batch tray: one set for every document, per-document
// overrides on top, and presets that are fitted to whatever the chosen queue
// supports. The server checks everything again with `checkOptions`.
import {
  MAX_COPIES,
  mediaSize,
  type Choice,
  type PrintCapabilities,
  type PrintOptions,
} from '../../../../napplet/src/print-options';

const CHOICES = ['sides', 'color', 'orientation', 'scaling', 'numberUp'] as const;

/** Fit non-paper settings to this queue; keep the selected stock for validation at send time. */
export function fitOptions(options: PrintOptions, caps: PrintCapabilities | null | undefined): PrintOptions {
  if (!caps) return {};
  const out: PrintOptions = {};
  // Keep requested paper visible, even on an incompatible queue. A different sheet can ruin a card.
  if (options.mediaSize) out.mediaSize = options.mediaSize;
  else if (options.media) out.media = options.media;
  const max = Math.min(caps.copies, MAX_COPIES);
  if (options.copies !== undefined && max > 1) out.copies = Math.min(Math.max(1, Math.trunc(options.copies)), max);
  for (const key of CHOICES) {
    const value = options[key];
    const choice = caps[key] as Choice<string | number>;
    if (value !== undefined && choice.supported.includes(value)) (out as Record<string, unknown>)[key] = value;
  }
  if (options.pages?.trim() && caps.pageRanges) out.pages = options.pages.trim();
  if (options.borderless && caps.borderless) {
    const media = out.media ?? caps.media.default ?? undefined;
    if (out.mediaSize || (media && mediaSize(media))) out.borderless = true;
  }
  return out;
}

/** The settings one document prints with: the batch's, then its own on top. */
export function mergeOptions(batch: PrintOptions, overrides: PrintOptions): PrintOptions {
  const out: PrintOptions = { ...batch, ...overrides };
  if (overrides.mediaSize && !overrides.media) delete out.media;
  if (overrides.media && !overrides.mediaSize) delete out.mediaSize;
  for (const k of Object.keys(out) as (keyof PrintOptions)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** Set or clear one key; `undefined` removes it so the queue (or the batch) decides. */
export function setOption<K extends keyof PrintOptions>(
  options: PrintOptions,
  key: K,
  value: PrintOptions[K] | undefined,
): PrintOptions {
  const out = { ...options };
  if (value === undefined || value === '') delete out[key];
  else out[key] = value;
  return out;
}

/** The overrides that differ from the batch, so "same as everything" stays empty. */
export function diffOptions(batch: PrintOptions, options: PrintOptions): PrintOptions {
  const out: PrintOptions = {};
  for (const k of Object.keys(options) as (keyof PrintOptions)[])
    if (options[k] !== batch[k]) (out as Record<string, unknown>)[k] = options[k];
  return out;
}

/** The paper the note editor should lay out on, from the chosen media. */
export function notePaper(media: string | undefined): 'a4' | 'letter' {
  if (!media) return /^en-(US|CA)|^es-(MX|US)/.test(globalThis.navigator?.language ?? '') ? 'letter' : 'a4';
  return /letter|8\.5x11/i.test(media) ? 'letter' : 'a4';
}
