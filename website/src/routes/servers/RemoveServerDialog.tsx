import { ConfirmDialog } from '@/components/app/ConfirmDialog';
import { useServerList } from '@/hooks/useServers';
import { serverLabel, type SavedServer } from '@/lib/servers';

interface Props {
  server: SavedServer;
  open: boolean;
  onOpenChange(open: boolean): void;
}

export function RemoveServerDialog({ server, open, onOpenChange }: Props) {
  const { remove } = useServerList();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Remove ${serverLabel(server)}?`}
      confirm="Remove"
      destructive
      onConfirm={() => remove(server.pubkey)}
    >
      It disappears from this browser. Your account and jobs on the server stay as they are, and you can add it again
      any time.
    </ConfirmDialog>
  );
}
