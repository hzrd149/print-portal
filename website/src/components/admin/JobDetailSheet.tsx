// One job in a side sheet: who printed it, where, with which settings, why it
// is in its state, and how far it got. Opening it asks CUPS again.
import { useState } from 'react';
import { BanIcon, CheckIcon, CircleIcon, InfoIcon, Loader2Icon, RotateCwIcon, XIcon } from 'lucide-react';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useTool, useToolMutation } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import { ConfirmDialog, CopyField, JobStatusBadge, QueryProblem } from './common';
import { fullTime, jobTimeline, shortId, statusInfo, timeAgo, type StepState } from './format';
import { jobOptionRows, type AdminJob as Job } from './jobs';

const STEP_ICON: Record<StepState, typeof CheckIcon> = {
  done: CheckIcon,
  current: Loader2Icon,
  todo: CircleIcon,
  bad: XIcon,
};
const STEP_STYLE: Record<StepState, string> = {
  done: 'bg-success text-success-foreground',
  current: 'bg-cyan text-primary-foreground',
  todo: 'bg-muted text-muted-foreground',
  bad: 'bg-destructive text-destructive-foreground',
};

function Timeline({ job }: { job: Job }) {
  const steps = jobTimeline(job);
  return (
    <ol className="flex flex-col" aria-label="Progress">
      {steps.map((step, i) => {
        const Icon = STEP_ICON[step.state];
        return (
          <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
            {i < steps.length - 1 && (
              <span className="absolute top-6 bottom-0 left-[11px] w-0.5 bg-border" aria-hidden />
            )}
            <span
              className={cn(
                'relative flex size-6 shrink-0 items-center justify-center rounded-full',
                STEP_STYLE[step.state],
              )}
              aria-hidden
            >
              <Icon
                className={cn(
                  'size-3.5',
                  step.state === 'current' && 'animate-spin',
                  step.state === 'todo' && 'size-2',
                )}
              />
            </span>
            <span className="flex flex-col pt-0.5">
              <span className={cn('text-sm', step.state === 'todo' ? 'text-muted-foreground' : 'font-medium')}>
                {step.label}
                <span className="sr-only">
                  {' '}
                  ({{ done: 'done', current: 'now', todo: 'not yet', bad: 'stopped here' }[step.state]})
                </span>
              </span>
              {step.at && (
                <span className="text-xs text-muted-foreground" title={fullTime(step.at)}>
                  {fullTime(step.at)}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function JobDetailSheet({ id, onClose }: { id: string | undefined; onClose(): void }) {
  const open = !!id;
  const job = useTool<Job>('admin_jobs_get', { id }, { enabled: open, staleTime: 0 });
  const cancel = useToolMutation<Job, { id: string }>('admin_jobs_cancel', {
    invalidates: ['admin_jobs_list', 'admin_jobs_get', 'admin_stats', 'admin_audit_list'],
  });
  const [confirming, setConfirming] = useState(false);
  const data = job.data;
  const options = data ? jobOptionRows(data.options) : [];
  const active = data ? statusInfo(data.status).active : false;

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            Job <span className="font-mono">{id ? shortId(id) : ''}</span>
          </SheetTitle>
          <SheetDescription>
            {data ? (
              <span title={fullTime(data.created)}>
                {timeAgo(data.created)} on <span className="font-medium text-foreground">{data.printer}</span>
              </span>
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
            <>
              <div className="paper flex items-center gap-3 p-3">
                <UserAvatar pubkey={data.owner} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs text-muted-foreground">Printed by</span>
                  <UserName pubkey={data.owner} showNip05 />
                </div>
                <JobStatusBadge status={data.status} />
              </div>

              {data.reason && (
                <Alert variant={data.status === 'completed' ? 'info' : 'warning'}>
                  <InfoIcon />
                  <AlertDescription className="break-words text-foreground">{data.reason}</AlertDescription>
                </Alert>
              )}

              <section aria-labelledby="job-progress" className="flex flex-col gap-2">
                <h3 id="job-progress" className="text-sm font-semibold">
                  Progress
                </h3>
                <Timeline job={data} />
              </section>

              <section aria-labelledby="job-settings" className="flex flex-col gap-2">
                <h3 id="job-settings" className="text-sm font-semibold">
                  Settings
                </h3>
                {options.length ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    {options.map(([label, value]) => (
                      <div key={label} className="contents">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">The queue's defaults.</p>
                )}
              </section>

              <section aria-labelledby="job-ids" className="flex flex-col gap-2">
                <h3 id="job-ids" className="text-sm font-semibold">
                  Identifiers
                </h3>
                <CopyField label="Job id" value={data.id} />
                {data.cups_id != null && (
                  <p className="text-xs text-muted-foreground">
                    CUPS job <span className="font-mono">{data.cups_id}</span>
                  </p>
                )}
              </section>
            </>
          )}
        </div>

        <SheetFooter className="mt-auto flex-row flex-wrap border-t">
          <Button variant="outline" onClick={() => void job.refetch()} disabled={!open || job.isFetching}>
            <RotateCwIcon className={cn(job.isFetching && 'animate-spin')} />
            Check again
          </Button>
          {data && active && (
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
            title={`Cancel job ${shortId(data.id)}?`}
            confirm="Cancel job"
            destructive
            onConfirm={async () => {
              const result = await cancel.mutateAsync({ id: data.id });
              if (result?.status) job.refetch();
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
