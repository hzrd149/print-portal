/**
 * ContextVM over Nostr relays: the transport browsers, Bun, Deno and Node use.
 * The SDK (`@contextvm/sdk`) loads on first use, so importing this module
 * stays cheap.
 *
 * @example
 * ```ts
 * import { prepare, watchJob } from "@print-portal/client";
 * import { parseServerAddress } from "@print-portal/client/address";
 * import { connect } from "@print-portal/client/nostr";
 *
 * const server = parseServerAddress("nprofile1…");
 * const client = await connect(server, signer); // signer: { getPublicKey, signEvent }
 * await client.login();
 * const job = await client.print(await prepare(bytes), { printer: "office" });
 * for await (const state of watchJob(client, job.id)) console.log(state.status);
 * await client.logout();
 * ```
 *
 * @module
 */
import type { Client } from '@contextvm/mcp-sdk/client/index.js';
import type { Transport as McpTransport } from '@contextvm/mcp-sdk/shared/transport.js';
import type { NostrSigner, RelayHandler } from '@contextvm/sdk/core';
import { PrintClient, type ProofSigner, type ToolCallResult, type Transport } from './client.ts';
import type { ServerRef } from './protocol.ts';

/** Options for `nostrTransport` and `connect`. */
export interface NostrTransportOptions {
  /**
   * The CVM session key the transport signs and encrypts with (needs NIP-44).
   * A throwaway `PrivateKeySigner` by default; it is not the user's key.
   */
  sessionSigner?: NostrSigner;
  /** The relay pool; by default one on the server's relays. */
  relayPool?: RelayHandler;
  /** The MCP client name the server sees, e.g. 'print-portal-web'. */
  clientName?: string;
  /** The MCP client version; defaults to this package's version. */
  clientVersion?: string;
}

/** A transport over an MCP client whose session key is known. */
export interface NostrTransport extends Transport {
  /** The session pubkey (hex) the server sees. */
  readonly session: string;
  /** The underlying MCP client, e.g. for `listTools`. */
  readonly client: McpClient;
  /** Close the MCP client and its relay connections. */
  close(): Promise<void>;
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
  const signer = options.sessionSigner ?? new PrivateKeySigner();
  const transport = new NostrClientTransport({
    signer,
    relayHandler: options.relayPool ?? new ApplesauceRelayPool(server.relays ?? []),
    serverPubkey: server.pubkey,
    encryptionMode: EncryptionMode.REQUIRED,
    logLevel: 'error',
  });
  const client = new Client({
    name: options.clientName ?? 'print-portal-client',
    version: options.clientVersion ?? '0.3.1',
  });
  await client.connect(transport as McpTransport);
  return mcpTransport(client, await signer.getPublicKey());
}

/** Connect over Nostr and wrap the transport in a `PrintClient` (not signed in yet: call `login()`). */
export async function connect(
  server: ServerRef,
  signer: ProofSigner,
  options?: NostrTransportOptions,
): Promise<PrintClient> {
  return new PrintClient(server, await nostrTransport(server, options), signer);
}
