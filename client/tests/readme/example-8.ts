import { cvm, identity, outbox, upload } from '@napplet/sdk';
import { PrintClient, prepare } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { nappletSigner, nappletTransport, nappletUploader } from '@print-portal/client/napplet';
declare const bytes: Uint8Array; // context

const server = parseServerAddress('nprofile1…');
const user = await identity.getPublicKey();
const client = new PrintClient(
  server,
  nappletTransport({ cvm, identity, user }, server),
  nappletSigner(outbox, identity, server),
);
await client.login();
const job = await client.print(await prepare(bytes), { printer: 'office', uploader: nappletUploader(upload) });
