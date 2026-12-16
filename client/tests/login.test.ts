// How `PrintClient.login` picks between CEP-75 and the legacy proof, against
// the real server tools over an in-memory MCP link. The fake transport stands
// in for NostrServerTransport's CEP-75 binding by setting `_meta.authPubkey`.
import { expect, test } from 'bun:test';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { makeServer } from '../../server/src/cvm.ts';
import type { Portal } from '../../server/src/portal.ts';
import { AUTHORIZATION_DECLINED, PrintClient, type ProofSigner, type Transport } from '../src/client.ts';
import { PROOF_KIND } from '../src/protocol.ts';
import { mcpTransport } from '../src/nostr.ts';
import { setup } from './harness.ts';

/** A transport to a fresh server whose `authorize()` binds `user` (when `accept`) like CEP-75. */
async function cep75Link(
  serverKey: string,
  portal: Portal,
  user: string,
  opts: { advertise?: 'optional' | 'required'; accept?: boolean; session?: string } = {},
) {
  const { advertise = 'optional', accept = true, session = getPublicKey(generateSecretKey()) } = opts;
  const ended: string[] = [];
  const meta: Record<string, unknown> = { clientPubkey: session };
  // Direct identity: the transport key is itself the user.
  if (session === user) meta.authPubkey = user;
  const server = makeServer(portal, serverKey, {
    endSession: (key) => {
      ended.push(key);
      if (key === session && session !== user) delete meta.authPubkey;
    },
    endUser: () => {},
  });
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  let authorized = 0;
  const transport: Transport = {
    ...mcpTransport(client, session, meta),
    authorization: () => advertise,
    authorize: async () => {
      authorized++;
      if (accept) meta.authPubkey = user;
      return accept;
    },
  };
  return { transport, meta, ended, authorized: () => authorized };
}

test('CEP-75: login authorizes once, then auth_account names the user', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user);
  const print = new PrintClient({ pubkey: serverKey }, link.transport, signer);
  const steps: string[] = [];
  const account = await print.login((s) => steps.push(s));
  expect(steps).toEqual(['contact', 'sign', 'verify']);
  expect(account).toMatchObject({ pubkey: user, owner: 1 });
  expect(link.authorized()).toBe(1);
  expect(signer.signed).toBe(0); // No legacy proof.
  expect((await print.call('printers_list')).printers).toEqual(['office', 'lab']);

  // The server lost the binding (a restart, or 24 hours passed): the next call authorizes again.
  delete link.meta.authPubkey;
  expect((await print.call('jobs_list')).jobs).toEqual([]);
  expect(link.authorized()).toBe(2);

  await print.logout();
  expect(link.ended).toEqual([link.transport.session!]);
});

test('CEP-75: a binding the server still holds, or a direct identity, needs no prompt', async () => {
  const { portal, serverKey, signer, user } = setup();
  const direct = await cep75Link(serverKey, portal, user, { session: user });
  const account = await new PrintClient({ pubkey: serverKey }, direct.transport, signer).login();
  expect(account.pubkey).toBe(user);
  expect(direct.authorized()).toBe(0);
  expect(signer.signed).toBe(0);
});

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

test('CEP-75: a failed authorization against an optional server falls back to the legacy proof', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user, { accept: false });
  const rec = recording(signer);
  const print = new PrintClient({ pubkey: serverKey }, link.transport, rec.signer);
  const steps: string[] = [];
  expect((await print.login((s) => steps.push(s))).pubkey).toBe(user);
  expect(steps).toEqual(['contact', 'sign', 'sign', 'verify']);
  expect(link.authorized()).toBe(1);
  expect(rec.kinds).toEqual([PROOF_KIND]);
  expect((await print.call('printers_list')).printers).toEqual(['office', 'lab']);
  // Later sign ins on this client go straight to the legacy proof.
  await print.login();
  expect(link.authorized()).toBe(1);
  expect(rec.kinds).toEqual([PROOF_KIND, PROOF_KIND]);
});

test('CEP-75: an authorize() that throws also falls back to the legacy proof', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user);
  link.transport.authorize = () => Promise.reject(Error('ping timed out'));
  const print = new PrintClient({ pubkey: serverKey }, link.transport, signer);
  expect((await print.login()).pubkey).toBe(user);
  expect(signer.signed).toBe(1);
});

test('CEP-75: when the fallback proof is refused too, the legacy signer error surfaces', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user, { accept: false });
  const rec = recording(signer, PROOF_KIND);
  const print = new PrintClient({ pubkey: serverKey }, link.transport, rec.signer);
  await expect(print.login()).rejects.toThrow('User rejected the request');
  expect(print.account).toBeUndefined();
});

test('CEP-75: a server that requires it gets no fallback: the fixed error', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user, { accept: false, advertise: 'required' });
  const print = new PrintClient({ pubkey: serverKey }, link.transport, signer);
  await expect(print.login()).rejects.toThrow(AUTHORIZATION_DECLINED);
  expect(signer.signed).toBe(0);
  expect(print.account).toBeUndefined();
});

test('without a server advertisement the legacy proof signs in, even when the transport can authorize', async () => {
  const { portal, serverKey, signer, user } = setup();
  const link = await cep75Link(serverKey, portal, user);
  link.transport.authorization = () => undefined;
  const kinds: number[] = [];
  const counting = {
    ...signer,
    signEvent: (t: Parameters<typeof signer.signEvent>[0]) => (kinds.push(t.kind), signer.signEvent(t)),
  };
  const account = await new PrintClient({ pubkey: serverKey }, link.transport, counting).login();
  expect(account.pubkey).toBe(user);
  expect(kinds).toEqual([PROOF_KIND]);
  expect(link.authorized()).toBe(0);
});
