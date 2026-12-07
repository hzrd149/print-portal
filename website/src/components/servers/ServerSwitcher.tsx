import { ChevronsUpDownIcon, ServerIcon, SettingsIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useServer, useServerList, useServerStatuses } from '@/hooks/useServers';
import { serverLabel } from '@/lib/servers';
import { cn } from '@/lib/utils';
import { statusLabel } from '@/lib/connections';
import { StatusDot } from './ServerStatusBadge';

/** The active server with its status, and a menu to switch or manage servers. */
export function ServerSwitcher({ className }: { className?: string }) {
  const navigate = useNavigate();
  const { servers, active, setActive } = useServerList();
  const { status } = useServer();
  const statuses = useServerStatuses();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className={cn('h-auto w-full justify-start gap-2.5 px-2.5 py-2 text-left', className)}
            aria-label={
              active ? `Server: ${serverLabel(active)}, ${statusLabel(status)}. Switch server` : 'Add a server'
            }
          />
        }
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <ServerIcon className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{active ? serverLabel(active) : 'No server yet'}</span>
          <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
            <StatusDot status={active ? status : 'idle'} />
            <span className="truncate">{active ? statusLabel(status) : 'Add one to print'}</span>
          </span>
        </span>
        <ChevronsUpDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-(--anchor-width) min-w-60">
        {servers.length > 0 && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>Servers</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={active?.pubkey ?? ''} onValueChange={(value) => setActive(String(value))}>
                {statuses.map(({ server, status: s }) =>
                  server ? (
                    <DropdownMenuRadioItem key={server.pubkey} value={server.pubkey}>
                      <StatusDot status={s} />
                      <span className="truncate">{serverLabel(server)}</span>
                    </DropdownMenuRadioItem>
                  ) : null,
                )}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => void navigate('/app/servers')}>
          <SettingsIcon />
          Manage servers
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
