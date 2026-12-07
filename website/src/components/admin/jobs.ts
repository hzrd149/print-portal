// Jobs as the admin tools return them, and their stored settings as rows.
import {
  COLOR_LABELS,
  ORIENTATION_LABELS,
  SCALING_LABELS,
  SIDES_LABELS,
  mediaLabel,
  type PrintOptions,
} from '../../../../napplet/src/print-options';
import type { Job } from '../../../../napplet/src/protocol';

/** A job as the admin tools return it (with the CUPS job id). */
export type AdminJob = Job & { cups_id?: number | null };

/** The job's stored settings as label/value rows; [] for queue defaults or unreadable JSON. */
export function jobOptionRows(options: string): [string, string][] {
  let parsed: PrintOptions;
  try {
    const json: unknown = JSON.parse(options || '{}');
    if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
    parsed = json as PrintOptions;
  } catch {
    return [];
  }
  const rows: [string, string][] = [];
  const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
  const add = (label: string, value: string | undefined) => value && rows.push([label, value.slice(0, 80)]);
  add('Copies', str(parsed.copies));
  add('Pages', str(parsed.pages));
  add('Paper', typeof parsed.media === 'string' ? mediaLabel(parsed.media) : undefined);
  add('Sides', typeof parsed.sides === 'string' ? (SIDES_LABELS[parsed.sides] ?? parsed.sides) : undefined);
  add('Color', typeof parsed.color === 'string' ? (COLOR_LABELS[parsed.color] ?? parsed.color) : undefined);
  add(
    'Orientation',
    typeof parsed.orientation === 'number'
      ? (ORIENTATION_LABELS[parsed.orientation] ?? String(parsed.orientation))
      : undefined,
  );
  add('Scaling', typeof parsed.scaling === 'string' ? (SCALING_LABELS[parsed.scaling] ?? parsed.scaling) : undefined);
  add('Per sheet', typeof parsed.numberUp === 'number' ? `${parsed.numberUp} pages` : undefined);
  if (parsed.borderless === true) add('Borderless', 'Yes');
  return rows;
}
