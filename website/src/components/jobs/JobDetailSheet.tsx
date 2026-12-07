// One job in a side sheet (a bottom sheet on phones): its progress, the
// reason, its settings, and cancel / print again / forget.
import { useQueryClient } from '@tanstack/react-query';
import { BanIcon, CopyIcon, Loader2Icon, PrinterIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { LinkButton } from '@/components/app/LinkButton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsMobile } from '@/hooks/use-mobile';
import { useJobRecords } from '@/hooks/useLibrary';
import { useServerConnection } from '@/hooks/useServers';
import { toolKey, useTool, useToolMutation } from '@/hooks/useTool';
import { describeProblem } from '@/lib/errors';
import { library } from '@/lib/library';
import { serverLabel } from '@/lib/servers';
import { formatOf } from '../../../../napplet/src/formats';
import type { Job } from '../../../../napplet/src/protocol';
import {
  canCancel,
  fallbackName,
  formatBytes,
  isTerminal,
  jobOptionsText,
  jobRef,
  parseJobRef,
  statusInfo,
} from './job-model';
import { FormatIcon, JobStatusBadge } from './JobStatusBadge';
import { JobTimeline } from './JobTimeline';
import { pollInterval, useDocumentVisible } from './useDocumentVisible';

export interface JobDetailSheetProps {
  /** `<server>:<job id>`, or null when closed. */
  selected: string | null;
  /** The job as the list last saw it, shown until `jobs_get` answers. */
  initial?: Job;
  onClose(): void;
}

export function JobDetailSheet({ selected, initial, onClose }: JobDetailSheetProps) {
  const mobile = useIsMobile();
  const ref = parseJobRef(selected);
  return (
    <Sheet open={!!selected} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={mobile ? 'bottom' : 'right'}
        className={mobile ? 'max-h-[88svh] rounded-t-3xl' : 'w-full sm:max-w-md'}
      >
        {ref ? (
          <JobDetail key={selected} server={ref.server} id={ref.id} initial={initial} onClose={onClose} />
        ) : (
          <SheetHeader>
            <SheetTitle>Job not found</SheetTitle>
            <SheetDescription>This link doesn't point to a job.</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  );
}

function JobDetail({ server, id, initial, onClose }: { server: string; id: string; initial?: Job; onClose(): void }) {
  const qc = useQueryClient();
  const visible = useDocumentVisible();
  const handle = useServerConnection(server);
  const records = useJobRecords(handle.user);
  const record = records.data?.find((r) => r.server === server && r.job === id);
  const [cancelling, setCancelling] = useState(false);
  const query = useTool<Job>(
    'jobs_get',
    { id },
    {
      server,
      refetchInterval: (q) =>
        q.state.status === 'error' || (q.state.data && isTerminal(q.state.data)) ? false : pollInterval(visible),
    },
  );
  const job = query.data ?? initial;
  const cancel = useToolMutation<Job, { id: string }>('jobs_cancel', {
    server,
    invalidates: ['jobs_list', 'jobs_stats'],
    onSuccess: (updated) => {
      qc.setQueryData(toolKey(server, handle.user, 'jobs_get', { id }), updated);
      setCancelling(false);
      toast(`${name}: ${statusInfo(updated.status).label.toLowerCase()}`);
    },
    onError: (e) => {
      const p = describeProblem(e);
      toast.error("Couldn't cancel the job", { description: p.kind === 'unknown' ? p.detail : p.hint });
    },
  });

  const name = record?.name || fallbackName(id);
  const format = record ? formatOf(record.format) : undefined;
  const serverName = handle.server ? serverLabel(handle.server) : 'A server you removed';

  if (!job) {
    const problem = query.error ? describeProblem(query.error) : handle.status === 'error' ? handle.problem : undefined;
    return (
      <>
        <SheetHeader className="pr-12">
          <SheetTitle className="text-xl">{name}</SheetTitle>
          <SheetDescription>{serverName}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-6">
          {!handle.server ? (
            <p className="text-sm text-muted-foreground">Add this print server again to see the job.</p>
          ) : problem ? (
            <Alert variant="destructive">
              <TriangleAlertIcon />
              <AlertTitle>
                {/unavailable/i.test(problem.detail) ? "This job isn't available" : problem.title}
              </AlertTitle>
              <AlertDescription>
                {/unavailable/i.test(problem.detail) ? 'It may belong to another account.' : problem.hint}
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-40 w-full" />
            </>
          )}
        </div>
      </>
    );
  }

  const reasonTone = statusInfo(job.status).tone;
  const options = jobOptionsText(job);

  return (
    <>
      <SheetHeader className="flex-row items-center gap-3 pr-12">
        <FormatIcon format={record?.format} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <SheetTitle className="truncate text-xl" title={name}>
            {name}
          </SheetTitle>
          <SheetDescription className="truncate">
            {job.printer} · {serverName}
          </SheetDescription>
        </div>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <JobStatusBadge status={job.status} />
          {query.isFetching && (
            <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" aria-label="Checking" />
          )}
        </div>
        {job.reason && (
          <Alert
            variant={reasonTone === 'destructive' ? 'destructive' : reasonTone === 'warning' ? 'warning' : 'default'}
          >
            <TriangleAlertIcon />
            <AlertTitle>What the printer said</AlertTitle>
            <AlertDescription className="break-words">{job.reason}</AlertDescription>
          </Alert>
        )}
        <div className="paper p-4">
          <JobTimeline job={job} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <Detail label="Sent">{new Date(job.created).toLocaleString()}</Detail>
          <Detail label="Settings">{options || 'Printer defaults'}</Detail>
          {record && (
            <Detail label="File">
              {format?.label ?? record.format} · {formatBytes(record.size)}
            </Detail>
          )}
          <Detail label="Printer">{job.printer}</Detail>
          <Detail label="Server">{serverName}</Detail>
          <Detail label="Job id">
            <button
              type="button"
              className="inline-flex max-w-full items-center gap-1 rounded font-mono text-xs text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={() =>
                void navigator.clipboard?.writeText(job.id).then(
                  () => toast.success('Job id copied'),
                  () => toast.error('Could not copy the job id'),
                )
              }
              title="Copy job id"
            >
              <span className="truncate">{job.id}</span>
              <CopyIcon className="size-3 shrink-0" aria-hidden />
            </button>
          </Detail>
        </dl>
        <Separator />
        <div className="flex flex-col gap-2">
          {record?.kept ? (
            <LinkButton to={`/app?reprint=${encodeURIComponent(jobRef(server, id))}`} onClick={onClose}>
              <PrinterIcon />
              Print again
            </LinkButton>
          ) : (
            <p className="text-sm text-muted-foreground">
              {record
                ? "The file isn't kept on this device, so it can't be printed again from here. Turn on “Keep files for reprinting” in Settings for next time."
                : 'This job was sent from another device or app, so its file and name aren’t on this device.'}
            </p>
          )}
          {canCancel(job) && (
            <Button variant="destructive" onClick={() => setCancelling(true)} disabled={!handle.client}>
              <BanIcon />
              Cancel job
            </Button>
          )}
          {record && (
            <Button
              variant="ghost"
              onClick={() =>
                void forgetWithUndo(server, id, name)
              }
            >
              <Trash2Icon />
              Forget on this device
            </Button>
          )}
        </div>
      </div>
      <Dialog open={cancelling} onOpenChange={setCancelling}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {name}?</DialogTitle>
            <DialogDescription>
              The printer stops the job if it hasn't printed yet. Pages already printing may still come out.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Keep printing</DialogClose>
            <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate({ id })}>
              {cancel.isPending ? <Loader2Icon className="animate-spin" /> : <BanIcon />}
              Cancel job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** Forget a job on this device, with an Undo that restores its name and any kept file. */
async function forgetWithUndo(server: string, id: string, name: string) {
  try {
    const [record, bytes] = await Promise.all([library.get(server, id), library.file(server, id)]);
    await library.forget(server, id);
    toast.success(`Forgot ${name} on this device`, {
      action: record
        ? {
            label: 'Undo',
            onClick: () => {
              const { kept: _kept, ...rest } = record;
              void library.record(rest, bytes);
            },
          }
        : undefined,
    });
  } catch (e) {
    toast.error("Couldn't forget the job", { description: describeProblem(e).detail });
  }
}
