// Large documents: `print()` encrypts them in the browser, then this uploader
// puts the ciphertext on the signed-in user's Blossom servers (their
// kind-10063 list, or a public fallback). The file hosts only see ciphertext;
// the key travels to the print server inside the encrypted CVM channel.
import type { BlobUploader } from '@print-portal/client';
import { blossomUploader, type BlobSigner } from '@print-portal/client/blossom';
import { blossomServers } from '@/lib/nostr/accounts';
import { getNostr } from '@/lib/nostr';
import { signing } from '@/lib/signing';

/** A `BlobUploader` for `user` (hex), who must be the active account when it uploads. */
export function largeUploader(user: string): BlobUploader {
  return {
    async upload(ciphertext, sha256, onProgress) {
      const { eventStore, accounts } = getNostr();
      const account = accounts.active;
      if (!account || account.pubkey !== user) throw Error('Sign in again to send large files');
      onProgress?.(0, 'Finding your file servers');
      const servers = await blossomServers(eventStore, user);
      const signer: BlobSigner = { signEvent: (t) => signing.track((account as unknown as BlobSigner).signEvent(t)) };
      return blossomUploader({ servers, signer }).upload(ciphertext, sha256, onProgress);
    },
  };
}
