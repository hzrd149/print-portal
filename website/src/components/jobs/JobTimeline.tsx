import { CheckIcon, MinusIcon, XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Job } from '../../../../napplet/src/protocol';
import { formatWhen, jobTimeline, type StepState } from './job-model';

const dot: Record<StepState, string> = {
  done: 'bg-success text-success-foreground',
  current: 'bg-primary text-primary-foreground ring-4 ring-primary/20',
  upcoming: 'border-2 border-dashed border-muted-foreground/40 bg-background',
  skipped: 'bg-muted text-muted-foreground',
  error: 'bg-destructive text-white',
};

const stateText: Record<StepState, string> = {
  done: 'done',
  current: 'in progress',
  upcoming: 'not yet',
  skipped: 'skipped',
  error: 'did not happen',
};

/** The job's progress as a vertical list of steps. */
export function JobTimeline({ job }: { job: Pick<Job, 'status' | 'created'> }) {
  const steps = jobTimeline(job);
  return (
    <ol className="flex flex-col" aria-label="Progress">
      {steps.map((step, i) => (
        <li key={step.id} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && (
            <span
              className={cn(
                'absolute top-7 bottom-1 left-[11px] w-0.5 rounded-full',
                step.state === 'done' ? 'bg-success/50' : 'bg-border',
              )}
              aria-hidden
            />
          )}
          <span
            className={cn(
              'relative mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
              dot[step.state],
            )}
            aria-hidden
          >
            {step.state === 'done' && <CheckIcon className="size-3.5" strokeWidth={3} />}
            {step.state === 'error' && <XIcon className="size-3.5" strokeWidth={3} />}
            {step.state === 'skipped' && <MinusIcon className="size-3.5" strokeWidth={3} />}
            {step.state === 'current' && <span className="size-2 animate-pulse rounded-full bg-primary-foreground" />}
          </span>
          <div className="flex min-w-0 flex-col">
            <span
              className={cn(
                'font-medium',
                (step.state === 'upcoming' || step.state === 'skipped') && 'text-muted-foreground',
                step.state === 'error' && 'text-destructive',
              )}
            >
              {step.label}
              <span className="sr-only">, {stateText[step.state]}</span>
            </span>
            {(step.note || step.at) && (
              <span className="text-xs text-muted-foreground">{step.note ?? (step.at ? formatWhen(step.at) : '')}</span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
