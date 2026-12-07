import { describe, expect, it, vi } from 'vitest';
import type { Link, ProofSigner, SignedEvent } from '@print-portal/client/cvm';
import { ConnectionPool, type Connector } from './connections';

const server = { pubkey: 'c'.repeat(64), relays: ['wss://relay.example.com'] };
const session = 'd'.repeat(64);
const user = 'e'.repeat(64);

const signer: ProofSigner = {
  getPublicKey: async () => user,
  signEvent: async (t) => ({ ...t, id: '0'.repeat(64), pubkey: user, sig: '0'.repeat(128) }) as SignedEvent,
};

/** A link whose server answers each tool with `answers[name]` (an Error becomes an isError result). */
function fakeConnector(answers: Record<string, unknown>) {
  const closed = vi.fn();
  const calls: string[] = [];
  const connector: Connector = async () => {
    const client = {
      callTool: async ({ name }: { name: string }) => {
        calls.push(name);
        const answer = answers[name];
        if (answer instanceof Error) return { isError: true, content: [{ type: 'text', text: answer.message }] };
        return { structuredContent: answer, content: [{ type: 'text', text: JSON.stringify(answer) }] };
      },
      close: async () => closed(),
    } as unknown as Link['client'];
    return { client, session, close: () => client.close() } satisfies Link;
  };
  return { connector, calls, closed };
}

const account = { pubkey: user, admin: 1, owner: 0, enabled: 1, printers: 'office', daily_jobs: 50 };
const ok = {
  auth_challenge: { session, challenge: 'x', server: server.pubkey },
  login: account,
  printers_list: { printers: ['office'], formats: { office: ['application/pdf'] }, options: {}, max_blob_bytes: 0 },
  logout: {},
};

async function settle(pool: ConnectionPool, pubkey: string) {
  await vi.waitFor(() => {
    const status = pool.getSnapshot().connections.get(pubkey)?.status;
    if (status !== 'ready' && status !== 'error') throw Error(`still ${status}`);
  });
  return pool.getSnapshot().connections.get(pubkey)!;
}

describe('ConnectionPool', () => {
  it('waits for a user, then signs in and loads printers', async () => {
    const { connector, calls } = fakeConnector(ok);
    const pool = new ConnectionPool(connector);
    pool.ensure(server);
    expect(pool.getSnapshot().connections.size).toBe(0);

    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    const conn = await settle(pool, server.pubkey);
    expect(conn.status).toBe('ready');
    expect(conn.account).toEqual(account);
    expect(conn.printers).toMatchObject({ printers: ['office'], max_blob_bytes: 0, max_pending_uploads: 3 });
    expect(calls).toEqual(['auth_challenge', 'login', 'printers_list']);

    pool.ensure(server);
    expect(calls).toHaveLength(3);
  });

  it('explains an allowlist refusal kindly', async () => {
    const { connector } = fakeConnector({ ...ok, login: Error('Account not enabled on this server') });
    const pool = new ConnectionPool(connector);
    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    const conn = await settle(pool, server.pubkey);
    expect(conn.status).toBe('error');
    expect(conn.problem?.kind).toBe('allowlist');
    expect(conn.problem?.title).toMatch(/allowlist/);
  });

  it('closes every connection when the account changes', async () => {
    const { connector, closed } = fakeConnector(ok);
    const pool = new ConnectionPool(connector);
    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    await settle(pool, server.pubkey);

    pool.setUser({ pubkey: 'f'.repeat(64), signer });
    expect(pool.getSnapshot().connections.size).toBe(0);
    expect(pool.getSnapshot().user).toBe('f'.repeat(64));
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });
});
