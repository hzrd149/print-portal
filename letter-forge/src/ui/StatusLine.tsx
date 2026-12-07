import { cn } from '@/lib/utils';

/**
 * The one-line status strip at the foot of the frame: the first field is the
 * live status, the rest are short facts that drop out in tiny frames.
 */
export function StatusLine({ fields }: { fields: string[] }) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-3 overflow-hidden border-t bg-card/60 px-2.5 text-xs whitespace-nowrap text-muted-foreground">
      {fields.map((field, i) => (
        <p
          key={i}
          className={cn(
            'm-0 min-w-0 truncate',
            i === 0
              ? 'flex-1 text-foreground/80'
              : cn('shrink-0 border-l pl-3 max-[239px]:hidden', i === 1 ? 'max-[359px]:hidden' : 'max-[639px]:hidden'),
          )}
          aria-live={i === 0 ? 'polite' : undefined}
        >
          {field}
        </p>
      ))}
    </div>
  );
}
