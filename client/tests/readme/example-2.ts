import type { ProofSigner } from '@print-portal/client';
import { decode } from 'nostr-tools/nip19';
import { BunkerSigner, parseBunkerInput } from 'nostr-tools/nip46';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';

// A local key, from an nsec.
const nsec = decode(process.env.NOSTR_NSEC!);
if (nsec.type !== 'nsec') throw Error('Expected an nsec');
const local: ProofSigner = {
  getPublicKey: async () => getPublicKey(nsec.data),
  signEvent: async (template) => finalizeEvent(template, nsec.data),
};

// A remote signer (NIP-46): the user approves the login proof in their signer app.
const pointer = await parseBunkerInput(process.env.BUNKER_URL!);
if (!pointer) throw Error('Expected a bunker:// URL');
const bunker = BunkerSigner.fromBunker(generateSecretKey(), pointer);
await bunker.connect();
const remote: ProofSigner = bunker;
