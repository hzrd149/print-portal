import { BellIcon, BellOffIcon } from 'lucide-react';
import { useId } from 'react';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useNotifyPreference } from './notify';

/** "Notify me": browser notifications when a job finishes. Asks for permission on the first switch-on. */
export function NotifyToggle({ className, showHint = false }: { className?: string; showHint?: boolean }) {
  const id = useId();
  const { enabled, permission, setNotify } = useNotifyPreference();
  const blocked = permission === 'denied';
  const unsupported = permission === 'unsupported';
  const hint = unsupported
    ? "This browser can't show notifications. You'll still see a message here when a job finishes."
    : blocked
      ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then switch this on.'
      : 'Get a notification when a job prints, fails or is cancelled, even when this tab is in the background.';
  return (
    <div className={cn('flex flex-col gap-1.5', className)} title={showHint ? undefined : hint}>
      <div className="flex items-center gap-2.5">
        <Switch
          id={id}
          checked={enabled}
          disabled={unsupported || blocked}
          onCheckedChange={(on) =>
            void setNotify(on).then((now) => {
              if (on && !now) toast.error('Notifications are not allowed', { description: hint });
              else if (now) toast.success("We'll let you know when your jobs finish");
            })
          }
        />
        <Label htmlFor={id} className="flex items-center gap-1.5 font-normal">
          {enabled ? (
            <BellIcon className="size-4 text-primary" aria-hidden />
          ) : (
            <BellOffIcon className="size-4 text-muted-foreground" aria-hidden />
          )}
          Notify me
        </Label>
      </div>
      {showHint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
