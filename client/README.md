# @print-portal/client

A TypeScript client for [Print Portal](https://github.com/hzrd149/print-portal) servers: private printers reached over Nostr with [ContextVM](https://contextvm.org). It implements the [Print Portal CVM interface](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md) and runs in Bun, Deno, Node, browsers and napplets.

- **Typed tool calls.** `client.call(name, args)` takes its argument and result types from the tool name, and signs in again by itself when the server answers `Sign in again`.
- **Safe printing.** `client.print(doc, opts)` uploads in resumable chunks (or as an encrypted blob for documents over 2 MiB), submits, and keeps a serializable state so a retry never prints twice.
- **Job watching.** `watchJob(client, id)` yields each status change until the job ends.
- **Pluggable transports.** ContextVM over Nostr relays (`/nostr`), the napplet shell's NAP-CVM (`/napplet`), or your own `Transport`.

## Install

```sh
deno add jsr:@print-portal/client
npx jsr add @print-portal/client
bunx jsr add @print-portal/client
```

The `/nostr` entry also needs `nostr-tools` or another signer for the user's key (any `{ getPublicKey(), signEvent(template) }` object works).

## Entry points

| Import                         | Contents                                                                                                                                                                     | Dependencies                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `@print-portal/client`         | `PrintClient`, `Transport`, `ProofSigner`, `prepare`, `fromBlob`, `print`, `PrintError`, `watchJob`, tool types, protocol constants, formats, print options, blob encryption | none (WebCrypto)                           |
| `@print-portal/client/nostr`   | `nostrTransport`, `connect`, `mcpTransport`                                                                                                                                  | `@contextvm/sdk` (loaded on first connect) |
| `@print-portal/client/napplet` | `nappletTransport`, `nappletSigner`, `nappletUploader`                                                                                                                       | none (pass the `@napplet/sdk` objects)     |
| `@print-portal/client/blossom` | `blossomUploader`, `uploadEncrypted`                                                                                                                                         | `blossom-client-sdk`                       |
| `@print-portal/client/address` | `parseServerAddress`, `serverAddress`, `parsePubkey`, `DEFAULT_RELAYS`                                                                                                       | `nostr-tools`                              |

`/protocol`, `/formats`, `/print-options`, `/blob` and `/tools` export parts of the core on their own. The core imports nothing, and the adapters are separate entries, so a bundle only carries what it uses: a napplet never pulls in `@contextvm/sdk` or `blossom-client-sdk`.

## Quick start: Bun, Deno and Node

The server operator gives you the server's nprofile, and enables your npub on it.

```ts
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
```

`connect(server, signer)` is `new PrintClient(server, await nostrTransport(server), signer)`. Pass `nostrTransport` options to use your own session key (`sessionSigner`, a ContextVM `NostrSigner`) or relay pool (`relayPool`).

## Browser

A NIP-07 extension's `window.nostr` is already a `ProofSigner`. Documents over 2 MiB need a file host: `print()` encrypts them with AES-256-GCM and hands only the ciphertext to the uploader, so the Blossom servers never see the document, and the print server gets the key over the encrypted channel.

```ts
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
```

## Napplet

In a [napplet](https://github.com/napplet/napplet) the shell owns the relays, the session key and the user's signer. Pass the `@napplet/sdk` domain objects to the adapters; the library never imports `@napplet/sdk` itself.

```ts
import { cvm, identity, outbox, upload } from '@napplet/sdk';
import { PrintClient, prepare } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { nappletSigner, nappletTransport, nappletUploader } from '@print-portal/client/napplet';

const server = parseServerAddress('nprofile1…');
const user = await identity.getPublicKey();
const client = new PrintClient(
  server,
  nappletTransport({ cvm, identity, user }, server),
  nappletSigner(outbox, identity, server),
);
await client.login();
const job = await client.print(await prepare(bytes), { printer: 'office', uploader: nappletUploader(upload) });
```

The napplet needs the `cvm`, `identity` and `outbox` domains, and `upload` for documents over 2 MiB.

## Any tool, typed

Every tool in the spec is typed by name. Admin and owner tools work the same way; the server checks the caller's role.

```ts
const { jobs } = await client.call('admin_jobs_list', { status: 'unknown' });
await client.call('admin_printers_grant', { printer: 'office', pubkey: jobs[0].owner, granted: true });
const stats = await client.call('jobs_stats', { days: 30 });
console.log(`${stats.remaining} of ${stats.daily_jobs} jobs left today`);
```

`INVALIDATES` lists which read tools each change makes stale, for clients that cache results.

## Errors and retries

`call()` throws an `Error` with the server's message (for example `Printer access denied`). `print()` throws a `PrintError` whose `kind` says what to do next:

| `kind`         | Meaning                                                                  | What to do                                   |
| -------------- | ------------------------------------------------------------------------ | -------------------------------------------- |
| `upload-limit` | The user holds too many unfinished uploads.                              | Wait for other prints to finish, then retry. |
| `upload-lost`  | The server dropped the upload (expired after 15 minutes, or incomplete). | Retry; it uploads again.                     |
| `unanswered`   | A timeout or lost connection: the job may exist.                         | Retry with the same `state`.                 |
| `refused`      | The server said no (quota, access, settings, format).                    | Show the message; retrying will not help.    |

To retry safely, keep the last state `onState` reported and pass it back. With the same state, `print()` first asks whether an unanswered submit landed, resumes the upload, and reuses the encrypted blob:

```ts
import { PrintError, type Job, type PrintState } from '@print-portal/client';

let state: PrintState | undefined;
let job: Job | undefined;
for (let attempt = 0; !job; attempt++) {
  try {
    job = await client.print(doc, { printer: 'office', state, onState: (s) => (state = s) });
  } catch (e) {
    if (!(e instanceof PrintError) || e.kind === 'refused' || attempt === 3) throw e;
    await new Promise((r) => setTimeout(r, 5000));
  }
}
```

When the user changes the printer or settings after an unanswered submit, `print()` asks first whether the old submit landed. If not, it continues under a fresh id, but only once the old attempt is older than `SUBMIT_SETTLE_MS` (4 minutes; the server may still commit it until then). Before that it throws an `unanswered` `PrintError` with the message `SUBMIT_SETTLING` and leaves the state unchanged; retrying with the same settings is always safe.

A job in status `unknown` was committed, but the handoff to CUPS was not confirmed: it may or may not print. Show it (with its `reason`), keep watching it with `watchJob`, and never resubmit it under a new id automatically (spec §6).

## License

MIT
