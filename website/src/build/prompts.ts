// "Build your own client": the prompts handed to AI app builders, filled from
// the one maintained guide (context.md). Pure and free of Vite or DOM APIs:
// vite.config.ts imports it too, to publish the generic guide at build time.

/** Where the server's nprofile goes in the guide and the prompts. */
export const SERVER_PLACEHOLDER = '{{SERVER_NPROFILE}}';
/** Where the hosted guide's URL goes in the linked prompt. */
const CONTEXT_URL_PLACEHOLDER = '{{CONTEXT_URL}}';

/** What stands in for the address when it is left out: the app asks for it instead. */
export const GENERIC_SERVER =
  'not given here. Let the user paste their server nprofile (or 64-hex pubkey) into the app, and remember it in local storage.';

/** The guide's path under the site's base, also published as llms.txt. */
export const CONTEXT_PATH = 'build/context.md';
export const LLMS_PATH = 'llms.txt';

/**
 * The public site. Prompts name its copy of the guide, whatever origin the
 * app runs on: AI builders fetch it from outside, so a dev or preview origin
 * would not do.
 */
export const PUBLIC_SITE = 'https://print-portal.ink/';
export const PUBLIC_GUIDE_URL = `${PUBLIC_SITE}${CONTEXT_PATH}`;

/** Replit's prefill takes up to 50,000 characters before compression. */
export const REPLIT_MAX_PROMPT = 50_000;
export const REPLIT_URL = 'https://replit.com/';
export const SHAKESPEARE_URL = 'https://shakespeare.diy/';
/** The public protocol spec (also linked from the guide itself and from components/landing/links.ts). */
export const SPEC_URL = 'https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md';

/** Puts the server address (an nprofile, in backticks) into the text, or the generic instruction when there is none. */
export function fillServer(text: string, nprofile?: string | null): string {
  const value = nprofile ? `\`${nprofile}\`` : GENERIC_SERVER;
  return text.split(SERVER_PLACEHOLDER).join(value);
}

/** The short starter prompt: it links the hosted guide, for builders that can open links. */
const LINKED_PROMPT = `Build a web app that prints documents on my Print Portal server.

The server is a ContextVM server: an MCP server reached over Nostr relays with encrypted messages, and no HTTP API.
Server address: ${SERVER_PLACEHOLDER}

Before writing code, read the integration guide and follow it exactly (tool names, arguments, the login proof and the limits are a protocol):
${CONTEXT_URL_PLACEHOLDER}

The app should:
- let me sign in with Nostr: reuse the project's existing Nostr login if it has one, else sigport (@sigport/elements) or a NIP-07 extension;
- use the @print-portal/client library from JSR (npx jsr add @print-portal/client): PrintClient with nostrTransport from @print-portal/client/nostr connects over ContextVM with a throwaway session key and signs in with a CEP-75 authorization (authorization: { signer }), or the legacy kind-21316 proof on older servers;
- list my printers, let me pick or drop a file (PDF, images, text), choose the options the printer supports, upload it in 12 KiB chunks and submit the job;
- show my jobs and their live status, with cancel.

Keep it a single-page browser app, friendly and mobile-first.`;

/** The condensed prompt with the essentials inline, for builders that cannot open links. */
const INLINE_PROMPT = `Build a browser app that prints on my Print Portal server, a ContextVM (MCP over Nostr) server with no HTTP API.
Server address: ${SERVER_PLACEHOLDER}

Easiest: the @print-portal/client package from JSR (npx jsr add @print-portal/client) does all of the below: client = new PrintClient(server, await nostrTransport(server, { authorization: { signer: userSigner } }) /* from @print-portal/client/nostr */, userSigner); await client.login(); job = await client.print(await prepare(bytes), { printer }); for await (const j of client.watch(job.id)) show(j.status). parseServerAddress is in @print-portal/client/address.

Without it: use @contextvm/sdk@npm:@hzrd149/contextvm-sdk@0.15.0-cep75.0 and @contextvm/mcp-sdk@^1.30.1 (import Client from @contextvm/mcp-sdk/client/index.js). Connect with NostrClientTransport({ signer: new PrivateKeySigner() /* throwaway session key */, relayHandler: new ApplesauceRelayPool(relays from the nprofile), serverPubkey, encryptionMode: EncryptionMode.REQUIRED, authorization: { signer: userSigner, lifetimeSeconds: 86400 } }). Results: structuredContent; on isError show content[0].text.

Sign in with CEP-75 when transport.getServerAuthorizationSupport() is set: await transport.authorize() (the user signs one kind-27519 authorization, 24 h), then auth_account {} → Account. When authorize() is false or throws, or without support, use the legacy login: auth_challenge {} → {session, challenge, server}; the user's Nostr signer signs kind 21316, content "", tags [["p",server],["session",session],["challenge",challenge],["alt","Print Portal login"]]; then login {proof} on the same connection. On "Sign in again", sign in again and retry.

Print: printers_list {} → {printers, formats, options, max_pending_uploads}; id = crypto.randomUUID(); uploads_begin {id, size (≤ 2 MiB), digest (sha256 hex)} → {positions}; uploads_put {id, pos, data (base64)} per 12288-byte chunk at pos 0, 12288, …, skipping stored positions; jobs_submit {id, printer, options?} → Job; poll jobs_get {id} until status is completed, cancelled, failed or rejected. Never resubmit under a new id. Also jobs_list {offset?} and jobs_cancel {id}.

Sign-in: the project's own Nostr login if any, else @sigport/elements (<sigport-button>; the sigport-signin event's detail.account has signEvent) or a NIP-07 extension.`;

/** The short prompt that links the hosted guide (the public site's copy unless told otherwise). */
export function linkedPrompt(nprofile?: string | null, contextUrl = PUBLIC_GUIDE_URL): string {
  return fillServer(LINKED_PROMPT, nprofile).split(CONTEXT_URL_PLACEHOLDER).join(contextUrl);
}

/** The condensed prompt with no link. */
export function inlinePrompt(nprofile?: string | null): string {
  return fillServer(INLINE_PROMPT, nprofile);
}

/** The guide itself with the address filled in (or left generic). */
export function fullContext(context: string, nprofile?: string | null): string {
  return fillServer(context, nprofile);
}

/** The prompt Replit gets: one instruction line plus the whole guide, so it needs no link. */
export function replitPrompt(context: string, nprofile?: string | null): string {
  return `Build a browser app that prints on my Print Portal server. Follow this integration guide exactly.\n\n${fullContext(context, nprofile)}`;
}

/** Joins the site's base URL (origin plus base path) with a path under it. */
export function siteUrl(site: string, path = ''): string {
  return `${site.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** llms.txt: a short index in the llmstxt.org shape, then the guide. */
export function llmsText(context: string): string {
  return `# Print Portal

> A private print service: a ContextVM (MCP over Nostr) server attached to a CUPS printer, reached over Nostr relays with end-to-end encryption and no HTTP API. Only allowlisted Nostr accounts may print.

## Docs

- [Build a Print Portal client](${PUBLIC_GUIDE_URL}): the integration guide below, for AI app builders and developers
- [CVM interface spec](${SPEC_URL}): every tool, argument, result and error

---

${fullContext(context)}`;
}
