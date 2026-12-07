import {
  CheckCircle2Icon,
  CircleAlertIcon,
  EyeIcon,
  Loader2Icon,
  RotateCwIcon,
  SlidersHorizontalIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import { describeOptions } from '../../../../napplet/src/print-options';
import { LinkButton } from '@/components/app/LinkButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { jobLink } from '@/lib/print/format';
import type { TrayItem } from '@/lib/print/tray';
import { cn } from '@/lib/utils';
import { Thumbnail } from './Thumbnail';

const SOURCE_LABELS: Partial<Record<TrayItem['source'], string>> = {
  note: 'Note',
  paste: 'Pasted',
  share: 'Shared',
  reprint: 'Reprint',
};

export interface TrayCardProps {
  item: TrayItem;
  /** Why it cannot print on the chosen queue, or ''. */
  problem: string;
  onPreview(): void;
  onSettings(): void;
  onRemove(): void;
  onRetry(): void;
  onCancel(): void;
}

/** One staged document as a little sheet of paper, with its status and actions. */
export function TrayCard({ item, problem, onPreview, onSettings, onRemove, onRetry, onCancel }: TrayCardProps) {
  const { doc, status } = item;
  const busy = status === 'queued' || status === 'sending';
  const custom = describeOptions(item.overrides);
  const source = SOURCE_LABELS[item.source];

  return (
    <li
      className={cn(
        'paper group/card relative flex gap-3 p-3 transition-shadow hover:shadow-lifted sm:gap-4',
        status === 'done' && 'opacity-80',
      )}
      aria-busy={busy || undefined}
    >
      <button
        type="button"
        onClick={onPreview}
        className="w-16 shrink-0 self-start rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-20"
        aria-label={`Preview ${doc.name}`}
      >
        <Thumbnail doc={doc} className="transition-transform group-hover/card:-rotate-1" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium" title={doc.name}>
              {doc.name}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              <span>{doc.format.label}</span>
              <span aria-hidden>·</span>
              <span>{formatBytes(doc.bytes.length)}</span>
              {source && <Badge variant="secondary">{source}</Badge>}
              {custom && (
                <Badge variant="magenta" title={custom}>
                  Own settings
                </Badge>
              )}
            </p>
          </div>
          <div className="-mt-1 -mr-1 flex shrink-0 items-center">
            {status !== 'done' && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Settings for ${doc.name}`}
                onClick={onSettings}
                disabled={busy}
              >
                <SlidersHorizontalIcon />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden sm:inline-flex"
              aria-label={`Preview ${doc.name}`}
              onClick={onPreview}
            >
              <EyeIcon />
            </Button>
            {status === 'queued' ? (
              <Button variant="ghost" size="icon-sm" aria-label={`Stop ${doc.name} from sending`} onClick={onCancel}>
                <XIcon />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${doc.name}`}
                onClick={onRemove}
                disabled={status === 'sending'}
              >
                <XIcon />
              </Button>
            )}
          </div>
        </div>

        <div className="text-xs">
          <Status item={item} problem={problem} onRetry={onRetry} />
        </div>
        {/* Only status changes are announced; progress lives in the progressbar. */}
        <span role="status" className="sr-only">
          {announcement(item)}
        </span>
      </div>
    </li>
  );
}

/** What a screen reader hears when the document's status changes. */
function announcement({ doc, status, problem }: TrayItem) {
  switch (status) {
    case 'queued':
      return `${doc.name} is waiting to send`;
    case 'sending':
      return `Sending ${doc.name}`;
    case 'done':
      return `${doc.name} was sent`;
    case 'failed':
      return `${doc.name} was not sent: ${problem?.title ?? 'something went wrong'}`;
    default:
      return '';
  }
}

function Status({ item, problem, onRetry }: { item: TrayItem; problem: string; onRetry(): void }) {
  const { status, progress } = item;
  if (status === 'sending' || status === 'queued') {
    const share = progress?.share;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Loader2Icon className={cn('size-3.5', status === 'sending' && 'animate-spin')} aria-hidden />
          <span>{progress?.label ?? (status === 'queued' ? 'Waiting for a free slot' : 'Sending')}</span>
          {progress?.detail && <span className="ml-auto tabular-nums">{progress.detail}</span>}
        </div>
        <Progress
          value={share === null || share === undefined ? null : Math.round(share * 100)}
          aria-label={`Sending ${item.doc.name}`}
          className={cn(share === null && '*:data-[slot=progress-track]:animate-pulse')}
        />
      </div>
    );
  }
  if (status === 'done' && item.job && item.server)
    return (
      <div className="flex flex-wrap items-center gap-2 text-success">
        <CheckCircle2Icon className="size-3.5" aria-hidden />
        <span>
          Sent to <span className="font-medium">{item.printer}</span>
          {item.job.status === 'unknown' && ', not confirmed yet'}
        </span>
        <LinkButton to={jobLink(item.server, item.job.id)} variant="link" size="xs" className="h-auto px-0">
          View job
        </LinkButton>
      </div>
    );
  if (status === 'failed' && item.problem)
    return (
      <div className="flex flex-wrap items-start gap-2 text-destructive">
        <CircleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{item.problem.title}</p>
          <p className="text-muted-foreground">{item.problem.hint}</p>
        </div>
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RotateCwIcon />
          Try again
        </Button>
      </div>
    );
  if (problem)
    return (
      <p className="flex items-start gap-1.5 text-warning-foreground dark:text-warning">
        <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
        {problem}
      </p>
    );
  return <p className="text-muted-foreground">Ready to print</p>;
}
