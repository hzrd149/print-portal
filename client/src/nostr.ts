/**
 * ContextVM over Nostr relays: the transport browsers, Bun, Deno and Node use.
 * The SDK (`@contextvm/sdk`) loads on first use, so importing this module
 * stays cheap.
 *
 * @example
 * ```ts
 * import { prepare } from "@print-portal/client";
 * import { parseServerAddress } from "@print-portal/client/address";
 * import { connect } from "@print-portal/client/nostr";
 *
 * const server = parseServerAddress("nprofile1…");
 * const client = await connect(server, signer); // signer: { getPublicKey, signEvent }
 * await client.login(); // CEP-75 when the server supports it, else the legacy proof
 * const job = await client.print(await prepare(bytes), { printer: "office" });
 * for await (const state of client.watch(job.id)) console.log(state.status);
 * await client.logout();
 * ```
 *
 * @module
 */
import type { Client } from '@contextvm/mcp-sdk/client/index.js';
import type { Transport as McpTransport } from '@contextvm/mcp-sdk/shared/transport.js';
import type { NostrSigner, RelayHandler } from '@contextvm/sdk/core';
import { npubEncode } from 'nostr-tools/nip19';
import { PrintClient, type ProofSigner, type ToolCallResult, type Transport } from './client.ts';
import type { ServerRef } from './protocol.ts';

/** Options for `nostrTransport` and `connect`. */
export interface NostrTransportOptions {
  /**
   * The CVM session key the transport signs and encrypts with (needs NIP-44).
   * A throwaway `PrivateKeySigner` by default; it is not the user's key.
   */
  sessionSigner?: NostrSigner;
  /**
   * The session key's secret, hex, when `sessionSigner` is not given: reuse a
   * key the server still holds a sign-in for (a CEP-75 binding until its
   * expiry, or a legacy session) to sign in again with no prompt, e.g. after a
   * page reload. Store it no longer than that sign-in lasts.
   */
  sessionKey?: string;
  /** The relay pool; by default one on the server's relays. */
  relayPool?: RelayHandler;
  /** The MCP client name the server sees, e.g. 'print-portal-web'. */
  clientName?: string;
  /** The MCP client version; defaults to this package's version. */
  clientVersion?: string;
  /**
   * CEP-75: the user's signer authorizes the session key for the server (one
   * kind-27519 event), and the transport renews it in the background. Without
   * it, or against a server that does not advertise CEP-75, `PrintClient.login`
   * sends the legacy kind-21316 proof. `connect` sets it to its signer.
   */
  authorization?: AuthorizationOptions;
}

/** CEP-75 options for `nostrTransport`. */
export interface AuthorizationOptions {
  /** The user's signer; here it signs only kind-27519 authorizations. */
  signer: ProofSigner;
  /** How long one authorization lasts, in seconds (the server may cap it); 24 hours by default. */
  lifetimeSeconds?: number;
  /**
   * The server's CEP-75 advertisement (`transport.authorization()`) remembered
   * from an earlier connection with the same `sessionKey`. A ContextVM server
   * announces CEP-75 only in its first reply to a session key, so a transport
   * that reuses one does not hear it again; without this, `login` would send
   * the legacy proof instead of checking the binding the server still holds.
   */
  serverSupport?: 'required' | 'optional';
}

/** How long a CEP-75 authorization asks to last: 24 hours, the print server's maximum. */
export const AUTHORIZATION_LIFETIME_SECONDS = 86_400;

/** A transport over an MCP client whose session key is known. */
export interface NostrTransport extends Transport {
  /** The session pubkey (hex) the server sees. */
  readonly session: string;
  /** The underlying MCP client, e.g. for `listTools`. */
  readonly client: McpClient;
  /** Close the MCP client and its relay connections. */
  close(): Promise<void>;
}

/** The text the user's signer shows for a CEP-75 authorization. */
function describeAuthorization(ctx: { serverPubkey: string; serverName?: string; exp: number }): string {
  const npub = npubEncode(ctx.serverPubkey);
  const server = ctx.serverName
    ? `"${ctx.serverName}" (${npub.slice(0, 12)}…${npub.slice(-6)})`
    : `${npub.slice(0, 12)}…${npub.slice(-6)}`;
  const until = new Date(ctx.exp * 1000).toISOString().replace('T', ' ').slice(0, 16);
  return `Sign in to Print Portal on print server ${server} until ${until} UTC`;
}

/** The part of an MCP `Client` the transport uses. */
export type McpClient = Pick<Client, 'callTool' | 'close'>;

/** Carry tool calls over an already connected MCP client (an in-memory link in tests). */
export function mcpTransport(
  client: McpClient,
  session: string,
  /** Extra `_meta` for every call; tests use it to stand in for the transport's injected client pubkey. */
  meta?: Record<string, unknown>,
): NostrTransport {
  return {
    session,
    client,
    async call(name, args, { timeoutMs }) {
      const result = await client.callTool({ name, arguments: args, ...(meta ? { _meta: meta } : {}) }, undefined, {
        timeout: timeoutMs,
      });
      return result as ToolCallResult;
    },
    close: () => client.close(),
  };
}

/** Connect to a print server over Nostr relays, encrypted (NIP-44 gift wraps required). */
export async function nostrTransport(server: ServerRef, options: NostrTransportOptions = {}): Promise<NostrTransport> {
  const [{ Client }, { NostrClientTransport }, { PrivateKeySigner }, { ApplesauceRelayPool }, { EncryptionMode }] =
    await Promise.all([
      import('@contextvm/mcp-sdk/client/index.js'),
      import('@contextvm/sdk/transport'),
      import('@contextvm/sdk/signer'),
      import('@contextvm/sdk/relay'),
      import('@contextvm/sdk/core'),
    ]);
  const signer = options.sessionSigner ?? new PrivateKeySigner(options.sessionKey);
  const transport = new NostrClientTransport({
    signer,
    relayHandler: options.relayPool ?? new ApplesauceRelayPool(server.relays ?? []),
    serverPubkey: server.pubkey,
    encryptionMode: EncryptionMode.REQUIRED,
    logLevel: 'error',
    ...(options.authorization
      ? {
          authorization: {
            signer: options.authorization.signer,
            lifetimeSeconds: options.authorization.lifetimeSeconds ?? AUTHORIZATION_LIFETIME_SECONDS,
            describe: describeAuthorization,
          },
        }
      : {}),
  });
  const client = new Client({
    name: options.clientName ?? 'print-portal-client',
    version: options.clientVersion ?? '0.4.1',
  });
  await client.connect(transport as McpTransport);
  const base = mcpTransport(client, await signer.getPublicKey());
  if (!options.authorization) return base;
  return {
    ...base,
    // Learned from the server's reply to `initialize`, so known by now (unless
    // the session key is reused: the server announces it once per key).
    authorization: () => transport.getServerAuthorizationSupport() ?? options.authorization?.serverSupport,
    authorize: () => transport.authorize(),
  };
}

/**
 * Connect over Nostr and wrap the transport in a `PrintClient` (not signed in
 * yet: call `login()`). CEP-75 is on, with `signer` as the authorization
 * signer, unless `options.authorization` replaces it (pass `undefined` for the
 * legacy proof only).
 */
export async function connect(
  server: ServerRef,
  signer: ProofSigner,
  options: NostrTransportOptions = {},
): Promise<PrintClient> {
  const transport = await nostrTransport(server, { authorization: { signer }, ...options });
  return new PrintClient(server, transport, signer);
}
