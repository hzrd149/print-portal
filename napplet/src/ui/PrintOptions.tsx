import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { withPaper } from '../paper.js';
import {
  COLOR_LABELS,
  MAX_COPIES,
  ORIENTATION_LABELS,
  parsePageRanges,
  SCALING_LABELS,
  SIDES_LABELS,
  type PrintCapabilities,
  type PrintOptions as Options,
} from '@print-portal/client/print-options';
import { Input, NativeSelect } from './kit';
import { PaperPicker } from './PaperPicker';

const label = (labels: Record<string, string>, value: string | number) => labels[value] ?? String(value);

/**
 * The Print tab's per-job settings. Only what the selected queue reports as
 * supported is offered, starting from the queue's own defaults; the server
 * checks every value again before it reaches CUPS.
 */
export function PrintOptions({
  caps,
  options,
  onChange,
  disabled = false,
}: {
  caps: PrintCapabilities;
  options: Options;
  onChange: (next: Options) => void;
  disabled?: boolean;
}) {
  const [more, setMore] = useState(false);
  const maxCopies = Math.min(caps.copies, MAX_COPIES);
  let pagesError = '';
  if (options.pages?.trim()) {
    try {
      parsePageRanges(options.pages);
    } catch (e) {
      pagesError = e instanceof Error ? e.message : String(e);
    }
  }
  const hasMore =
    caps.orientation.supported.length > 0 || caps.numberUp.supported.length > 1 || caps.pageRanges || caps.borderless;

  /** Store a select's value, or drop the key so the queue decides. */
  function set<K extends keyof Options>(key: K, value: Options[K] | undefined) {
    const next = { ...options };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  }

  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <div className="option-grid">
        {maxCopies > 1 && (
          <>
            <label htmlFor="opt-copies">Copies</label>
            <Input
              id="opt-copies"
              className="w-24"
              type="number"
              min="1"
              max={maxCopies}
              value={options.copies ?? 1}
              onChange={(e) => {
                const n = Math.trunc(e.currentTarget.valueAsNumber);
                set('copies', Number.isFinite(n) ? Math.min(Math.max(n, 1), maxCopies) : 1);
              }}
            />
          </>
        )}
        {!!(caps.media.supported.length || caps.mediaSizes?.length || options.mediaSize || options.media) && (
          <div className="paper-fields span">
            <PaperPicker caps={caps} paper={options} optional onChange={(p) => onChange(withPaper(options, p))} />
          </div>
        )}
        {caps.sides.supported.length > 1 && (
          <>
            <label htmlFor="opt-sides">Sides</label>
            <NativeSelect
              id="opt-sides"
              value={options.sides ?? ''}
              onChange={(e) => set('sides', e.currentTarget.value || undefined)}
            >
              {caps.sides.default === null && <option value="">Printer default</option>}
              {caps.sides.supported.map((s) => (
                <option key={s} value={s}>
                  {label(SIDES_LABELS, s)}
                </option>
              ))}
            </NativeSelect>
          </>
        )}
        {caps.color.supported.length > 1 && (
          <>
            <label htmlFor="opt-color">Color</label>
            <NativeSelect
              id="opt-color"
              value={options.color ?? ''}
              onChange={(e) => set('color', e.currentTarget.value || undefined)}
            >
              {caps.color.default === null && <option value="">Printer default</option>}
              {caps.color.supported.map((c) => (
                <option key={c} value={c}>
                  {label(COLOR_LABELS, c)}
                </option>
              ))}
            </NativeSelect>
          </>
        )}
        {caps.scaling.supported.length > 0 && (
          <>
            <label htmlFor="opt-scaling" title="How each page fits the paper's printable area">
              Scaling
            </label>
            <NativeSelect
              id="opt-scaling"
              value={options.scaling ?? ''}
              onChange={(e) => set('scaling', e.currentTarget.value || undefined)}
            >
              {caps.scaling.default === null && <option value="">Printer default</option>}
              {caps.scaling.supported.map((s) => (
                <option key={s} value={s}>
                  {label(SCALING_LABELS, s)}
                </option>
              ))}
            </NativeSelect>
          </>
        )}
        {hasMore && (
          <div className="span flex items-center gap-2 py-1">
            <Switch id="opt-more" checked={more} disabled={disabled} onCheckedChange={setMore} />
            <label htmlFor="opt-more" className="cursor-pointer">
              More settings
            </label>
          </div>
        )}
        {more && hasMore && (
          <>
            {caps.orientation.supported.length > 0 && (
              <>
                <label htmlFor="opt-orientation">Orientation</label>
                <NativeSelect
                  id="opt-orientation"
                  value={options.orientation ?? ''}
                  onChange={(e) =>
                    set('orientation', e.currentTarget.value ? Number(e.currentTarget.value) : undefined)
                  }
                >
                  <option value="">Automatic</option>
                  {caps.orientation.supported.map((o) => (
                    <option key={o} value={o}>
                      {label(ORIENTATION_LABELS, o)}
                    </option>
                  ))}
                </NativeSelect>
              </>
            )}
            {caps.numberUp.supported.length > 1 && (
              <>
                <label htmlFor="opt-up">Pages per sheet</label>
                <NativeSelect
                  id="opt-up"
                  value={options.numberUp ?? ''}
                  onChange={(e) => set('numberUp', e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}
                >
                  {caps.numberUp.default === null && <option value="">Printer default</option>}
                  {caps.numberUp.supported.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </NativeSelect>
              </>
            )}
            {caps.pageRanges && (
              <>
                <label htmlFor="opt-pages">Pages</label>
                <Input
                  id="opt-pages"
                  type="text"
                  placeholder="All (or e.g. 1-3, 5)"
                  aria-invalid={pagesError ? true : undefined}
                  aria-describedby={pagesError ? 'opt-pages-error' : undefined}
                  value={options.pages ?? ''}
                  onChange={(e) => set('pages', e.currentTarget.value || undefined)}
                />
                {pagesError && (
                  <p id="opt-pages-error" className="option-error">
                    {pagesError}
                  </p>
                )}
              </>
            )}
            {caps.borderless && (
              <div className="span flex items-center gap-2 py-1">
                <Switch
                  id="opt-borderless"
                  checked={options.borderless ?? false}
                  disabled={disabled}
                  onCheckedChange={(checked) => set('borderless', checked || undefined)}
                />
                <label htmlFor="opt-borderless" className="cursor-pointer">
                  Borderless
                </label>
              </div>
            )}
          </>
        )}
      </div>
    </fieldset>
  );
}
