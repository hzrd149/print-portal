// Small building blocks shared by the admin pages.
import { useState, type ReactNode } from 'react';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CopyIcon,
  Loader2Icon,
  RotateCwIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { describeProblem } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { statusInfo } from './format';
import { toastProblem } from './notify';
import { PAGE_SIZE } from './policy';

export function JobStatusBadge({ status, className }: { status: string; className?: string }) {
  const info = statusInfo(status);
  return (
    <Badge variant={info.tone} className={className} title={status}>
      {info.active && status !== 'unknown' && (
        <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />
      )}
      {info.label}
    </Badge>
  );
}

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

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  children?: ReactNode;
  confirm: string;
  cancel?: string;
  destructive?: boolean;
  /** Resolve to close; reject to keep the dialog open (the caller reports the error). */
  onConfirm(): Promise<unknown> | void;
}

/** "Are you sure?" with a busy state while the action runs. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirm,
  cancel = 'Keep it',
  destructive,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      toastProblem(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {children && <DialogDescription render={<div />}>{children}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>{cancel}</DialogClose>
          <Button variant={destructive ? 'destructive' : 'default'} onClick={() => void run()} disabled={busy}>
            {busy && <Loader2Icon className="animate-spin" />}
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A read-only value with a copy button. */
export function CopyField({ label, value, className }: { label: string; value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copied`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('The browser blocked the clipboard', { description: 'Select the text and copy it by hand.' });
    }
  };
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">
        <code
          className="min-w-0 flex-1 truncate rounded-lg bg-muted px-2.5 py-1.5 font-mono text-xs select-all"
          title={value}
        >
          {value}
        </code>
        <Button size="icon-sm" variant="outline" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
    </div>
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
