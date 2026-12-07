import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SignInPanel } from './SignInPanel';

export interface SignInDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
}

/** Sign in with an extension, a signer app (QR, bunker link or NIP-05) or a key, or switch accounts. */
export function SignInDialog({ open, onOpenChange }: SignInDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl">Sign in with Nostr</DialogTitle>
          <DialogDescription>
            Print servers let in accounts by npub. Your signer only signs a short login proof.
          </DialogDescription>
        </DialogHeader>
        {open && <SignInPanel onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
