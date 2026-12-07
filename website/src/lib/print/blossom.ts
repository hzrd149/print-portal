// Large documents: encrypted in the browser, then uploaded to the signed-in
// user's Blossom servers (their kind-10063 list, or a public fallback). The
// file hosts only see ciphertext; the key travels to the print server inside
// the encrypted CVM channel.
import { uploadEncrypted, type BlobSigner } from '@print-portal/client/blossom';
import type { StagedDoc } from '@print-portal/client/documents';
import { blossomServers } from '@print-portal/client/nostr';
import type { BlobRef } from '../../../../napplet/src/blob';
import { getNostr } from '@/lib/nostr';
import { signing } from '@/lib/signing';

export async function uploadLarge(
  doc: StagedDoc,
  user: string,
  onProgress: (share: number, note: string) => void,
): Promise<BlobRef> {
  const { eventStore, accounts } = getNostr();
  const account = accounts.active;
  if (!account || account.pubkey !== user) throw Error('Sign in again to send large files');
  onProgress(0, 'Finding your file servers');
  const servers = await blossomServers(eventStore, user);
  const signer: BlobSigner = { signEvent: (t) => signing.track((account as unknown as BlobSigner).signEvent(t)) };
  return uploadEncrypted(doc.bytes, user, servers, signer, onProgress);
}
