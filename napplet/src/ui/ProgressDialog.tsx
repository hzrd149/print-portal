import { CheckIcon, ChevronRightIcon } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/**
 * A modal dialog with a progress bar and a step checklist, for multi-step
 * work the user must wait on. Focus and input stay in it; Escape and clicks
 * outside are ignored until the work fails and there is an OK to press.
 */
export function ProgressDialog({
  title,
  steps,
  step,
  error,
  onClose,
}: {
  title: string;
  /** `label` is the checklist entry; `detail` explains the step while it runs. */
  steps: readonly { label: string; detail: string }[];
  /** Index of the step in progress. */
  step: number;
  error?: string;
  onClose: () => void;
}) {
  // Never empty while work runs, never full until it is done.
  const value = (step + 1) / (steps.length + 1);
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        // Controlled and always open: a close request only counts once there is an error to dismiss.
        if (!open && error) onClose();
      }}
    >
      <DialogContent className="gap-4 p-4 sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className={error ? 'text-destructive' : undefined}>{title}</DialogTitle>
          <DialogDescription aria-live="polite">{error ?? steps[step]?.detail}</DialogDescription>
        </DialogHeader>
        {error ? (
          <DialogFooter>
            <Button ref={(node) => node?.focus()} onClick={onClose} className="min-w-20">
              OK
            </Button>
          </DialogFooter>
        ) : (
          <>
            <Progress max={1} value={value} aria-label={`${title}: step ${step + 1} of ${steps.length}`} />
            <ol className="m-0 grid list-none gap-1 p-0 text-xs text-muted-foreground max-[239px]:hidden [@media(max-height:200px)]:hidden">
              {steps.map(({ label }, i) => (
                <li
                  key={label}
                  className={cn('flex items-center gap-1.5', i === step && 'font-medium text-foreground')}
                >
                  <span className="grid size-4 place-items-center" aria-hidden>
                    {i < step ? (
                      <CheckIcon className="size-3.5 text-success" />
                    ) : i === step ? (
                      <ChevronRightIcon className="size-3.5 text-primary" />
                    ) : null}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
