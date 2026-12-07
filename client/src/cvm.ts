// Deprecated: the old entry point, kept while the website and its tests move
// to `PrintClient` from the core and `nostrTransport` from `./nostr`.
import type { Transport } from './client.ts';
import { mcpTransport, nostrTransport, type McpClient } from './nostr.ts';
import type { ServerRef } from './protocol.ts';

export * from './client.ts';

/** @deprecated An MCP connection plus the session pubkey the server sees for it; use a `Transport`. */
export interface Link {
  client: McpClient;
  /** The CVM session pubkey (the key the transport signs with). */
  session: string;
  /** Extra `_meta` for every call; tests use it to stand in for the transport's injected client pubkey. */
  meta?: Record<string, unknown>;
  close(): Promise<void>;
}

/** @deprecated Use `nostrTransport` options. */
export interface ConnectOptions {
  clientName?: string;
  clientVersion?: string;
}

/** @deprecated A `Transport` over a `Link`. It reads `link.client` on every call, so swapping it takes effect. */
export function linkTransport(link: Link): Transport {
  return {
    session: link.session,
    call: (name, args, opts) => mcpTransport(link.client, link.session, link.meta).call(name, args, opts),
    close: () => link.close(),
  };
}

/** @deprecated Use `nostrTransport` from `@print-portal/client/nostr`. */
export async function connectNostr(server: ServerRef, options: ConnectOptions = {}): Promise<Link> {
  const transport = await nostrTransport(server, options);
  return {
    client: transport.client,
    session: transport.session,
    close: () => transport.close(),
  };
}
