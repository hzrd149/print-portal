// The body both job sheets share: status, what the printer said, progress,
// settings and identifiers. Each sheet adds its own header, extra rows and
// actions (cancel and reprint for the owner, "printed by" for admins).
import type { ReactNode } from 'react';
import { Loader2Icon, TriangleAlertIcon } from 'lucide-react';
import { CopyField } from '@/components/app/CopyField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { Job } from '../../../../napplet/src/protocol';
import { jobOptionRows, statusInfo } from './job-model';
import { JobStatusBadge } from './JobStatusBadge';
import { JobTimeline } from './JobTimeline';

export interface JobDetailBodyProps {
  job: Job;
  /** Shown first, such as who printed it. */
  lead?: ReactNode;
  /** Detail rows after the settings, as [label, value]. */
  details?: [string, ReactNode][];
  /** Spin beside the status while it is asked again. */
  checking?: boolean;
}

export function JobDetailBody({ job, lead, details = [], checking }: JobDetailBodyProps) {
  const { tone } = statusInfo(job.status);
  const settings = jobOptionRows(job);
  const rows: [string, ReactNode][] = [
    ['Sent', new Date(job.created).toLocaleString()],
    ...(settings.length ? settings : [['Settings', 'Printer defaults'] as [string, string]]),
    ...details,
  ];
  return (
    <>
      {lead}
      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
        <JobStatusBadge status={job.status} />
        {checking && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" aria-label="Checking" />}
      </div>
      {job.reason && (
        <Alert variant={tone === 'destructive' ? 'destructive' : tone === 'warning' ? 'warning' : 'default'}>
          <TriangleAlertIcon />
          <AlertTitle>What the printer said</AlertTitle>
          <AlertDescription className="break-words">{job.reason}</AlertDescription>
        </Alert>
      )}
      <div className="paper p-4">
        <JobTimeline job={job} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <CopyField label="Job id" value={job.id} />
    </>
  );
}
