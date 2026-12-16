# @print-portal/client

A TypeScript client for [Print Portal](https://github.com/hzrd149/print-portal) servers.

A Print Portal server is a small machine next to a printer that serves no HTTP. It is a [ContextVM](https://contextvm.org) (MCP over Nostr) server that you reach through Nostr relays with end-to-end encryption, and only accounts on its npub allowlist may print. This library implements the [Print Portal CVM interface](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md): it signs in with the user's Nostr key, uploads documents (in resumable chunks, or as an encrypted blob for large files), submits jobs so that a retry never prints twice, follows job status, and types every tool call, including the admin and owner tools. It runs in Bun, Deno, Node, browsers and [napplets](https://github.com/napplet/napplet).

- **Typed tool calls.** `client.call(name, args)` takes its argument and result types from the tool name, and signs in again by itself when the session expires.
- **Safe printing.** `client.print(doc, opts)` uploads, submits and keeps a serializable state, so a retry after a lost connection resumes and never prints twice.
- **Job watching.** `client.watch(id)` yields each status change until the job ends.
- **Pluggable transports.** ContextVM over Nostr relays, the napplet shell's NAP-CVM, an existing MCP client, or your own.

## Install

```sh
deno add jsr:@print-portal/client   # Deno
npx jsr add @print-portal/client    # Node (also pnpm dlx jsr add, yarn dlx jsr add)
bunx jsr add @print-portal/client   # Bun
```

The examples below also use [nostr-tools](https://github.com/nbd-wtf/nostr-tools) to hold the user's key (`npm install nostr-tools`, `deno add npm:nostr-tools`). Any object with `getPublicKey()` and `signEvent(template)` works instead.

## Entry points

| Import                               | Contents                                                                                                                                                                    | Dependencies                                                     |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `@print-portal/client`               | `PrintClient` (with `call`, `print`, `watch`), `Transport`, `ProofSigner`, `prepare`, `fromBlob`, `print`, `PrintError`, and everything from the five entries at the bottom | none (WebCrypto)                                                 |
| `@print-portal/client/nostr`         | `nostrTransport`, `connect`, `mcpTransport`                                                                                                                                 | `@contextvm/sdk`, `@contextvm/mcp-sdk` (loaded on first connect) |
| `@print-portal/client/napplet`       | `nappletTransport`, `nappletSigner`, `nappletUploader`                                                                                                                      | none (you pass the `@napplet/sdk` objects)                       |
| `@print-portal/client/blossom`       | `blossomUploader`, `uploadEncrypted`                                                                                                                                        | `blossom-client-sdk`                                             |
| `@print-portal/client/address`       | `parseServerAddress`, `serverAddress`, `parsePubkey`, `DEFAULT_RELAYS`                                                                                                      | `nostr-tools`                                                    |
| `@print-portal/client/protocol`      | Wire types (`Account`, `Job`, `JobStats`, …) and limits (`CHUNK_BYTES`, `MAX_BYTES`, `PROOF_KIND`, …)                                                                       | none                                                             |
| `@print-portal/client/formats`       | `FORMATS`, `sniffFormat`, `formatOf`, `describe`, `PDF`                                                                                                                     | none                                                             |
| `@print-portal/client/print-options` | `PrintOptions`, `PrintCapabilities`, `checkOptions`, `defaultOptions`, `MAX_COPIES`, labels for display                                                                     | none                                                             |
| `@print-portal/client/blob`          | AES-256-GCM `encryptDocument` / `decryptDocument`, BUD-10 `blossom:` URIs, `sha256Hex`                                                                                      | none (WebCrypto)                                                 |
| `@print-portal/client/tools`         | `Tools`, `ToolName`, `ToolArgs`, `ToolResult`, `INVALIDATES`                                                                                                                | none                                                             |

The core imports nothing outside the package, and each adapter is its own entry, so a bundle only carries what it uses: a napplet never pulls in `@contextvm/sdk` or `blossom-client-sdk`, and importing `/nostr` stays cheap until the first connection.

## Quick start: Bun, Deno and Node

The server's operator gives you its address (an `nprofile`) and adds your npub to the allowlist with at least one printer granted.

```ts
import { PDF, prepare, type ProofSigner } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { connect } from '@print-portal/client/nostr';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { hexToBytes } from 'nostr-tools/utils';
import { readFile } from 'node:fs/promises';

// The user's key signs only the sign in; the transport uses a throwaway session key.
const secret = hexToBytes(process.env.NOSTR_SECRET_HEX!);
const signer: ProofSigner = {
  getPublicKey: async () => getPublicKey(secret),
  signEvent: async (template) => finalizeEvent(template, secret),
};

const server = parseServerAddress(process.env.PRINT_SERVER!); // nprofile1… or a hex pubkey
const client = await connect(server, signer, { clientName: 'my-print-script' });
try {
  const account = await client.login();
  console.log('Signed in; granted queues:', account.printers);

  const { printers, formats } = await client.printers();
  const printer = printers[0];
  const doc = await prepare(await readFile('report.pdf'));
  if (!(formats[printer] ?? [PDF]).includes(doc.format.mime))
    throw Error(`${printer} cannot print ${doc.format.label}`);

  const job = await client.print(doc, { printer, options: { copies: 1 } });
  for await (const state of client.watch(job.id)) console.log(state.status, state.reason ?? '');
} finally {
  await client.logout(); // signs out and closes the relay connections
}
```

`connect(server, signer, options)` is shorthand for `new PrintClient(server, await nostrTransport(server, { authorization: { signer }, ...options }), signer)`: CEP-75 sign in is on by default (see below).

## Concepts

### Server address

`parseServerAddress` (from `/address`) takes an `nprofile` (pubkey and relays) or a bare 64-character hex pubkey and returns a `ServerRef` (`{ pubkey, relays }`). Without relays it uses `DEFAULT_RELAYS` (`wss://relay.contextvm.org`, `wss://bucket.coracle.social`). `serverAddress(ref)` turns it back into an `nprofile`. Servers never announce themselves, so the address always comes from the operator.

### Session key and user key

Two keys are involved, and they are usually different:

- The **session key** signs and encrypts the ContextVM messages. `nostrTransport` makes a throwaway one per connection (or takes yours as `sessionSigner` or `sessionKey`); in a napplet the shell owns it.
- The **user key** is the allowlisted npub. It signs exactly one event per sign in, which binds the session key to the user: a CEP-75 authorization (ContextVM's transport key authorization, kind 27519) when the server supports it, else the legacy kind-21316 login proof.

`client.login(onStep?)` picks the sign in by what the transport reports, and returns the `Account`:

- **CEP-75** (Bun, Deno, Node and browsers through `connect`, or `nostrTransport` with `authorization: { signer }`), when the server advertised `support_authorization` in its reply to `initialize`: the client first asks `auth_account`, so a binding the server still holds or a session key that is itself the user's account (a direct identity) needs no prompt. Otherwise the user's signer signs one kind-27519 authorization naming the server, the session key and an expiry (24 hours, the server's maximum, by default; `authorization.lifetimeSeconds` changes it), the transport presents it, and `auth_account` returns the account. The transport renews it in the background before it expires. When the authorization fails (the signer declines, refuses kind 27519 by policy or fails, the approval takes over 10 minutes, or the clocks disagree), `login()` falls back to the legacy proof against an `optional` server and keeps using it on that client; only a server that `required` CEP-75 makes it throw `AUTHORIZATION_DECLINED` (`The signer could not authorize this connection`).
- **Legacy proof** otherwise (older servers, `mcpTransport`, and napplets whose shell cannot authorize the session; see [Napplet](#napplet)): the client asks the server for a challenge, checks that the answer names the expected server (and session, when the transport knows it), has the user sign the kind-21316 proof and calls `login`. Such a session lasts one hour.

`onStep` hears `'contact'`, `'sign'` and `'verify'` as each starts, which is handy when a remote signer must approve. The server keeps sign ins in memory, and a restart drops them. When any call answers `Sign in again`, `call()` signs in once more and retries the call once; parallel calls share that one sign in. This happens only after a successful `login()`, and costs the user another signature. `logout()` ends either kind of sign in on the server.

### Signers

`ProofSigner` is the smallest Nostr signer: `getPublicKey(): Promise<string>` (hex) and `signEvent(template): Promise<SignedEvent>`. A NIP-07 extension's `window.nostr`, applesauce signers, and nostr-tools' `BunkerSigner` (NIP-46) fit as they are; a raw secret key needs a two-line wrapper:

```ts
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

// A remote signer (NIP-46): the user approves the sign in in their signer app.
const pointer = await parseBunkerInput(process.env.BUNKER_URL!);
if (!pointer) throw Error('Expected a bunker:// URL');
const bunker = BunkerSigner.fromBunker(generateSecretKey(), pointer);
await bunker.connect();
const remote: ProofSigner = bunker;
```

The library checks that the signed proof (or the account CEP-75 bound) carries the pubkey `getPublicKey()` reported, and fails with `The signer signed with a different key` otherwise.

## Printing

### Preparing a document

`prepare(bytes, id?)` sniffs the format from the bytes (never a file name), hashes them and assigns a fresh UUID; `fromBlob(blob, id?)` does the same for a `Blob` or `File`. The result is a `PreparedDoc`: `{ id, bytes, size, digest, format }`. It throws `That file is empty`, or `Unsupported file: choose a PDF, image, PostScript or plain text file` for anything other than PDF, JPEG, PNG, GIF, TIFF, PostScript or plain text. The id names both the upload and the job, and is also the CUPS job title; file names never reach the server.

### Formats, settings and limits

`client.printers()` returns `{ printers, formats, options, maxBlobBytes }`: the queues the user may print to, the MIME types each accepts, each queue's capabilities (or `null` when CUPS reported none) and the largest blob the server downloads. Check before you upload, so the user hears about a problem before waiting for it:

```ts
import { MAX_BYTES, PDF, checkOptions, defaultOptions, describe, mib, type PrintOptions } from '@print-portal/client';

const { printers, formats, options, maxBlobBytes } = await client.printers();
const printer = printers[0];

// Every queue takes PDF; other formats only when its CUPS queue lists them.
const accepts = formats[printer] ?? [PDF];
if (!accepts.includes(doc.format.mime)) throw Error(`${printer} takes ${describe(accepts)}`);

// Over 2 MiB the document travels as an encrypted blob, up to the server's limit (0 = none).
if (doc.size > MAX_BYTES && doc.size > maxBlobBytes) throw Error(`${mib(doc.size)} is too large for this server`);

// Start from the queue's defaults, change only what it supports, and check early.
const caps = options[printer];
let settings: PrintOptions = {};
if (caps) {
  settings = { ...defaultOptions(caps), copies: 2 };
  if (caps.sides.supported.includes('two-sided-long-edge')) settings.sides = 'two-sided-long-edge';
  settings = checkOptions(settings, caps); // throws e.g. `Copies must be between 1 and 1`
}
```

`PrintOptions` has `copies`, `media` (an IPP keyword such as `iso_a4_210x297mm`) or `mediaSize` (custom dimensions in hundredths of a millimetre), `sides`, `color`, `orientation` (`PORTRAIT` or `LANDSCAPE`), `scaling`, `numberUp`, `pages` (such as `1-3, 5`) and `borderless`. Every key is optional; a missing key leaves the setting to the queue. The server runs the same `checkOptions` and refuses any value the queue does not list, so the client-side check only gives an earlier, identical error. A queue with `null` capabilities still prints with `{}`. See [§2.1 of the spec](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md#21-print-capabilities-and-options) for each field. `optionRows(options)` and `describeOptions(options)` turn settings back into labels for display.

### Small and large documents

- **Up to `MAX_BYTES` (2 MiB)** the document goes over ContextVM in 12 KiB chunks (`CHUNK_BYTES`). The upload is resumable: a retry skips the chunks the server already holds.
- **Over 2 MiB** `print()` encrypts the document with a fresh AES-256-GCM key and hands only the ciphertext to `opts.uploader`, a `BlobUploader` that puts it on a file host (`blossomUploader` from `/blossom`, `nappletUploader` from `/napplet`, or your own). The print server gets the key inside the encrypted ContextVM channel, downloads the blob, checks its hash and decrypts it. The file host never sees the document. Without an uploader, `print()` fails with `Documents over 2 MiB need a file host`.

A `BlobUploader` has one method, `upload(ciphertext, sha256, onProgress?)`, which resolves to `{ urls, blossom? }`: the `https://` download URLs (or BUD-10 `blossom:` URIs), and whether the host is a Blossom server, in which case the library adds a `blossom:` URI so the print server can also look on the user's other Blossom servers.

### Progress

`onProgress` hears a `PrintProgress` (`{ stage, share, detail? }`) at each step. `stage` is one of:

| Stage         | When                                                                        | `share` |
| ------------- | --------------------------------------------------------------------------- | ------- |
| `checking`    | A retry asks whether an earlier, unanswered submit landed                   | `null`  |
| `encrypting`  | Encrypting a large document                                                 | `null`  |
| `uploading`   | Sending chunks (`detail`: `3 of 12 chunks`) or uploading the blob           | 0 to 1  |
| `registering` | Telling the server where the blob is                                        | `null`  |
| `submitting`  | Queueing the job (for a blob, the server downloads it first: allow minutes) | `null`  |

```ts
const job = await client.print(doc, {
  printer: 'office',
  options: { copies: 2 },
  onProgress: ({ stage, share, detail }) =>
    console.log(stage, share === null ? '' : `${Math.round(share * 100)}%`, detail ?? ''),
});
console.log('Queued as', job.id, job.status);
```

### Errors and safe retries

`print()` throws a `PrintError` whose `kind` says what to do next. Its `message` is the server's own text when the server answered (for example `Daily job quota reached` or `Printer access denied`), meant to be shown to the user as is; `cause` holds the original error.

| `kind`         | Meaning                                                                        | What to do                                                 |
| -------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `upload-limit` | The user already holds the most unfinished uploads the server allows.          | Wait for other prints to finish, then retry.               |
| `upload-lost`  | The server dropped the upload (it expired after 15 minutes, or is incomplete). | Retry with the same state; it uploads again.               |
| `unanswered`   | A timeout or a lost connection: the job may exist.                             | Retry with the same state, later if need be.               |
| `refused`      | Anything else: quota, access, settings, format, size, a failed blob download.  | Show the message; retrying the same request will not help. |

`printErrorKind(e)` sorts any error the same way, and `toPrintError(e)` wraps one.

To retry safely, keep the last `PrintState` that `onState` reported and pass it back as `state`. It is plain JSON (`{ id, uploaded, blob?, attempt? }`), so you can persist it, for example to survive a restart. With it, `print()` first asks whether an unanswered submit landed (and returns that job if so), skips what is already uploaded, and reuses the encrypted blob instead of uploading a new one:

```ts
import { PrintError, type Job, type PrintState } from '@print-portal/client';

let state: PrintState | undefined; // persist this with the document to resume after a restart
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

The server never queues the same id twice, which is what makes a retry with the same state safe. Two rules follow from it:

- **Never resubmit under a new id yourself** after an unanswered submit: the first attempt may still be printing. Retry with the saved state and let `print()` decide.
- **Changing the printer or settings** after an unanswered submit makes `print()` check whether the old submit landed and, if not, continue under a fresh id (the returned `job.id` may then differ from `doc.id`). It only does so once the old attempt is older than `SUBMIT_SETTLE_MS` (4 minutes), because the server may still commit it until then. Before that it throws an `unanswered` `PrintError` whose message is `SUBMIT_SETTLING` and leaves the state unchanged. Retrying with the same printer and settings is always safe.

### Job status

A `Job` is `{ id, owner, printer, status, created, options, reason? }` (`options` is the checked settings as JSON, `created` is Unix milliseconds).

| Status                                         | Meaning                                                                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `unknown`                                      | Committed, but the handoff to CUPS was not confirmed, or CUPS has no record. It may or may not print. |
| `accepted`, `queued`, `printing`               | On its way.                                                                                           |
| `held`, `stopped`                              | Waiting on the printer or an operator.                                                                |
| `cancellation requested`                       | A cancel was sent to CUPS.                                                                            |
| `completed`, `cancelled`, `failed`, `rejected` | Terminal (`TERMINAL_JOB_STATUSES`, `isTerminal(job)`): never changes again.                           |

`reason` says why a job was rejected, held, stopped, cancelled or failed, or why it is `unknown`. It comes from CUPS and the printer, so show it as plain text, never as HTML. Treat `unknown` as "may or may not print": show it, keep watching it, and never resubmit it under a new id automatically.

### Watching and cancelling

`client.watch(id, { interval?, signal? })` polls `jobs_get` (every 3 s by default) and yields the job's first state and every change of status or reason, ending after a terminal state. Aborting the signal ends the loop quietly; a failed poll throws out of it, and a new `watch` carries on. `client.job(id)` reads the current state once, and `client.cancel(id)` cancels a job of yours (the status becomes `cancellation requested`, then usually `cancelled`).

```ts
const stop = new AbortController();
setTimeout(() => stop.abort(), 10 * 60_000); // stop following after ten minutes
for await (const job of client.watch(id, { interval: 5000, signal: stop.signal })) {
  console.log(job.status, job.reason ?? '');
  if (job.status === 'held') await client.cancel(job.id);
}
```

## Browser

A NIP-07 extension's `window.nostr` is already a `ProofSigner`, and `fromBlob` reads a `File`. For documents over 2 MiB, pass a `blossomUploader` with the user's Blossom servers (their kind-10063 list, which you fetch with your Nostr library) or any you trust. It signs a BUD-02 upload authorization with the same signer and uploads to every server it is given.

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
  uploader: blossomUploader({ servers: ['https://blossom.primal.net'], signer: nostr }),
  onProgress: ({ stage, share }) => console.log(stage, share),
});
```

`nostrTransport(server, options)` takes `clientName` and `clientVersion` (what the server sees in the MCP handshake), `sessionSigner` (a ContextVM `NostrSigner` with NIP-44 to use as the session key instead of a throwaway one), `sessionKey` (the hex secret of a session key to reuse, when no `sessionSigner` is given) and `relayPool` (a ContextVM `RelayHandler` to share connections). It always requires encryption.

To sign in again after a restart or page reload without a signer prompt, reuse the session key while the server still binds it: store the secret with the authorization's `exp` (the `exp` tag of the kind-27519 event your signer signs) and pass it back as `sessionKey`. A ContextVM server announces CEP-75 only in its first reply to a session key, so also keep what `transport.authorization()` reported and pass it back as `authorization.serverSupport`; otherwise `login()` sends the legacy proof. `login()` then finds the binding through `auth_account`; once it has expired or ended, the server answers `Sign in again` and `login()` authorizes the same key again. The secret is only a session key, not the user's key, and the grant behind it lasts at most the server's `maxLifetimeSeconds` (24 hours on a Print Portal server).

## Napplet

In a [napplet](https://github.com/napplet/napplet) (a sandboxed NIP-5D iframe) the shell owns the relays, the session key and the user's signer. Pass the `@napplet/sdk` domain objects to the adapters:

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

- `nappletTransport` calls tools through NAP-CVM (always denying payments). With `identity` and `user`, every call first checks that the shell still has that user signed in, and fails with `Shell identity changed; reconnect` otherwise.
- When `cvm` has `authorize`, the shell-mediated CEP-75 sign in proposed for NAP-CVM in [napplet/naps#164](https://github.com/napplet/naps/pull/164), `login()` uses it: the shell asks the user, signs the kind-27519 authorization for its own session key and presents it (the napplet never sees it), then `auth_account` returns the account and no login proof is published. The transport reads the server's requirement from `cvm.discover({ pubkeys: [server] })`; a server the shell knows nothing about (Print Portal servers do not announce themselves) counts as `optional`, so `authorization denied` or `authorization unavailable` falls back to the legacy proof. Pass `authorize: false` when the shell does not inject `cvm.authorize` although the SDK object has it (the reference napplet checks the injected domain). Without it, sign in always uses the legacy proof.
- `nappletSigner` has the shell sign the legacy login proof through NAP-OUTBOX, published only to the server's relays (`toOutbox: false`), never to the user's outbox.
- `nappletUploader` uploads the ciphertext through NAP-UPLOAD and follows a pending upload (`pollMs`, 1 s by default).

The adapters are written against structural types (`NappletCvm`, `NappletIdentity`, `NappletOutbox`, `NappletUpload`), so this package has no `@napplet/sdk` dependency and a napplet bundle stays free of the ContextVM and Blossom SDKs. The napplet needs the `cvm`, `identity` and `outbox` domains, and `upload` for documents over 2 MiB.

## Typed tool calls

Every tool in the spec is in the `Tools` map, so `client.call(name, args)` takes its argument and result types from the name (`ToolArgs<'jobs_list'>`, `ToolResult<'jobs_list'>`). It throws an `Error` with the server's message when the tool refuses, and accepts `{ timeoutMs, retry }` as a third argument (20 s and automatic re-login by default).

```ts
import type { Job } from '@print-portal/client';

// Your jobs, newest first, 50 per page; a shorter page is the last.
const history: Job[] = [];
for (let offset = 0; ; offset += 50) {
  const { jobs } = await client.call('jobs_list', { offset });
  history.push(...jobs);
  if (jobs.length < 50) break;
}

// Your quota and usage over the last 30 UTC days.
const stats = await client.call('jobs_stats', { days: 30 });
console.log(`${stats.remaining} of ${stats.daily_jobs} jobs left today`);
if (stats.invite) console.log('Guest invite, jobs left:', stats.invite.jobs_left);

// A tool newer than this library: name the result type yourself.
const extra = await client.call<{ note: string }>('some_future_tool', { verbose: true });
```

### Access levels

The server checks the caller's role on every call; the `Account` from `login()` has `admin` and `owner` flags (0 or 1) for deciding what to show.

| Level    | Who                               | Tools                                                                                                                                                |
| -------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public` | Any session                       | `auth_challenge`, `login`, `logout`                                                                                                                  |
| `user`   | A signed-in, enabled account      | `auth_account`, `printers_list`, `uploads_begin`, `uploads_put`, `jobs_submit`, `jobs_list`, `jobs_get`, `jobs_cancel`, `jobs_stats`                 |
| `admin`  | An account with `admin = 1`       | `admin_jobs_list`, `admin_jobs_get`, `admin_jobs_cancel`, `admin_printers_list`, `admin_printers_grant`, `admin_stats`, `admin_audit_list`           |
| `owner`  | The server owner (one per server) | `admin_users_list`, `admin_users_get`, `admin_users_add`, `admin_users_update`, `admin_users_set_role`, `admin_users_remove`, `admin_invites_create` |

Without the role, a tool fails with `Administrator required` or `Server owner required`.

### Admin and owner tools

```ts
import { serverAddress } from '@print-portal/client/address';
import { nsecEncode } from 'nostr-tools/nip19';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';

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
```

An invite needs `expires` (at most `MAX_INVITE_DAYS`, 90 days, ahead), `max_jobs` (at most `MAX_INVITE_JOBS`, 100) or both; see [§2.2 of the spec](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md#22-invites). The link format above is the one the reference web app reads.

### Caching

`INVALIDATES` maps each tool that changes something to the read tools whose cached results it makes stale. Refetch them once the change settles, also after an error, since a timed-out call may still have landed:

```ts
import { INVALIDATES, type ToolName } from '@print-portal/client';

const cache = new Map<ToolName, unknown>();
try {
  await client.cancel(id);
} finally {
  for (const read of INVALIDATES.jobs_cancel ?? []) cache.delete(read); // jobs_list, jobs_get, jobs_stats
}
```

## Custom transports

A `Transport` carries tool calls to one server. Implement it to reach a server over another channel, or to test your code without one:

```ts
import { PrintClient, type Job, type ToolCallResult, type Transport } from '@print-portal/client';

const ok = (value: unknown): ToolCallResult => ({ structuredContent: value });
const fake: Transport = {
  async call(name, args, { timeoutMs }) {
    if (name !== 'jobs_get')
      return { isError: true, content: [{ type: 'text', text: `No tool ${name} (${timeoutMs} ms)` }] };
    const job: Job = {
      id: String(args.id),
      owner: 'ab'.repeat(32),
      printer: 'office',
      status: 'completed',
      created: Date.now(),
      options: '{}',
    };
    return ok(job);
  },
};
const job = await new PrintClient(server, fake, signer).job('5c0f…');
```

- `call(name, args, { timeoutMs })` resolves to an MCP `CallToolResult` (`ToolCallResult`): the result object in `structuredContent` (or as JSON in the first text item), or `isError: true` with the message as the first text item. Reject only on transport failures; messages that mention a timeout, connection, relay, network, closing or aborting count as `unanswered`.
- `session`, if set, is the session pubkey the server sees; `login()` then checks that the server's challenge names it.
- `close()`, if present, is called by `logout()`.
- `authorization()` and `authorize()`, if both are present and `authorization()` returns (or resolves to) `'required'` or `'optional'`, make `login()` use CEP-75: `authorize()` has the user's signer authorize the transport key and resolves `true` once the server accepted it. A server that refuses `auth_account` (one older than CEP-75) gets the legacy proof when the mode is `'optional'`.

`mcpTransport(client, session)` from `/nostr` carries calls over an MCP `Client` you have already connected (any object with `callTool` and `close`), given the session pubkey that client signs with; it always uses the legacy proof. This package's own tests use it over an in-memory MCP link.

## Limits and constants

| Name                                              | Value                                | Meaning                                                                      |
| ------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------- |
| `PROOF_KIND`                                      | 21316                                | Kind of the legacy login proof                                               |
| `AUTHORIZATION_LIFETIME_SECONDS` (`/nostr`)       | 86 400 (24 h)                        | How long a CEP-75 authorization asks to last                                 |
| `CHUNK_BYTES`                                     | 12 KiB                               | Size of each `uploads_put` chunk                                             |
| `MAX_BYTES`                                       | 2 MiB                                | Largest document sent in chunks; larger ones need a `BlobUploader`           |
| `maxBlobBytes` (`printers_list().max_blob_bytes`) | set by the operator (default 50 MiB) | Largest blob the server downloads; 0 = none                                  |
| `MAX_COPIES`                                      | 10                                   | Most copies per job (also capped by the queue)                               |
| `MAX_RANGES`                                      | 32                                   | Most ranges in a `pages` option                                              |
| `DEFAULT_MAX_PENDING_UPLOADS`                     | 3                                    | Unfinished uploads per user when the server reports no `max_pending_uploads` |
| `MAX_PENDING_UPLOADS_LIMIT`                       | 50                                   | The most an operator may allow                                               |
| `MAX_STATS_DAYS`                                  | 365                                  | Longest `jobs_stats` / `admin_stats` window                                  |
| `MAX_INVITE_DAYS`, `MAX_INVITE_JOBS`              | 90, 100                              | Invite expiry and job cap limits                                             |
| `SUBMIT_SETTLE_MS`                                | 240 000 (4 min)                      | How long an unanswered submit may still land                                 |

Server-side lifetimes: a CEP-75 authorization lasts up to 24 hours, a legacy session one hour, a login challenge 300 s, and an unfinished upload 15 minutes from `uploads_begin`. The number of unfinished uploads a user may hold is `printers_list().max_pending_uploads` (read it with `client.call('printers_list')`); begin no more than that before submitting.

Timeouts the client uses: 20 s per tool call (`CallOptions.timeoutMs`), 30 s for `auth_challenge` and the first `auth_account`, 5 s for `logout`, and 200 s for `jobs_submit` of a blob, because the server downloads and decrypts it first. `client.watch` polls every 3 s and `nappletUploader` every 1 s by default.

## Compatibility and versions

The package version follows the Print Portal server version whose protocol it implements: `0.4.0` speaks to server `0.4.0`, and both move in lockstep. Within that:

- Results are passed through as the server sends them. A newer server may add result fields and tools; the types describe the known fields, and `call<T>(name, args)` reaches tools this version does not know yet.
- Older servers omit newer fields. `printers()` fills in defaults (`formats` and `options` default to `{}` and `maxBlobBytes` to 0); the types mark the others optional (`max_pending_uploads`, the invite fields on `Account` and `JobStats`, `counts` from `admin_users_list`, `Job.reason`).
- Servers before 0.4.0 do not advertise CEP-75 and have no `auth_account`; `login()` then signs in with the legacy proof.
- A compatible server rejects unknown `options` keys rather than ignoring them, so a setting the user chose is never silently dropped.

See [§7 of the spec](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md#7-compatibility) for the full rules.

## License

MIT
