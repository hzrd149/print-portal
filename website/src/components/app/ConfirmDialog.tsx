// "Are you sure?" for every destructive or lasting action in the app.
import { useState, type ReactNode } from 'react';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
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

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  children?: ReactNode;
  /** The confirm button's text. */
  confirm: string;
  /** An icon before the confirm text (replaced by a spinner while busy). */
  icon?: ReactNode;
  cancel?: string;
  destructive?: boolean;
  /**
   * Resolve to close. A rejection keeps the dialog open and is shown as a
   * toast titled `failed` (or the problem's own title).
   */
  onConfirm(): Promise<unknown> | void;
  /** The toast title when `onConfirm` fails. */
  failed?: string;
}

/** A confirm dialog with a busy state while the action runs. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirm,
  icon,
  cancel = 'Keep it',
  destructive,
  onConfirm,
  failed,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      const problem = describeProblem(e);
      toast.error(failed ?? problem.title, {
        description: problem.kind === 'unknown' ? problem.detail : problem.hint,
      });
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
            {busy ? <Loader2Icon className="animate-spin" /> : icon}
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
