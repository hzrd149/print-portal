// A real print server (the server's own tools and Portal) over an in-memory
// MCP link, with a fake CUPS. Nothing prints.
import { Database } from 'bun:sqlite';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { Portal, type BlobPolicy } from '../../server/src/portal.ts';
import { makeServer } from '../../server/src/cvm.ts';
import { NO_CAPABILITIES, type PrintOptions } from '../src/print-options.ts';
import type { ProofSigner } from '../src/client.ts';
import { mcpTransport, type NostrTransport } from '../src/nostr.ts';

export interface Submitted {
  printer: string;
  title: string;
  size: number;
  options: PrintOptions;
}

export function setup(opts: { blobs?: BlobPolicy | null; maxPending?: number } = {}) {
  const db = new Database(':memory:');
  const submitted: Submitted[] = [];
  const portal = new Portal(
    db,
    ['office', 'lab'],
    {
      submit: async (printer, title, document, _format, options) => {
        submitted.push({ printer, title, size: document.length, options: options ?? {} });
        return submitted.length;
      },
      formats: async () => ['text/plain'],
      capabilities: async () => ({ ...NO_CAPABILITIES, copies: 99 }),
      inspect: async (_id, _printer, _cupsId, cancel) => ({ status: cancel ? 'cancelled' : 'processing' }),
      finished: async () => new Map(),
    },
    opts.blobs ?? null,
    opts.maxPending,
  );
  const secret = generateSecretKey();
  const user = getPublicKey(secret);
  portal.setOwner(user);
  db.run("UPDATE users SET printers='office,lab', daily_jobs=50 WHERE pubkey=?", [user]);
  const serverKey = getPublicKey(generateSecretKey());
  const signer: ProofSigner & { signed: number } = {
    signed: 0,
    getPublicKey: async () => user,
    signEvent: async (template) => {
      signer.signed++;
      return finalizeEvent(template, secret);
    },
  };
  return { db, portal, serverKey, signer, submitted, user };
}

/** A fresh server instance on `portal` and a transport to it. */
export async function link(serverKey: string, portal: Portal, session = getPublicKey(generateSecretKey())) {
  const server = makeServer(portal, serverKey);
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  // Tests may set `meta.authPubkey` to stand in for a CEP-75 binding the transport verified.
  const meta: Record<string, unknown> = { clientPubkey: session };
  const transport: NostrTransport = mcpTransport(client, session, meta);
  return { server, transport, meta };
}
