// Compact form controls for the design panels, on the website's shadcn kit:
// 32 px inputs at every frame size, native selects and colour pickers (small,
// keyboard- and touch-friendly, no popup to position inside the sandbox).
import { useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input as WebInput } from '@/components/ui/input';
import { Textarea as WebTextarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export function Input({ className, ...props }: ComponentProps<typeof WebInput>) {
  return <WebInput className={cn('h-8 text-sm md:text-sm', className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<typeof WebTextarea>) {
  return <WebTextarea className={cn('min-h-16 text-sm md:text-sm', className)} {...props} />;
}

/** A native <select> drawn like the website's inputs. */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className={cn('relative w-full min-w-0 has-[select:disabled]:opacity-50', className)}>
      <select
        className="h-8 w-full min-w-0 appearance-none rounded-md border border-input bg-transparent py-1 pr-7 pl-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none dark:bg-input/30"
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}

/** A labelled row: label on the left, control filling the rest. */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2', className)}>
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/**
 * A number field that keeps what is typed while focused (so "1." or an empty
 * field does not jump) and reports parsed values as they become valid.
 */
export function NumberField({
  label,
  value,
  onChange,
  step = 0.5,
  min,
  max,
  unit,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(value * 100) / 100);
  return (
    <label className="flex min-w-0 items-center gap-1 rounded-md border border-input bg-transparent pr-1.5 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
      <span className="w-5 shrink-0 pl-1.5 text-xs text-muted-foreground" aria-hidden>
        {label.slice(0, 1)}
      </span>
      <input
        type="number"
        inputMode="decimal"
        aria-label={label}
        className="h-8 w-full min-w-0 bg-transparent text-sm tabular-nums outline-none"
        value={shown}
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        onFocus={() => setDraft(shown)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number.parseFloat(e.target.value);
          if (Number.isFinite(n)) onChange(clamp(n, min, max));
        }}
      />
      {unit ? <span className="shrink-0 text-xs text-muted-foreground">{unit}</span> : null}
    </label>
  );
}

function clamp(n: number, min?: number, max?: number) {
  return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
}

/** A colour swatch that opens the native colour picker, with the hex beside it. */
export function ColorField({
  label,
  value,
  onChange,
  allowNone,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  allowNone?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        type="color"
        aria-label={label}
        className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
        value={value ?? '#000000'}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="truncate text-xs text-muted-foreground tabular-nums">{value ?? 'None'}</span>
      {allowNone ? (
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto"
          aria-pressed={value === null}
          onClick={() => onChange(value === null ? '#1f2328' : null)}
        >
          {value === null ? 'Add' : 'None'}
        </Button>
      ) : null}
    </div>
  );
}

/** A group of panel controls under a small heading. */
export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="grid gap-2 border-b border-border/70 p-2 last:border-b-0">
      <div className="flex min-h-6 items-center gap-1">
        <h3 className="flex-1 truncate text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** An icon button whose title is its accessible name (toolbar, layer rows). */
export function IconButton({
  label,
  className,
  ...props
}: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} className={className} {...props} />
  );
}
