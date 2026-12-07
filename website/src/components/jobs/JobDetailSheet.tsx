// One job in a side sheet (a bottom sheet on phones): its progress, the
// reason, its settings, and cancel / print again / forget.
import { useQueryClient } from '@tanstack/react-query';
import { BanIcon, PrinterIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/app/ConfirmDialog';
import { LinkButton } from '@/components/app/LinkButton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsMobile } from '@/hooks/use-mobile';
import { useJobRecords } from '@/hooks/useLibrary';
import { useServerConnection } from '@/hooks/useServers';
import { toolKey, useTool, useToolMutation } from '@/hooks/useTool';
import { describeProblem } from '@/lib/errors';
import { formatBytes } from '@/lib/format';
import { library } from '@/lib/library';
import { serverLabel } from '@/lib/servers';
import { formatOf } from '../../../../napplet/src/formats';
import type { Job } from '../../../../napplet/src/protocol';
import { canCancel, fallbackName, isTerminal, jobRef, parseJobRef, statusInfo } from './job-model';
import { JobDetailBody } from './JobDetailBody';
import { FormatIcon } from './JobStatusBadge';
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
    onSuccess: (updated) => qc.setQueryData(toolKey(server, handle.user, 'jobs_get', { id }), updated),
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
        <JobDetailBody
          job={job}
          checking={query.isFetching}
          details={[
            ...(record
              ? [['File', `${format?.label ?? record.format} · ${formatBytes(record.size)}`] as [string, string]]
              : []),
            ['Printer', job.printer],
            ['Server', serverName],
          ]}
        />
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
            <Button variant="ghost" onClick={() => void forgetWithUndo(server, id, name)}>
              <Trash2Icon />
              Forget on this device
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Cancel ${name}?`}
        confirm="Cancel job"
        icon={<BanIcon />}
        cancel="Keep printing"
        destructive
        failed="Couldn't cancel the job"
        onConfirm={async () => {
          const updated = await cancel.mutateAsync({ id });
          toast(`${name}: ${statusInfo(updated.status).label.toLowerCase()}`);
        }}
      >
        The printer stops the job if it hasn't printed yet. Pages already printing may still come out.
      </ConfirmDialog>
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
