import { BadgeCheckIcon } from 'lucide-react';
import { displayNip05, useNip05 } from '@/hooks/useProfile';
import { cn } from '@/lib/utils';

export interface Nip05BadgeProps {
  pubkey: string;
  nip05?: string;
  /** Show the address next to the check mark. */
  showAddress?: boolean;
  className?: string;
}

/** A check mark (and optionally the address) when the NIP-05 address verifies; nothing otherwise. */
export function Nip05Badge({ pubkey, nip05, showAddress, className }: Nip05BadgeProps) {
  const status = useNip05(pubkey, nip05);
  if (status !== 'verified' || !nip05) return null;
  const address = displayNip05(nip05);
  return (
    <span
      className={cn('inline-flex min-w-0 items-center gap-1 text-xs text-primary', className)}
      title={`Verified as ${address}`}
    >
      <BadgeCheckIcon className="size-3.5 shrink-0" aria-hidden />
      {showAddress ? (
        <span className="truncate">{address}</span>
      ) : (
        <span className="sr-only">Verified as {address}</span>
      )}
    </span>
  );
}
