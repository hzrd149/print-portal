import { Loader2Icon, PrinterIcon, ShieldQuestionIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { fitOptions } from '@/lib/print/options';
import { tray } from '@/lib/print/store';
import { serverLabel } from '@/lib/servers';
import type { PrintSetup } from './hooks';
import { OptionsForm } from './OptionsForm';
import { PresetMenu } from './PresetMenu';
import { PrinterPicker } from './PrinterPicker';

/** The batch's printer and settings, with presets. */
export function BatchPanel({ setup }: { setup: PrintSetup }) {
  const { handle, state, printers, printer, caps } = setup;

  let body;
  if (handle.status !== 'ready')
    body =
      handle.status === 'error' ? (
        <p className="text-sm text-muted-foreground">Printers show up here once the server connection works.</p>
      ) : (
        <div className="flex flex-col gap-3" aria-busy>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden />
            Connecting to {handle.server ? serverLabel(handle.server) : 'the server'}…
          </p>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-9 w-2/3" />
        </div>
      );
  else if (!printers.length)
    body = (
      <Alert variant="warning">
        <ShieldQuestionIcon />
        <AlertTitle>No printer access yet</AlertTitle>
        <AlertDescription>
          You're signed in, but no printer has been shared with your account. Ask an admin of this server to give you a
          queue.
        </AlertDescription>
      </Alert>
    );
  else
    body = (
      <div className="flex flex-col gap-5">
        <PrinterPicker
          printers={printers}
          printer={printer}
          formats={handle.printers?.formats ?? {}}
          items={state.items}
          onChange={(p) => tray.setPrinter(p)}
        />
        {caps ? (
          <OptionsForm caps={caps} value={state.batch} onChange={(b) => tray.setBatch(b)} className="lg:grid-cols-1" />
        ) : (
          <p className="text-sm text-muted-foreground">
            This printer didn't describe its settings just now, so documents print with its defaults.
          </p>
        )}
      </div>
    );

  return (
    <section className="paper flex flex-col gap-5 p-4 sm:p-5" aria-labelledby="batch-settings">
      <div className="flex items-center justify-between gap-2">
        <h2 id="batch-settings" className="flex items-center gap-2 text-lg font-semibold">
          <PrinterIcon className="size-5 text-primary" aria-hidden />
          Print settings
        </h2>
        <PresetMenu
          current={state.batch}
          disabled={!caps}
          onApply={(preset) => {
            const fitted = fitOptions(preset.options, caps);
            tray.setBatch(fitted);
            const dropped = Object.keys(preset.options).length - Object.keys(fitted).length;
            toast.success(`Applied “${preset.name}”`, {
              description: dropped > 0 ? "Some of its settings aren't available on this printer." : undefined,
            });
          }}
        />
      </div>
      {body}
    </section>
  );
}
