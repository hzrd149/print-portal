// CEP-75 end to end: the real server tools behind NostrServerTransport, and
// `connect`/`nostrTransport` on the client, over an in-memory relay bus
// (encrypted gift wraps and all). Nothing prints and no socket opens.
import { afterEach, expect, test } from 'bun:test';
import { NostrServerTransport } from '@contextvm/sdk/transport';
import { PrivateKeySigner } from '@contextvm/sdk/signer';
import { EncryptionMode, type RelayHandler } from '@contextvm/sdk/core';
import { matchFilters, type Event, type Filter } from 'nostr-tools';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { makeServer } from '../../server/src/cvm.ts';
import { AUTHORIZATION_KIND, PROOF_KIND, type ProofSigner } from '../src/index.ts';
import { connect, nostrTransport } from '../src/nostr.ts';
import { PrintClient } from '../src/client.ts';
import { setup } from './harness.ts';

/** One in-memory relay: every handler on it sees every event published after it subscribed. */
class Bus {
  subs = new Set<{ filters: Filter[]; onEvent: (event: Event) => void }>();
  publish(event: Event) {
    for (const sub of [...this.subs]) if (matchFilters(sub.filters, event)) queueMicrotask(() => sub.onEvent(event));
  }
  handler(): RelayHandler {
    const mine = new Set<{ filters: Filter[]; onEvent: (event: Event) => void }>();
    return {
      connect: async () => {},
      disconnect: async () => {
        for (const sub of mine) this.subs.delete(sub);
      },
      publish: async (event) => this.publish(event as Event),
      subscribe: async (filters, onEvent, onEose) => {
        const sub = { filters: filters as Filter[], onEvent: onEvent as (event: Event) => void };
        mine.add(sub);
        this.subs.add(sub);
        onEose?.();
        return () => {
          mine.delete(sub);
          this.subs.delete(sub);
        };
      },
      unsubscribe: () => {
        for (const sub of mine) this.subs.delete(sub);
        mine.clear();
      },
      getRelayUrls: () => ['memory://bus'],
    };
  }
}

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close().catch(() => {});
});

/** The real print server on a bus, with or without CEP-75. */
async function serve(cep75: boolean) {
  const env = setup();
  const bus = new Bus();
  const secret = generateSecretKey();
  const serverKey = getPublicKey(secret);
  let transport: NostrServerTransport | undefined;
  const server = makeServer(env.portal, serverKey, {
    endSession: (key) => transport?.endAuthorizationBinding(key),
    endUser: (key) => transport?.endAuthorizationForIdentity(key),
  });
  transport = new NostrServerTransport({
    signer: new PrivateKeySigner(Buffer.from(secret).toString('hex')),
    relayHandler: bus.handler(),
    encryptionMode: EncryptionMode.REQUIRED,
    injectClientPubkey: true,
    isAnnouncedServer: false,
    publishRelayList: false,
    bootstrapRelayUrls: [],
    logLevel: 'silent',
    ...(cep75
      ? {
          authorization: {
            mode: 'optional' as const,
            maxLifetimeSeconds: 86_400,
            isDirectIdentity: (k: string) => env.portal.isActive(k),
          },
        }
      : {}),
  });
  await server.connect(transport);
  cleanup.push(() => server.close());
  const ref = { pubkey: serverKey, relays: [] };
  return { ...env, bus, ref, transport };
}

/** Wrap a signer to record the kinds it signs, and optionally refuse one. */
function recording(signer: ProofSigner, refuse?: number) {
  const kinds: number[] = [];
  const wrapped: ProofSigner = {
    getPublicKey: () => signer.getPublicKey(),
    signEvent: async (template) => {
      kinds.push(template.kind);
      if (template.kind === refuse) throw Error('User rejected the request');
      return signer.signEvent(template);
    },
  };
  return { kinds, signer: wrapped };
}

test('connect signs in with one CEP-75 authorization and no legacy proof', async () => {
  const { bus, ref, signer, user, transport } = await serve(true);
  const rec = recording(signer);
  const client = await connect(ref, rec.signer, { relayPool: bus.handler() });
  cleanup.push(async () => client.transport.close?.());
  expect(client.transport.authorization?.()).toBe('optional');
  const steps: string[] = [];
  const account = await client.login((s) => steps.push(s));
  expect(steps).toEqual(['contact', 'sign', 'verify']);
  expect(account).toMatchObject({ pubkey: user, owner: 1 });
  expect(rec.kinds).toEqual([AUTHORIZATION_KIND]);
  expect((await client.call('printers_list')).printers).toEqual(['office', 'lab']);
  const session = client.transport.session!;
  expect(transport.getAuthorizedIdentity(session)).toBe(user);
  // logout ends the binding on the server.
  await client.logout();
  expect(transport.getAuthorizedIdentity(session)).toBeUndefined();
}, 20_000);

test('against a server without CEP-75 the client falls back to the legacy proof', async () => {
  const { bus, ref, signer, user } = await serve(false);
  const rec = recording(signer);
  const client = await connect(ref, rec.signer, { relayPool: bus.handler() });
  cleanup.push(async () => client.transport.close?.());
  expect(client.transport.authorization?.()).toBeUndefined();
  expect((await client.login()).pubkey).toBe(user);
  expect(rec.kinds).toEqual([PROOF_KIND]);
}, 20_000);

test('direct identity: a session key that is the user signs in with no prompt', async () => {
  const server = await serve(true);
  // An account whose secret this test holds, so it can be the session key too.
  const own = generateSecretKey();
  const ownKey = getPublicKey(own);
  server.portal.edit(server.user, ownKey, { create: true, printers: ['office'] });
  const rec = recording({
    getPublicKey: async () => ownKey,
    signEvent: () => Promise.reject(Error('no prompt expected')),
  });
  const transport = await nostrTransport(server.ref, {
    relayPool: server.bus.handler(),
    sessionSigner: new PrivateKeySigner(Buffer.from(own).toString('hex')),
    authorization: { signer: rec.signer },
  });
  cleanup.push(() => transport.close());
  const client = new PrintClient(server.ref, transport, rec.signer);
  expect((await client.login()).pubkey).toBe(ownKey);
  expect(rec.kinds).toEqual([]);
  expect((await client.call('printers_list')).printers).toEqual(['office']);
}, 20_000);

test('a declined authorization falls back to the legacy proof against an optional server', async () => {
  const { bus, ref, signer, user } = await serve(true);
  const rec = recording(signer, AUTHORIZATION_KIND);
  const client = await connect(ref, rec.signer, { relayPool: bus.handler() });
  cleanup.push(async () => client.transport.close?.());
  expect((await client.login()).pubkey).toBe(user);
  expect(rec.kinds).toEqual([AUTHORIZATION_KIND, PROOF_KIND]);
  expect((await client.call('printers_list')).printers).toEqual(['office', 'lab']);
}, 20_000);

test('a signer failure that is not a decline also falls back to the legacy proof', async () => {
  const { bus, ref, signer, user } = await serve(true);
  const kinds: number[] = [];
  const flaky: ProofSigner = {
    getPublicKey: () => signer.getPublicKey(),
    signEvent: async (template) => {
      kinds.push(template.kind);
      if (template.kind === AUTHORIZATION_KIND) throw Error('bunker relay timed out');
      return signer.signEvent(template);
    },
  };
  const client = await connect(ref, flaky, { relayPool: bus.handler() });
  cleanup.push(async () => client.transport.close?.());
  expect((await client.login()).pubkey).toBe(user);
  expect(kinds).toEqual([AUTHORIZATION_KIND, PROOF_KIND]);
}, 20_000);

test('a client-supplied authPubkey is stripped: it signs no one in', async () => {
  const { bus, ref, user } = await serve(true);
  const transport = await nostrTransport(ref, { relayPool: bus.handler() });
  cleanup.push(() => transport.close());
  const result = await transport.client.callTool({ name: 'auth_account', arguments: {}, _meta: { authPubkey: user } });
  expect(result.isError).toBe(true);
  expect(result.content).toEqual([{ type: 'text', text: 'Sign in again' }]);
}, 20_000);

test('a reused sessionKey signs in again with no prompt while the server holds its binding', async () => {
  const { bus, ref, signer, user, transport: server } = await serve(true);
  const sessionKey = Buffer.from(generateSecretKey()).toString('hex');
  const first = recording(signer);
  const a = await connect(ref, first.signer, { relayPool: bus.handler(), sessionKey });
  expect((await a.login()).pubkey).toBe(user);
  expect(first.kinds).toEqual([AUTHORIZATION_KIND]);
  // The server announces CEP-75 only to the first connection with a key, so keep it with the key.
  const support = await a.transport.authorization?.();
  expect(support).toBe('optional');
  // A page reload: the old transport goes away without logging out.
  await a.transport.close?.();
  // The new client's `initialize` matches the old one byte for byte; signed in
  // the same second it would be the same event, which the server drops as a replay.
  await Bun.sleep(1100);

  const again = recording({
    getPublicKey: () => signer.getPublicKey(),
    signEvent: () => Promise.reject(Error('no prompt expected')),
  });
  const b = await connect(ref, again.signer, {
    relayPool: bus.handler(),
    sessionKey,
    authorization: { signer: again.signer, serverSupport: support },
  });
  cleanup.push(async () => b.transport.close?.());
  expect(b.transport.session).toBe(a.transport.session);
  expect((await b.login()).pubkey).toBe(user);
  expect(again.kinds).toEqual([]);
  expect((await b.call('printers_list')).printers).toEqual(['office', 'lab']);
  expect(server.getAuthorizedIdentity(b.transport.session!)).toBe(user);
}, 20_000);
