import { prepare, watchJob, type ProofSigner } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { connect } from '@print-portal/client/nostr';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { hexToBytes } from 'nostr-tools/utils';
import { readFile } from 'node:fs/promises';

// The user's key signs only the login proof; the transport uses a throwaway session key.
const secret = hexToBytes(process.env.NOSTR_SECRET_HEX!);
const signer: ProofSigner = {
  getPublicKey: async () => getPublicKey(secret),
  signEvent: async (template) => finalizeEvent(template, secret),
};

const server = parseServerAddress(process.env.PRINT_SERVER!); // nprofile1…
const client = await connect(server, signer, { clientName: 'my-print-script' });
try {
  const account = await client.login();
  console.log('Signed in, printers:', account.printers);

  const { printers, formats } = await client.printers();
  const doc = await prepare(await readFile('report.pdf'));
  if (!formats[printers[0]]?.includes(doc.format.mime)) throw Error(`${printers[0]} does not take ${doc.format.label}`);

  const job = await client.print(doc, { printer: printers[0], options: { copies: 1 } });
  for await (const state of watchJob(client, job.id)) console.log(state.status, state.reason ?? '');
} finally {
  await client.logout();
}
