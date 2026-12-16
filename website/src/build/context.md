# Build a Print Portal client

You are building a web app that prints documents on a **Print Portal** server. Follow this guide exactly: tool names, argument names, tags and limits are a protocol, and the server rejects anything else.

Server address: {{SERVER_NPROFILE}}

Full protocol spec: https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md

## 1. What the server is

- A private print server attached to a printer (CUPS). It is a **ContextVM (CVM)** server: an MCP server reached over **Nostr relays** with end-to-end encrypted messages. It serves **no HTTP**: no REST API, no URL to `fetch`. Every action is an MCP `callTool` over Nostr.
- Access is an allowlist: only accounts the owner added may log in, and each prints only to its granted queues.
- The address is an `nprofile` with the server pubkey and its relays. A bare 64-hex pubkey means the default relays `wss://relay.contextvm.org` and `wss://bucket.coracle.social`.
- The app runs in the browser and opens `wss://` WebSockets to those relays. No backend is needed.

## 2. Constants

| Name                  | Value                                          |
| --------------------- | ---------------------------------------------- |
| `PROOF_KIND`          | `21316` (the legacy login proof)               |
| `AUTHORIZATION_KIND`  | `27519` (the CEP-75 authorization)             |
| `CHUNK_BYTES`         | `12288` (12 KiB upload chunks)                 |
| `MAX_BYTES`           | `2097152` (2 MiB, the largest chunked upload)  |
| `max_pending_uploads` | from `printers_list`; assume `3` when missing  |
| CEP-75 authorization  | at most 24 h; ask for 24 h                     |
| Legacy login session  | 1 hour; challenge and proof clock window 300 s |
| Pending upload        | expires 15 minutes after `uploads_begin`       |

## 3. Packages and connection

**Easiest in TypeScript: the client library.** `@print-portal/client` on JSR (`npx jsr add @print-portal/client`, or `deno add jsr:@print-portal/client`) implements sections 3–6: connection, sign-in with re-login on `Sign in again`, resumable chunked or blob uploads, a submit that never prints twice, job polling and typed tool calls. Use it unless the project cannot.

```ts
import { PrintClient, PrintError, prepare } from '@print-portal/client';
import { parseServerAddress } from '@print-portal/client/address';
import { nostrTransport } from '@print-portal/client/nostr';
import { blossomUploader } from '@print-portal/client/blossom'; // only for files over 2 MiB

const server = parseServerAddress(address);
// userSigner: { getPublicKey(), signEvent(template) } (section 7). It signs only the sign-in.
const transport = await nostrTransport(server, {
  clientName: 'my-print-client',
  authorization: { signer: userSigner },
});
const client = new PrintClient(server, transport, userSigner);
await client.login(); // CEP-75 if the server supports it, else the legacy proof
const { printers, formats, options, maxBlobBytes } = await client.printers();
const doc = await prepare(new Uint8Array(await file.arrayBuffer())); // id, digest, sniffed format
const uploader = blossomUploader({ servers: ['https://blossom.primal.net'], signer: userSigner });
try {
  const job = await client.print(doc, { printer: printers[0], options: {}, uploader });
  for await (const j of client.watch(job.id)) showStatus(j.status, j.reason);
} catch (e) {
  // e.kind: 'upload-limit' (wait), 'upload-lost' or 'unanswered' (retry with the onState state), 'refused'
  if (e instanceof PrintError) showError(e.message);
}
const { jobs } = await client.call('jobs_list', { offset: 0 }); // any tool, typed by name
```

The rest of this guide is the raw protocol, for other languages or a hand-written client.

```bash
npm install @contextvm/sdk@npm:@hzrd149/contextvm-sdk@0.15.0-cep75.0 @contextvm/mcp-sdk@^1.30.1 nostr-tools@^2.26.1 applesauce-signers@^7.3.0
```

CEP-75 needs this SDK prerelease (older ones: legacy login only). `@contextvm/mcp-sdk` is ContextVM's build of the MCP TypeScript SDK. Import `Client` from it, **not** from `@modelcontextprotocol/sdk`, so the transport types match.

```ts
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { NostrClientTransport } from '@contextvm/sdk/transport';
import { PrivateKeySigner } from '@contextvm/sdk/signer';
import { ApplesauceRelayPool } from '@contextvm/sdk/relay';
import { EncryptionMode } from '@contextvm/sdk/core';
import { nip19 } from 'nostr-tools';

const DEFAULT_RELAYS = ['wss://relay.contextvm.org', 'wss://bucket.coracle.social'];

export function parseServer(address: string) {
  const v = address.trim().replace(/^nostr:/, '');
  if (/^[0-9a-f]{64}$/i.test(v)) return { pubkey: v.toLowerCase(), relays: DEFAULT_RELAYS };
  const d = nip19.decode(v);
  if (d.type !== 'nprofile') throw Error('Expected an nprofile');
  return { pubkey: d.data.pubkey, relays: d.data.relays?.length ? d.data.relays : DEFAULT_RELAYS };
}

export async function connect(address: string, user: ProofSigner) {
  const server = parseServer(address);
  // A fresh throwaway key per connection: the CVM "session key". Never the user's key.
  const sessionSigner = new PrivateKeySigner();
  const transport = new NostrClientTransport({
    signer: sessionSigner,
    relayHandler: new ApplesauceRelayPool(server.relays),
    serverPubkey: server.pubkey,
    encryptionMode: EncryptionMode.REQUIRED, // the server refuses unencrypted messages
    logLevel: 'error',
    // CEP-75 (section 4); user: the user's signer (section 7)
    authorization: { signer: user, lifetimeSeconds: 86_400 },
  });
  const client = new Client({ name: 'my-print-client', version: '0.1.0' });
  await client.connect(transport);
  return { client, transport, server, session: await sessionSigner.getPublicKey() };
}

// Results: structuredContent (fallback: JSON in content[0].text). isError: content[0].text is a message to show as-is.
export async function call(client: Client, name: string, args: Record<string, unknown> = {}, timeout = 20_000) {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout });
  const text = (r.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === 'text')?.text;
  if (r.isError) throw Error(text ?? 'Print server rejected the request');
  return (r.structuredContent ?? JSON.parse(text ?? 'null')) as any;
}
```

## 4. Sign in

The session key is not the user. Signing in binds it to the user's Nostr key, in server memory: a restart signs everyone out (`Sign in again`).

**A. CEP-75 (preferred).** Servers with CEP-75 report `'optional'` from `getServerAuthorizationSupport()`. `authorize()` has the user's signer sign one kind 27519 authorization of the session key (24 h at most, renewed by the transport), and `auth_account` replaces `login`.

```ts
async function signIn(conn: Awaited<ReturnType<typeof connect>>, user: ProofSigner) {
  if (!conn.transport.getServerAuthorizationSupport()) return login(conn, user); // B below
  const me = await user.getPublicKey();
  const current = await call(conn.client, 'auth_account').catch(() => null);
  if (current?.pubkey === me) return current;
  // A declined or failed authorization (signer policy, slow approval, skewed clock): use the legacy proof.
  if (!(await conn.transport.authorize().catch(() => false))) return login(conn, user); // B below
  return call(conn.client, 'auth_account'); // → Account
}
```

An invalid authorization fails with JSON-RPC error `-32044`. Reconnect to switch users.

**B. Legacy login proof (fallback)**, for 1 hour:

1. `auth_challenge` with `{}` → `{ session, challenge, server }`. Check that `server` is the pubkey you meant and `session` is your session pubkey.
2. The **user's** signer (NIP-07 extension, NIP-46 bunker, …) signs a kind `21316` event with empty content and exactly the tags below. `created_at` must be within 300 s of the server clock; the challenge is single-use and expires after 300 s.
3. `login` with `{ proof: signedEvent }` over the **same connection** → the user's `Account`.

```ts
interface ProofSigner {
  getPublicKey(): Promise<string>;
  signEvent(t: { kind: number; created_at: number; content: string; tags: string[][] }): Promise<any>;
}

async function login(conn: Awaited<ReturnType<typeof connect>>, user: ProofSigner) {
  const c = await call(conn.client, 'auth_challenge', {}, 30_000);
  if (c.server !== conn.server.pubkey || c.session !== conn.session) throw Error('Unexpected server');
  const proof = await user.signEvent({
    kind: 21316,
    created_at: Math.floor(Date.now() / 1000),
    content: '',
    tags: [
      ['p', conn.server.pubkey],
      ['session', c.session],
      ['challenge', c.challenge],
      ['alt', 'Print Portal login'],
    ],
  });
  return call(conn.client, 'login', { proof }); // → Account
}
```

Do not publish the proof. When any tool fails with `Sign in again`, sign in again (A or B) and retry once. `logout` with `{}` ends both kinds of session.

`Account` = `{ pubkey, admin: 0|1, owner: 0|1, enabled: 0|1, printers: "queueA,queueB", daily_jobs }`, plus `invite`, `expires`, `max_jobs` and the prints left for a one-off guest account (older servers omit them).

## 5. Print

```
printers_list {}                         → { printers, formats, options, max_blob_bytes, max_pending_uploads }
uploads_begin { id, size, digest }       → { positions }   // offsets already stored (resume)
uploads_put   { id, pos, data } × n      → {}
jobs_submit   { id, printer, options? }  → Job
jobs_get      { id }                     → Job             // poll until terminal
```

- `printers`: queue names this user may print to. `formats[queue]`: printable MIME types (`application/pdf` always; `image/jpeg`, `image/png`, `image/gif`, `image/tiff`, `application/postscript`, `text/plain` only when listed). `options[queue]`: capabilities, or `null` (then print without options).
- `id`: a fresh `crypto.randomUUID()` per document. Reuse it for every retry of that document: this is what makes retries safe.
- `digest`: lowercase hex SHA-256 of the whole file. `size`: bytes, 1 to `MAX_BYTES`.
- Chunks: `pos` = 0, 12288, 24576, …; each chunk decodes to exactly `min(12288, size - pos)` bytes; `data` is canonical standard base64 (no whitespace). Skip positions already in `positions`.
- The server sniffs the format from the bytes; filenames never reach it. Check `formats[printer]` before uploading.

```ts
async function print(conn, file: File, printer: string, options = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const digest = [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = crypto.randomUUID();
  const { positions } = await call(conn.client, 'uploads_begin', { id, size: bytes.length, digest });
  for (let pos = 0; pos < bytes.length; pos += 12288) {
    if (positions.includes(pos)) continue;
    const chunk = bytes.subarray(pos, pos + 12288);
    await call(conn.client, 'uploads_put', { id, pos, data: btoa(String.fromCharCode(...chunk)) });
  }
  let job = await call(conn.client, 'jobs_submit', { id, printer, options });
  while (!['completed', 'cancelled', 'failed', 'rejected'].includes(job.status)) {
    await new Promise((r) => setTimeout(r, 3000));
    job = await call(conn.client, 'jobs_get', { id });
  }
  return job;
}
```

`Job` = `{ id, owner, printer, status, created /* ms */, cups_id, options /* JSON string */, reason /* string|null */ }`. Show `reason` next to the status, as plain text.

Statuses: `unknown`, `accepted`, `queued`, `held`, `printing`, `stopped`, `cancellation requested`, then the terminal `completed`, `cancelled`, `failed`, `rejected`. `unknown` means "may or may not print": show it and keep polling, and **never resubmit under a new id** because of it. `jobs_submit` with an existing id returns the existing job and never prints twice.

Other user tools: `jobs_list { offset? }` → `{ jobs }` (own jobs, newest first, 50 per page); `jobs_cancel { id }` → `Job`; `jobs_stats { days? }` → `{ today, daily_jobs, remaining, days, by_status, by_printer, invite }` (quota usage, 1–365 days, default 30; `invite` holds the expiry, the cap and the prints left for a guest, else null).

### Print options

`options` is optional; leave a key out to use the queue default. Offer only values from `printers_list().options[printer]`, whose `media`, `sides`, `color`, `orientation`, `scaling` and `numberUp` are `{ supported[], default }`, plus `copies` (a maximum), `pageRanges` and `borderless` (booleans) and, on newer servers, `margins` (`{ top, bottom, left, right }`, the unprintable strip per edge in hundredths of a millimetre, `null` when unknown).

```ts
type PrintOptions = {
  copies?: number; // 1..min(caps.copies, 10)
  media?: string; // e.g. "iso_a4_210x297mm", from caps.media.supported
  sides?: string; // "one-sided" | "two-sided-long-edge" | "two-sided-short-edge"
  color?: string; // from caps.color.supported, e.g. "color", "monochrome"
  orientation?: number; // 3 portrait, 4 landscape
  scaling?: string; // "auto" | "auto-fit" | "fit" | "fill" | "none"
  numberUp?: number; // pages per sheet
  pages?: string; // "1-3,5,7-" (needs caps.pageRanges; at most 32 ranges, no overlaps)
  borderless?: boolean; // needs caps.borderless
};
```

Unknown keys are rejected.

### Files over 2 MiB: an encrypted blob

Only when `max_blob_bytes > 0` and `size <= max_blob_bytes`. Encrypt the file with AES-256-GCM (a fresh random 32-byte key and 12-byte IV; the ciphertext includes the 16-byte tag), upload the ciphertext to a Blossom server (`npm install blossom-client-sdk@^5.2.1`; the user's kind-10063 list, fallback `https://blossom.primal.net`), signing the upload auth with the user's signer. Then:

```ts
await call(c, 'uploads_begin', {
  id,
  size /* plaintext */,
  digest /* plaintext sha256 */,
  blob: {
    urls: ['https://…/<sha256>'] /* 1–5, https:// or blossom: */,
    sha256 /* of the ciphertext */,
    key /* 64 hex */,
    iv /* 24 hex */,
  },
});
// no uploads_put
await call(c, 'jobs_submit', { id, printer, options }, 200_000); // the server downloads first
```

Keep the same blob for retries: beginning the same id with a new encryption is an `Upload conflict`.

## 6. Errors to handle (exact strings)

- Any logged-in tool: `Sign in again` (sign in again, retry), `Account not enabled on this server`, `Invite expired`, `Invite ended`, `Print server is shutting down`. A guest out of prints gets `Invite used up` from `uploads_begin` and `jobs_submit`.
- `auth_challenge`: `Too many pending logins`. `login`: `Invalid login proof` (check the tags, the clock and that it is the same connection).
- `uploads_begin`: `No printer grant`, `Upload conflict`, `Document too large: this print server takes up to N MiB`, `This print server does not download documents`, `Upload limit reached: at most N pending uploads`.
- `uploads_put`: `Upload unavailable`, `Invalid chunk`, `Conflicting chunk`.
- `jobs_submit`: `Job conflict`, `Printer access denied`, `Printer settings are unavailable; try again`, `Copies must be between 1 and N`, `This printer does not support …`, `Upload unavailable`, `Incomplete upload`, `Could not download the document…`, `Could not decrypt the document`, `<printer> cannot print this file type`, `Daily job quota reached`.
- `jobs_get`, `jobs_cancel`: `Job unavailable`.

Timeouts: 20 s per call, 200 s for `jobs_submit` of a blob. Begin at most `max_pending_uploads` uploads before submitting them, and queue the rest.

## 7. Sign-in

The user's signer only signs the sign-in (and Blossom upload auth for large files). Anything with `getPublicKey()` and `signEvent(template)` works as the `ProofSigner` above.

**A. The project's own Nostr login.** If the project already has one (for example the MKStack template's `useCurrentUser()`, whose `user.signer` has `getPublicKey` and `signEvent`), use it. Do not add a second login.

**B. sigport** (`npm install @sigport/elements@^0.1.1`), an early (0.1) Lit web component built on applesauce that works in any framework. It offers a NIP-07 extension, Nostr Connect (QR or `bunker://`), passkey, a local key and more.

```ts
import '@sigport/elements/define';
// <sigport-button app-name="My Print App" exclude="readonly,guest"></sigport-button>
// (or <sigport-signin> for an inline panel). Read-only and guest accounts cannot sign in.
const el = document.querySelector('sigport-button')!;
el.addEventListener('sigport-signin', async (e: any) => {
  const account = e.detail.account; // applesauce account: pubkey, signEvent(template)
  const user = { getPublicKey: async () => account.pubkey, signEvent: (t) => account.signEvent(t) };
  conn = await connect(address, user);
  await signIn(conn, user);
});
el.addEventListener('sigport-signout', () => call(conn.client, 'logout'));
```

sigport remembers the account; on page load read `el.sigport?.getState().active`. In React, render the tag in JSX and attach the listeners in a `useEffect` with a ref.

**C. Plain applesauce** (`applesauce-signers`): `new ExtensionSigner()` for a NIP-07 extension, or `await NostrConnectSigner.fromBunkerURI(uri)` for a `bunker://` link. Both have `getPublicKey()` and `signEvent()`.

## 8. Admin tools (optional)

Only for accounts with `admin: 1` (and `owner: 1` for accounts); others get `Administrator required` or `Server owner required`. Arguments and results are in the full spec.

- Admin: `admin_jobs_list`, `admin_jobs_get`, `admin_jobs_cancel` (every account's jobs), `admin_printers_list`, `admin_printers_grant` (per-queue grants), `admin_stats` (overview), `admin_audit_list` (audit log).
- Owner: `admin_users_list`, `admin_users_get`, `admin_users_add`, `admin_users_update`, `admin_users_set_role`, `admin_users_remove`, `admin_invites_create` (a guest account for a key your app generates; send only the public key).

## 9. Rules

- Browser only; no HTTP endpoints exist. Never use the user's key as the CVM session key.
- Never store or log the user's secret key. Render `reason`, error texts and any server text as plain text, never HTML.
- Keep the server address in local storage so the user enters it once.
