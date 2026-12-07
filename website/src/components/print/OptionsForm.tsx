import { PaperPicker } from './PaperPicker';
import { withPaper } from '../../../../napplet/src/paper';
import { ChevronDownIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { optionRows } from '@print-portal/client/options';
import {
  COLOR_LABELS,
  MAX_COPIES,
  ORIENTATION_LABELS,
  SCALING_LABELS,
  SIDES_LABELS,
  type Choice,
  type PrintCapabilities,
  type PrintOptions,
} from '../../../../napplet/src/print-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { setOption } from '@/lib/print/options';
import { rangeError } from '@/lib/print/pages';
import { cn } from '@/lib/utils';

const DEFAULT = '__default';
/** Settings shown only after "More settings" when there are many. */
const MORE: (keyof PrintOptions)[] = ['orientation', 'scaling', 'numberUp', 'borderless'];

export interface OptionsFormProps {
  caps: PrintCapabilities;
  /** The settings being edited: the batch's, or one document's overrides. */
  value: PrintOptions;
  onChange(next: PrintOptions): void;
  /**
   * When editing one document: the batch settings it inherits. Unset keys then
   * read "Same as batch" instead of "Printer default", and page ranges show.
   */
  inherit?: PrintOptions;
  disabled?: boolean;
  className?: string;
}

type ChoiceKey = 'sides' | 'color' | 'orientation' | 'scaling' | 'numberUp';

function labelFor(key: ChoiceKey, value: string | number): string {
  switch (key) {
    case 'sides':
      return SIDES_LABELS[value] ?? String(value);
    case 'color':
      return COLOR_LABELS[value] ?? String(value);
    case 'orientation':
      return ORIENTATION_LABELS[value as number] ?? String(value);
    case 'scaling':
      return SCALING_LABELS[value] ?? String(value);
    case 'numberUp':
      return value === 1 ? '1 page per sheet' : `${value} pages per sheet`;
  }
}

/**
 * Print settings for one queue: only the rows `optionRows` finds the queue
 * supports, each offering only the values the queue lists.
 */
export function OptionsForm({ caps, value, onChange, inherit, disabled, className }: OptionsFormProps) {
  const id = useId();
  const perDoc = !!inherit;
  const all = optionRows(caps, value).filter((r) => perDoc || r.key !== 'pages');
  const extra = all.filter((r) => MORE.includes(r.key));
  const [more, setMore] = useState(() => extra.some((r) => value[r.key] !== undefined));
  // A few rows are enough to start with; the rest sit behind "More settings".
  const collapse = extra.length > 1 && all.length > 4;
  const rows = collapse && !more ? all.filter((r) => !MORE.includes(r.key)) : all;
  const set = <K extends keyof PrintOptions>(key: K, v: PrintOptions[K] | undefined) =>
    onChange(setOption(value, key, v));

  const hasPaper = !!(caps.media.supported.length || caps.mediaSizes?.length || value.mediaSize || value.media);
  if (!rows.length && !hasPaper)
    return (
      <p className={cn('text-sm text-muted-foreground', className)}>
        This printer doesn't offer any settings. It prints with its own defaults.
      </p>
    );

  /** What an unset choice means here: the batch's value, or the queue's default. */
  const fallback = (key: ChoiceKey) => {
    const inherited = inherit?.[key];
    if (inherited !== undefined) return `Same as batch (${labelFor(key, inherited)})`;
    const own = (caps[key] as Choice<string | number>).default;
    const base = perDoc ? 'Same as batch' : 'Printer default';
    return own !== null && own !== undefined ? `${base} (${labelFor(key, own)})` : base;
  };

  const choice = (key: ChoiceKey, label: string) => {
    const supported = (caps[key] as Choice<string | number>).supported;
    const current = value[key];
    const items = [
      { value: DEFAULT, label: fallback(key) },
      ...supported.map((v) => ({ value: String(v), label: labelFor(key, v) })),
    ];
    const numeric = key === 'orientation' || key === 'numberUp';
    return (
      <Field key={key} id={`${id}-${key}`} label={label}>
        <Select
          items={items}
          value={current === undefined ? DEFAULT : String(current)}
          onValueChange={(v) => {
            const raw = v === DEFAULT || v === null ? undefined : String(v);
            set(key, (raw === undefined ? undefined : numeric ? Number(raw) : raw) as never);
          }}
          disabled={disabled}
        >
          <SelectTrigger id={`${id}-${key}`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  };

  const toggles = (key: 'color' | 'orientation', label: string) => {
    const supported = (caps[key] as Choice<string | number>).supported;
    const current = value[key];
    return (
      <div key={key} className="flex flex-col gap-1.5">
        <span id={`${id}-${key}`} className="text-sm font-medium">
          {label}
        </span>
        <ToggleGroup
          aria-labelledby={`${id}-${key}`}
          variant="outline"
          size="sm"
          spacing={0}
          className="w-full flex-wrap"
          value={[current === undefined ? DEFAULT : String(current)]}
          onValueChange={(v: unknown[]) => {
            const next = v[0] as string | undefined;
            if (next === undefined) return;
            set(key, (next === DEFAULT ? undefined : key === 'orientation' ? Number(next) : next) as never);
          }}
          disabled={disabled}
        >
          <ToggleGroupItem value={DEFAULT} className="flex-1" title={fallback(key)}>
            {perDoc ? 'Same' : 'Auto'}
          </ToggleGroupItem>
          {supported.map((v) => (
            <ToggleGroupItem key={String(v)} value={String(v)} className="flex-1">
              {key === 'color' && v === 'monochrome' ? 'B&W' : labelFor(key, v).replace(/ \(.*\)$/, '')}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    );
  };

  return (
    <div className={cn('grid gap-4 sm:grid-cols-2', className)}>
      {hasPaper && (
        <fieldset disabled={disabled}>
          <PaperPicker
            caps={caps}
            paper={value}
            optional={perDoc ? 'Same as batch' : 'Printer default'}
            onChange={(p) => onChange(withPaper(value, p))}
          />
        </fieldset>
      )}
      {rows.map((row) => {
        switch (row.key) {
          case 'copies':
            return (
              <Copies
                key="copies"
                id={`${id}-copies`}
                max={Math.min(caps.copies, MAX_COPIES)}
                value={value.copies}
                placeholder={inherit?.copies}
                onChange={(n) => set('copies', n)}
                disabled={disabled}
              />
            );
          case 'color':
            return caps.color.supported.length <= 3 ? toggles('color', 'Color') : choice('color', 'Color');
          case 'orientation':
            return toggles('orientation', 'Orientation');
          case 'media':
            return null;
          case 'sides':
            return choice('sides', 'Sides');
          case 'scaling':
            return choice('scaling', 'Scaling');
          case 'numberUp':
            return choice('numberUp', 'Pages per sheet');
          case 'pages':
            return (
              <Pages
                key="pages"
                id={`${id}-pages`}
                value={value.pages}
                onChange={(v) => set('pages', v)}
                disabled={disabled}
              />
            );
          case 'borderless':
            return (
              <div key="borderless" className="flex items-center justify-between gap-3 col-span-full">
                <Label htmlFor={`${id}-borderless`} className="flex-col items-start gap-1">
                  Borderless
                  <span className="text-xs font-normal text-muted-foreground">
                    Print to the very edge of the paper.
                  </span>
                </Label>
                <Switch
                  id={`${id}-borderless`}
                  checked={!!(value.borderless ?? inherit?.borderless)}
                  onCheckedChange={(on) => set('borderless', on || undefined)}
                  disabled={disabled}
                />
              </div>
            );
          default:
            return null;
        }
      })}
      {collapse && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-start text-muted-foreground col-span-full"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <ChevronDownIcon className={cn('transition-transform', more && 'rotate-180')} />
          {more ? 'Fewer settings' : `More settings (${extra.length})`}
        </Button>
      )}
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Copies({
  id,
  max,
  value,
  placeholder,
  onChange,
  disabled,
}: {
  id: string;
  max: number;
  value?: number;
  placeholder?: number;
  onChange(n: number | undefined): void;
  disabled?: boolean;
}) {
  const shown = value ?? placeholder ?? 1;
  const clamp = (n: number) => Math.min(max, Math.max(1, Math.trunc(n)));
  return (
    <Field id={id} label="Copies">
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="One copy fewer"
          disabled={disabled || shown <= 1}
          onClick={() => onChange(clamp(shown - 1))}
        >
          <MinusIcon />
        </Button>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          className="w-16 text-center tabular-nums"
          title={`1 to ${max}`}
          value={value ?? ''}
          placeholder={String(placeholder ?? 1)}
          onChange={(e) => {
            const n = e.currentTarget.valueAsNumber;
            onChange(Number.isFinite(n) ? clamp(n) : undefined);
          }}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="One more copy"
          disabled={disabled || shown >= max}
          onClick={() => onChange(clamp(shown + 1))}
        >
          <PlusIcon />
        </Button>
      </div>
    </Field>
  );
}

export function Pages({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value?: string;
  onChange(v: string | undefined): void;
  disabled?: boolean;
}) {
  const error = rangeError(value);
  return (
    <Field id={id} label="Pages">
      <Input
        id={id}
        value={value ?? ''}
        placeholder="All pages, or e.g. 1-3, 5"
        inputMode="numeric"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.currentTarget.value || undefined)}
        disabled={disabled}
      />
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </Field>
  );
}
