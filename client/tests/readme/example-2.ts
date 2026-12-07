import { PrintClient, fromBlob, type ProofSigner } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { blossomUploader } from '@print-portal/client/blossom';
import { nostrTransport } from '@print-portal/client/nostr';

const nostr = (window as unknown as { nostr: ProofSigner }).nostr;
const server = parseServerAddress('nprofile1…');
const client = new PrintClient(server, await nostrTransport(server, { clientName: 'my-web-app' }), nostr);
await client.login((step) => console.log('login:', step));

const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
const doc = await fromBlob(input.files![0]);
const job = await client.print(doc, {
  printer: 'office',
  // The user's kind-10063 Blossom servers, or any you trust.
  uploader: blossomUploader({ servers: ['https://blossom.primal.net'], signer: nostr }),
  onProgress: ({ stage, share }) => console.log(stage, share),
});
