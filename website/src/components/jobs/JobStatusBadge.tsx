import {
  BanIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  FileIcon,
  FileImageIcon,
  FileTextIcon,
  FileTypeIcon,
  HourglassIcon,
  Loader2Icon,
  PauseIcon,
  PrinterIcon,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { statusInfo } from './job-model';

const ICONS: Record<string, LucideIcon> = {
  unknown: CircleHelpIcon,
  accepted: HourglassIcon,
  queued: HourglassIcon,
  held: PauseIcon,
  printing: PrinterIcon,
  stopped: CircleAlertIcon,
  'cancellation requested': Loader2Icon,
  completed: CircleCheckIcon,
  cancelled: BanIcon,
  failed: CircleAlertIcon,
  rejected: CircleAlertIcon,
};

/** A job status as a colored badge with an icon ("Printed", "Queued", "Failed" …). */
export function JobStatusBadge({ status, className, title }: { status: string; className?: string; title?: string }) {
  const { label, tone } = statusInfo(status);
  const Icon = ICONS[status] ?? CircleHelpIcon;
  return (
    <Badge variant={tone} className={className} title={title}>
      <Icon
        className={cn(status === 'cancellation requested' && 'animate-spin', status === 'printing' && 'animate-pulse')}
        aria-hidden
      />
      {label}
    </Badge>
  );
}

/** An icon for a document's MIME type, on a little tinted tile. */
export function FormatIcon({ format, className }: { format?: string; className?: string }) {
  const Icon = !format
    ? FileIcon
    : format === 'application/pdf'
      ? FileTypeIcon
      : format.startsWith('image/')
        ? FileImageIcon
        : format === 'text/plain' || format === 'application/postscript'
          ? FileTextIcon
          : FileIcon;
  const tint = !format
    ? 'bg-muted text-muted-foreground'
    : format === 'application/pdf'
      ? 'bg-magenta/12 text-magenta dark:bg-magenta/20'
      : format.startsWith('image/')
        ? 'bg-cyan/15 text-primary dark:bg-cyan/20'
        : 'bg-yellow/30 text-yellow-foreground dark:bg-yellow/20 dark:text-yellow';
  return (
    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', tint, className)} aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}
