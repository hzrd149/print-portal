import { serverAddress } from '@print-portal/client/address';
import { nsecEncode } from 'nostr-tools/nip19';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import type { PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context

// Admin: unconfirmed jobs on every queue, and a queue grant for their owner.
const { jobs } = await client.call('admin_jobs_list', { status: 'unknown' });
if (jobs[0]) await client.call('admin_printers_grant', { printer: 'office', pubkey: jobs[0].owner, granted: true });

// Owner: a guest invite for a week, at most 5 jobs. The key is generated here; the server gets only the public key.
const secret = generateSecretKey();
const { account } = await client.call('admin_invites_create', {
  pubkey: getPublicKey(secret),
  printers: ['office'],
  expires: Date.now() + 7 * 24 * 3600_000,
  max_jobs: 5,
});
const link = `https://print-portal.ink/invite#key=${nsecEncode(secret)}&server=${serverAddress(client.server)}`;
console.log('Invite for', account.pubkey, link); // hand it over once; it works like a password
