// Settings → Local data: the opt-in file keeping for reprints, its size cap,
// what this browser remembers, the forget buttons and job notifications.
import { useQuery } from '@tanstack/react-query';
import { BellIcon, DatabaseIcon, Loader2Icon } from 'lucide-react';
import { useId, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { describeProblem } from '@/lib/errors';
import { library as appLibrary, type Library } from '@/lib/library';
import { formatBytes } from './job-model';
import { NotifyToggle } from './NotifyToggle';

const MB = 1024 * 1024;
const SIZE_CAPS = [50 * MB, 100 * MB, 200 * MB, 500 * MB, 1024 * MB];

type Confirm = 'files' | 'all' | 'stop' | null;

function useUsage(lib: Library) {
  const version = useSyncExternalStore(lib.subscribe, lib.getVersion);
  return useQuery({
    queryKey: ['library', 'usage', version],
    queryFn: async () => ({ settings: lib.settings(), ...(await lib.usage()) }),
    staleTime: Infinity,
  });
}

export function LocalDataCard({ library = appLibrary }: { library?: Library }) {
  const keepId = useId();
  const capId = useId();
  const usage = useUsage(library);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const data = usage.data;
  const keep = data?.settings.keepFiles ?? false;
  const cap = data?.settings.maxBytes ?? 200 * MB;
  const caps = SIZE_CAPS.includes(cap) ? SIZE_CAPS : [...SIZE_CAPS, cap].sort((a, b) => a - b);
  const capItems = caps.map((c) => ({ value: String(c), label: formatBytes(c) }));

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setConfirm(null);
    } catch (e) {
      toast.error('Something went wrong', { description: describeProblem(e).detail });
    } finally {
      setBusy(false);
    }
  };

  const dialogs: Record<Exclude<Confirm, null>, { title: string; body: string; action: string; run(): void }> = {
    stop: {
      title: 'Stop keeping files?',
      body: `The ${data?.files ?? 0} kept ${data?.files === 1 ? 'file' : 'files'} will be deleted from this browser. Job names stay.`,
      action: 'Stop and delete files',
      run: () => void run(() => library.setSettings({ keepFiles: false }), 'Kept files deleted'),
    },
    files: {
      title: 'Forget kept files?',
      body: "Every kept file is deleted from this browser, so those jobs can't be printed again from here. Job names stay.",
      action: 'Forget files',
      run: () => void run(() => library.forgetFiles(), 'Kept files forgotten'),
    },
    all: {
      title: 'Forget everything?',
      body: 'Every job name and kept file is deleted from this browser. Your jobs on the print servers stay as they are; they just show as "Job …" here.',
      action: 'Forget everything',
      run: () => void run(() => library.forgetAll(), 'Local job history forgotten'),
    },
  };
  const dialog = confirm ? dialogs[confirm] : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <DatabaseIcon className="size-5 text-primary" aria-hidden />
          Local data
        </CardTitle>
        <CardDescription>
          Print servers never see your filenames. This browser remembers them so your jobs have names, and can keep the
          files so you can print them again.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor={keepId}>Keep files for reprinting</Label>
            <p className="text-sm text-muted-foreground">
              Stored only in this browser. The oldest files go first when they pass the size limit.
            </p>
          </div>
          <Switch
            id={keepId}
            aria-label="Keep files for reprinting"
            checked={keep}
            disabled={!data || busy}
            onCheckedChange={(on) => {
              if (!on && (data?.files ?? 0) > 0) setConfirm('stop');
              else
                void run(
                  () => library.setSettings({ keepFiles: on }),
                  on ? 'New prints will be kept' : 'Files will not be kept',
                );
            }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Label htmlFor={capId} className={keep ? undefined : 'text-muted-foreground'}>
            Size limit
          </Label>
          <Select
            items={capItems}
            value={String(cap)}
            disabled={!keep || busy}
            onValueChange={(v) =>
              void run(
                () => library.setSettings({ maxBytes: Number(v) }),
                `Size limit set to ${formatBytes(Number(v))}`,
              )
            }
          >
            <SelectTrigger id={capId} className="w-32" aria-label="Size limit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {capItems.map((i) => (
                <SelectItem key={i.value} value={i.value}>
                  {i.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-3 text-center" aria-live="polite">
          <UsageStat label="Jobs remembered" value={data ? String(data.jobs) : '…'} />
          <UsageStat label="Files kept" value={data ? String(data.files) : '…'} />
          <UsageStat label="Space used" value={data ? formatBytes(data.bytes) : '…'} />
        </dl>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!data?.files || busy} onClick={() => setConfirm('files')}>
            Forget kept files
          </Button>
          <Button variant="destructive" disabled={!data?.jobs || busy} onClick={() => setConfirm('all')}>
            Forget everything
          </Button>
        </div>

        <Separator />
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <BellIcon className="size-4 text-primary" aria-hidden />
            Job notifications
          </h3>
          <NotifyToggle showHint />
        </div>
      </CardContent>

      <Dialog open={!!dialog} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          {dialog && (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.title}</DialogTitle>
                <DialogDescription>{dialog.body}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Keep them</DialogClose>
                <Button variant="destructive" disabled={busy} onClick={dialog.run}>
                  {busy && <Loader2Icon className="animate-spin" />}
                  {dialog.action}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function UsageStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-heading text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
