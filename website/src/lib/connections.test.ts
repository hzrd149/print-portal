import { describe, expect, it, vi } from 'vitest';
import { AUTHORIZATION_DECLINED, type ProofSigner, type SignedEvent } from '@print-portal/client';
import { ConnectionPool, type Connector } from './connections';
import { describeProblem } from './errors';

const server = { pubkey: 'c'.repeat(64), relays: ['wss://relay.example.com'] };
const session = 'd'.repeat(64);
const user = 'e'.repeat(64);

const signer: ProofSigner = {
  getPublicKey: async () => user,
  signEvent: async (t) => ({ ...t, id: '0'.repeat(64), pubkey: user, sig: '0'.repeat(128) }) as SignedEvent,
};

/** A transport whose server answers each tool with `answers[name]` (an Error becomes an isError result). */
function fakeConnector(answers: Record<string, unknown>) {
  const closed = vi.fn();
  const calls: string[] = [];
  const connector: Connector = async () => ({
    session,
    call: async (name) => {
      calls.push(name);
      const answer = answers[name];
      if (answer instanceof Error) return { isError: true, content: [{ type: 'text', text: answer.message }] };
      return { structuredContent: answer, content: [{ type: 'text', text: JSON.stringify(answer) }] };
    },
    close: async () => closed(),
  });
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
  it('waits for a user, then signs in and checks printers_list', async () => {
    const { connector, calls } = fakeConnector(ok);
    const pool = new ConnectionPool(connector);
    pool.ensure(server);
    expect(pool.getSnapshot().connections.size).toBe(0);

    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    const conn = await settle(pool, server.pubkey);
    expect(conn.status).toBe('ready');
    expect(conn.account).toEqual(account);
    expect(calls).toEqual(['auth_challenge', 'login', 'printers_list']);

    pool.ensure(server);
    expect(calls).toHaveLength(3);
  });

  it('hands the client to afterLogin and is ready only once it succeeds', async () => {
    const { connector } = fakeConnector(ok);
    const afterLogin = vi.fn(async (client: { call(name: string): Promise<unknown> }) => client.call('printers_list'));
    const pool = new ConnectionPool(connector, afterLogin);
    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    expect((await settle(pool, server.pubkey)).status).toBe('ready');
    expect(afterLogin).toHaveBeenCalledWith(expect.anything(), server.pubkey, user);

    const failing = new ConnectionPool(
      fakeConnector({ ...ok, printers_list: Error('Printer list unavailable') }).connector,
    );
    failing.setUser({ pubkey: user, signer });
    failing.ensure(server);
    const conn = await settle(failing, server.pubkey);
    expect(conn.status).toBe('error');
    expect(conn.client).toBeUndefined();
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

  it('hands the connector the user and its signer', async () => {
    const { connector } = fakeConnector(ok);
    const spy = vi.fn(connector);
    const pool = new ConnectionPool(spy);
    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    await settle(pool, server.pubkey);
    expect(spy).toHaveBeenCalledWith(server, { pubkey: user, signer });
  });

  it('signs in with CEP-75 when the transport supports it, and explains a declined authorization', async () => {
    const { connector, calls } = fakeConnector({ ...ok, auth_account: Error('Sign in again') });
    const authorize = vi.fn(async () => false);
    const cep75: Connector = async (ref, u) => ({
      ...(await connector(ref, u)),
      authorization: () => 'optional',
      authorize,
    });
    const pool = new ConnectionPool(cep75);
    pool.setUser({ pubkey: user, signer });
    pool.ensure(server);
    const conn = await settle(pool, server.pubkey);
    expect(authorize).toHaveBeenCalledOnce();
    expect(calls[0]).toBe('auth_account');
    expect(calls).not.toContain('login');
    expect(conn.status).toBe('error');
    expect(conn.problem?.kind).toBe('signer');
    expect(conn.problem?.title).toBe("Your signer didn't authorize this connection");
    expect(conn.problem?.detail).toBe(AUTHORIZATION_DECLINED);
  });

  it('words a CEP-75 Authorization Required error like a declined authorization', () => {
    expect(describeProblem(Error('MCP error -32044: Authorization Required')).title).toBe(
      "Your signer didn't authorize this connection",
    );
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
