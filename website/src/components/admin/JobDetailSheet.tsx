// One job in a side sheet: who printed it, where, with which settings, why it
// is in its state, and how far it got. Opening it asks CUPS again.
import { useState } from 'react';
import { BanIcon, RotateCwIcon } from 'lucide-react';
import { ConfirmDialog } from '@/components/app/ConfirmDialog';
import { canCancel, fallbackName, formatWhen } from '@/components/jobs/job-model';
import { JobDetailBody } from '@/components/jobs/JobDetailBody';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useTool, useToolMutation } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import { QueryProblem } from './common';
import type { AdminJob as Job } from './jobs';

export function JobDetailSheet({ id, onClose }: { id: string | undefined; onClose(): void }) {
  const open = !!id;
  const job = useTool<Job>('admin_jobs_get', { id }, { enabled: open, staleTime: 0 });
  const cancel = useToolMutation<Job, { id: string }>('admin_jobs_cancel', {
    invalidates: ['admin_jobs_list', 'admin_jobs_get', 'admin_stats', 'admin_audit_list'],
  });
  const [confirming, setConfirming] = useState(false);
  const data = job.data;

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{id ? fallbackName(id) : 'Job'}</SheetTitle>
          <SheetDescription>
            {data ? (
              <>
                {formatWhen(data.created)} on <span className="font-medium text-foreground">{data.printer}</span>
              </>
            ) : (
              'Checking with the printer…'
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 px-4 pb-4">
          {job.error && <QueryProblem error={job.error} onRetry={() => void job.refetch()} />}
          {!data && !job.error && (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-32 rounded-xl" />
            </div>
          )}
          {data && (
            <JobDetailBody
              job={data}
              checking={job.isFetching}
              lead={
                <div className="paper flex items-center gap-3 p-3">
                  <UserAvatar pubkey={data.owner} size="lg" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-xs text-muted-foreground">Printed by</span>
                    <UserName pubkey={data.owner} showNip05 />
                  </div>
                </div>
              }
              details={[
                ['Printer', data.printer],
                ...(data.cups_id != null ? [['CUPS job', String(data.cups_id)] as [string, string]] : []),
              ]}
            />
          )}
        </div>

        <SheetFooter className="mt-auto flex-row flex-wrap border-t">
          <Button variant="outline" onClick={() => void job.refetch()} disabled={!open || job.isFetching}>
            <RotateCwIcon className={cn(job.isFetching && 'animate-spin')} />
            Check again
          </Button>
          {data && canCancel(data) && (
            <Button variant="destructive" onClick={() => setConfirming(true)} className="ml-auto">
              <BanIcon />
              Cancel job
            </Button>
          )}
        </SheetFooter>

        {data && (
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Cancel ${fallbackName(data.id).toLowerCase()}?`}
            confirm="Cancel job"
            icon={<BanIcon />}
            destructive
            onConfirm={async () => {
              const result = await cancel.mutateAsync({ id: data.id });
              if (result?.status) void job.refetch();
            }}
          >
            The printer stops it if it has not printed yet. The person who printed it sees it as cancelled, and the
            audit log records that you cancelled it.
          </ConfirmDialog>
        )}
      </SheetContent>
    </Sheet>
  );
}
