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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {serverLabel(server)}?</DialogTitle>
          <DialogDescription>
            It disappears from this browser. Your account and jobs on the server stay as they are, and you can add it
            again any time.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
          <Button
            variant="destructive"
            onClick={() => {
              remove(server.pubkey);
              onOpenChange(false);
            }}
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
