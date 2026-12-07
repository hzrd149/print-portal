import {
  CheckIcon,
  CopyIcon,
  EllipsisVerticalIcon,
  LaptopIcon,
  PencilIcon,
  PlugIcon,
  RotateCwIcon,
  Share2Icon,
  Trash2Icon,
  WandSparklesIcon,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { BuildClientDialog } from '@/components/build/BuildClientDialog';
import { GatewayDialog } from '@/components/gateway/GatewayDialog';
import { ServerStatusBadge } from '@/components/servers/ServerStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useServerList, type ServerHandle } from '@/hooks/useServers';
import { connectLink, serverLabel, serverNprofile, type SavedServer } from '@/lib/servers';
import { RemoveServerDialog } from './RemoveServerDialog';
import { RenameServerDialog } from './RenameServerDialog';

const copy = (text: string, what: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copied`),
    () => toast.error(`Could not copy the ${what.toLowerCase()}`),
  );

/** One saved server: name, address, status and role, with actions. */
export function ServerCard({ handle, server, active }: { handle: ServerHandle; server: SavedServer; active: boolean }) {
  const { status, account, problem, isAdmin, isOwner } = handle;
  const { setActive } = useServerList();
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [building, setBuilding] = useState(false);
  const [gateway, setGateway] = useState(false);
  const nprofile = serverNprofile(server);
  const connected = status !== 'idle';
  const role = isOwner ? 'Owner' : isAdmin ? 'Admin' : account ? 'Member' : undefined;

  return (
    <Card className={active ? 'ring-2 ring-primary/40' : undefined}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          <span className="truncate">{serverLabel(server)}</span>
          {active && (
            <Badge variant="info">
              <CheckIcon />
              Active
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <ServerStatusBadge status={status} />
          {role && <Badge variant="outline">{role}</Badge>}
          <span>Added {new Date(server.added).toLocaleDateString()}</span>
        </CardDescription>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" aria-label={`More actions for ${serverLabel(server)}`} />}
            >
              <EllipsisVerticalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => setRenaming(true)}>
                <PencilIcon />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void copy(nprofile, 'Address')}>
                <CopyIcon />
                Copy address
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void copy(connectLink(server), 'Share link')}>
                <Share2Icon />
                Copy share link
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setBuilding(true)}>
                <WandSparklesIcon />
                Build your own client
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                <Trash2Icon />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent className="gap-3">
        <code className="block truncate rounded-lg bg-muted px-2.5 py-1.5 font-mono text-xs" title={nprofile}>
          {nprofile}
        </code>
        {status === 'error' && problem && (
          <p className="text-sm" role="status">
            <span className="font-medium">{problem.title}.</span>{' '}
            <span className="text-muted-foreground">{problem.hint}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {!active && (
            <Button size="sm" onClick={() => setActive(server.pubkey)}>
              <CheckIcon />
              Use this server
            </Button>
          )}
          {!connected ? (
            <Button size="sm" variant="outline" onClick={handle.connect}>
              <PlugIcon />
              Connect
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={handle.reconnect}
              disabled={status !== 'ready' && status !== 'error'}
            >
              <RotateCwIcon />
              Reconnect
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setGateway(true)}>
            <LaptopIcon />
            Print from your computer
          </Button>
        </div>
      </CardContent>
      <RenameServerDialog server={server} open={renaming} onOpenChange={setRenaming} />
      <RemoveServerDialog server={server} open={removing} onOpenChange={setRemoving} />
      <GatewayDialog open={gateway} onOpenChange={setGateway} nprofile={nprofile} serverName={serverLabel(server)} />
      <BuildClientDialog
        open={building}
        onOpenChange={setBuilding}
        nprofile={nprofile}
        serverName={serverLabel(server)}
      />
    </Card>
  );
}
