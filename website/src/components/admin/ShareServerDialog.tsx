// Share the active server: this site's connect link, the raw nprofile, and the
// Kehto Paja NAP-INTENT link that opens the napplet on it, each with a QR code.
import { useState } from 'react';
import { GlobeIcon, KeyRoundIcon, LaptopIcon, PuzzleIcon, WandSparklesIcon } from 'lucide-react';
import { QrCode } from '@/components/auth/QrCode';
import { BuildClientDialog } from '@/components/build/BuildClientDialog';
import { GatewayDialog } from '@/components/gateway/GatewayDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { serverLabel, type SavedServer } from '@/lib/servers';
import { CopyField } from '@/components/app/CopyField';
import { shareLinks } from './share';

export function ShareServerDialog({
  server,
  open,
  onOpenChange,
}: {
  server: SavedServer;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const links = shareLinks(server);
  const [tab, setTab] = useState('web');
  const [building, setBuilding] = useState(false);
  const [gateway, setGateway] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share {serverLabel(server)}</DialogTitle>
          <DialogDescription>
            Anyone with a link can find this server, but only accounts on its allowlist can print.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-w-0">
          <TabsList className="w-full">
            <TabsTrigger value="web">
              <GlobeIcon />
              Web
            </TabsTrigger>
            <TabsTrigger value="napplet">
              <PuzzleIcon />
              Napplet
            </TabsTrigger>
            <TabsTrigger value="address">
              <KeyRoundIcon />
              Address
            </TabsTrigger>
          </TabsList>
          <TabsContent value="web" className="flex min-w-0 flex-col items-center gap-4 pt-3">
            <QrCode value={links.web} label="QR code for the web link" className="size-48" />
            <p className="text-center text-sm text-muted-foreground">
              Opens Print Portal in a browser and adds this server.
            </p>
            <CopyField label="Web link" value={links.web} className="w-full" />
          </TabsContent>
          <TabsContent value="napplet" className="flex min-w-0 flex-col items-center gap-4 pt-3">
            <QrCode value={links.paja} label="QR code for the Kehto Paja link" className="size-48" />
            <p className="text-center text-sm text-muted-foreground">
              Opens the Print Portal napplet in Kehto Paja, already pointed at this server.
            </p>
            <CopyField label="Kehto Paja link" value={links.paja} className="w-full" />
            <CopyField label="NAP-INTENT URI" value={links.intent} className="w-full" />
          </TabsContent>
          <TabsContent value="address" className="flex min-w-0 flex-col items-center gap-4 pt-3">
            <QrCode value={`nostr:${links.nprofile}`} label="QR code for the server address" className="size-48" />
            <p className="text-center text-sm text-muted-foreground">
              The server's nprofile, for any Print Portal client, the VR station included.
            </p>
            <CopyField label="Server address" value={links.nprofile} className="w-full" />
          </TabsContent>
        </Tabs>
        <div className="flex flex-col gap-2 border-t pt-4">
          <p className="text-sm text-muted-foreground">More ways to print here:</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button variant="outline" onClick={() => setGateway(true)}>
              <LaptopIcon />
              From a computer
            </Button>
            <Button variant="outline" onClick={() => setBuilding(true)}>
              <WandSparklesIcon />
              Build your own client
            </Button>
          </div>
        </div>
        <GatewayDialog
          open={gateway}
          onOpenChange={setGateway}
          nprofile={links.nprofile}
          serverName={serverLabel(server)}
        />
        <BuildClientDialog
          open={building}
          onOpenChange={setBuilding}
          nprofile={links.nprofile}
          serverName={serverLabel(server)}
        />
      </DialogContent>
    </Dialog>
  );
}
