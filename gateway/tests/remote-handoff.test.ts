import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { PrintClient, type ProofSigner } from '@print-portal/client';
import { mcpTransport } from '@print-portal/client/nostr';
import type { ServerRef } from '@print-portal/client/address';
import { NO_CAPABILITIES, type PrintOptions } from '@print-portal/client/print-options';
import { makeServer } from '../../server/src/cvm';
import { Portal } from '../../server/src/portal';
import { GatewayCore } from '../src/core';

test.skipIf(process.platform !== 'linux')(
  'recovers a lost submit reply against the real Portal without a second CUPS handoff',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'portal-gateway-handoff-'));
    const db = new Database(':memory:');
    const handoffs: { queue: string; uuid: string; options?: PrintOptions }[] = [];
    const portal = new Portal(db, ['office'], {
      submit: async (queue, uuid, _bytes, _format, options) => {
        handoffs.push({ queue, uuid, options });
        return handoffs.length;
      },
      formats: async () => ['application/pdf'],
      capabilities: async () => ({ ...NO_CAPABILITIES, copies: 2 }),
      inspect: async () => ({ status: 'completed' }),
      finished: async () => new Map(),
    });
    const serverKey = getPublicKey(generateSecretKey());
    const lost = Promise.withResolvers<void>();
    const recovered = Promise.withResolvers<void>();
    async function connect(ref: ServerRef, signer: ProofSigner) {
      const owner = await signer.getPublicKey();
      portal.setOwner(owner);
      db.run("UPDATE users SET printers='office' WHERE pubkey=?", [owner]);
      const server = makeServer(portal, serverKey);
      const client = new Client({ name: 'gateway-handoff-test', version: '1' });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a);
      await client.connect(b);
      const session = getPublicKey(generateSecretKey());
      const remote = new PrintClient(ref, mcpTransport(client, session, { clientPubkey: session }), signer);
      await remote.login();
      return {
        pubkey: remote.pubkey.bind(remote),
        printers: remote.printers.bind(remote),
        upload: remote.upload.bind(remote),
        cancel: remote.cancel.bind(remote),
        submit: async (...args: Parameters<PrintClient['submit']>) => {
          await remote.submit(...args);
          lost.resolve();
          throw Error('Simulated lost response');
        },
        job: async (id: string) => {
          const result = await remote.job(id);
          recovered.resolve();
          return result;
        },
        close: async () => {
          await client.close();
          await server.close();
        },
      };
    }
    let core: GatewayCore | undefined;
    try {
      core = new GatewayCore(dir, connect);
      await core.addServer(serverKey, 'Remote');
      const [printer] = core.snapshot().printers;
      core.configurePrinter(printer.id, true, 'Office');
      const id = await core.submit(printer.id, new TextEncoder().encode('%PDF-1.4\n%%EOF\n'), { copies: 2 });
      await lost.promise;
      await core.close();
      core = undefined;
      core = new GatewayCore(dir, connect);
      await recovered.promise;
      // Shutdown drains the active reconciliation before inspecting durable state.
      await core.close();
      core = undefined;
      core = new GatewayCore(dir, connect);
      const job = core.getJob(id)!;
      expect(job.status).toBe('completed');
      expect(handoffs).toEqual([{ queue: 'office', uuid: job.uuid, options: { copies: 2 } }]);
      expect(readdirSync(join(dir, 'spool'))).toEqual([]);
    } finally {
      await core?.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
