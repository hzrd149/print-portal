import { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useServerList } from '@/hooks/useServers';
import { MAX_SERVER_NAME, defaultServerName, type SavedServer } from '@/lib/servers';

interface Props {
  server: SavedServer;
  open: boolean;
  onOpenChange(open: boolean): void;
}

export function RenameServerDialog({ server, open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename server</DialogTitle>
          <DialogDescription>Only you see this name, in this browser.</DialogDescription>
        </DialogHeader>
        {open && <RenameForm server={server} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ server, onDone }: { server: SavedServer; onDone: () => void }) {
  const { rename } = useServerList();
  const [name, setName] = useState(server.name);
  const save = () => {
    rename(server.pubkey, name);
    onDone();
  };
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="rename-server">Name</Label>
        <Input
          id="rename-server"
          autoFocus
          maxLength={MAX_SERVER_NAME}
          placeholder={defaultServerName(server.pubkey)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button onClick={save}>Save</Button>
      </DialogFooter>
    </>
  );
}
