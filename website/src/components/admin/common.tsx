// Small building blocks shared by the admin pages.
import type { ReactNode } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, Loader2Icon, RotateCwIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { describeProblem } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { PAGE_SIZE } from './policy';

/** A failed tool call in kind words, with a retry. */
export function QueryProblem({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const problem = describeProblem(error);
  return (
    <Alert variant="destructive" className={className}>
      <CircleAlertIcon />
      <AlertTitle>{problem.title}</AlertTitle>
      <AlertDescription>
        <p>{problem.kind === 'unknown' ? problem.detail : problem.hint}</p>
        {problem.kind !== 'unknown' && problem.detail !== problem.title && (
          <p className="text-xs opacity-75">{problem.detail}</p>
        )}
      </AlertDescription>
      {onRetry && (
        <div className="col-start-2 mt-2">
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RotateCwIcon />
            Try again
          </Button>
        </div>
      )}
    </Alert>
  );
}

/** Previous / next for 50-row pages. `count` is the number of rows on this page. */
export function Pager({
  offset,
  count,
  onChange,
  busy,
  noun = 'rows',
}: {
  offset: number;
  count: number;
  onChange(offset: number): void;
  busy?: boolean;
  noun?: string;
}) {
  const hasMore = count >= PAGE_SIZE;
  if (offset === 0 && !hasMore) return null;
  const from = count ? offset + 1 : offset;
  return (
    <nav className="flex items-center justify-between gap-2 text-sm" aria-label="Pages">
      <span className="text-muted-foreground" aria-live="polite">
        {count ? `${noun} ${from}–${offset + count}` : `No more ${noun}`}
        {busy && <Loader2Icon className="ml-2 inline size-3.5 animate-spin" aria-label="Loading" />}
      </span>
      <div className="flex gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={offset === 0 || busy}
          onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}
        >
          <ChevronLeftIcon />
          Previous
        </Button>
        <Button size="sm" variant="outline" disabled={!hasMore || busy} onClick={() => onChange(offset + PAGE_SIZE)}>
          Next
          <ChevronRightIcon />
        </Button>
      </div>
    </nav>
  );
}

/** A big number with a label, for the dashboard and printer cards. */
export function Stat({
  label,
  value,
  hint,
  accent = 'cyan',
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  accent?: 'cyan' | 'magenta' | 'yellow' | 'key';
  className?: string;
}) {
  const bar = { cyan: 'bg-cyan', magenta: 'bg-magenta', yellow: 'bg-yellow', key: 'bg-key' }[accent];
  return (
    <div className={cn('paper relative flex flex-col gap-1 overflow-hidden p-4 pl-5', className)}>
      <span className={cn('absolute inset-y-3 left-0 w-1.5 rounded-r-full', bar)} aria-hidden />
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="font-heading text-3xl font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}
