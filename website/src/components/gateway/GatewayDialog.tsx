// "Print from your computer": the gateway setup, with this server's address
// ready to paste into the gateway's operator portal.
import { ArrowUpRightIcon, ShieldAlertIcon } from 'lucide-react';
import { CopyField } from '@/components/app/CopyField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GatewaySteps } from './GatewaySteps';
import { GATEWAY_README_URL } from './steps';

export interface GatewayDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The server to add to the gateway, as an nprofile. */
  nprofile: string;
  /** The server's display name, for the title. */
  serverName?: string;
}

/** How to print to this server from any app on a Linux computer, through the gateway. */
export function GatewayDialog({ open, onOpenChange, nprofile, serverName }: GatewayDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Print from your computer{serverName ? ` to ${serverName}` : ''}</DialogTitle>
          <DialogDescription>
            The Print Portal gateway adds this server’s printers to a Linux computer’s CUPS, so any app can print to
            them from its usual print dialog. Jobs travel to the server end-to-end encrypted over Nostr.
          </DialogDescription>
        </DialogHeader>

        <Alert variant="info" role="note">
          <ShieldAlertIcon aria-hidden />
          <AlertTitle>The gateway prints as its own account</AlertTitle>
          <AlertDescription>
            It signs in with its own Nostr identity, not yours, so its npub needs an account on this server and a
            printer grant. Every program on that computer can use it and shares that account’s daily quota.
          </AlertDescription>
        </Alert>

        <GatewaySteps heading="h3" extra={{ server: <CopyField label="Server address" value={nprofile} /> }} />

        <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">Signers, LAN sharing, backups and limits:</p>
          <a
            href={GATEWAY_README_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            Read the gateway guide
            <ArrowUpRightIcon aria-hidden />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
