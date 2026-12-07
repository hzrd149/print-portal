// The print portal's protocol client against the real server tools over an
// in-memory MCP link, with a fake CUPS. Nothing prints.
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { CHUNK_BYTES } from '../src/protocol.ts';
import { PrintClient, type ProofSigner, type Transport } from '../src/client.ts';
import { link, setup } from './harness.ts';

test('signs in, uploads in chunks, resumes, submits, lists and cancels', async () => {
  const { portal, serverKey, signer, submitted, user } = setup();
  const { server, transport } = await link(serverKey, portal);
  const print = new PrintClient({ pubkey: serverKey }, transport, signer);
  await expect(print.call('printers_list')).rejects.toThrow('Sign in again');

  const steps: string[] = [];
  const account = await print.login((s) => steps.push(s));
  expect(steps).toEqual(['contact', 'sign', 'verify']);
  expect(account.pubkey).toBe(user);
  expect(signer.signed).toBe(1);

  const list = await print.call('printers_list');
  expect(list.printers).toEqual(['office', 'lab']);
  expect(list.formats.office).toEqual(['application/pdf', 'text/plain']);

  const bytes = new TextEncoder().encode('hello from cyberspace\n'.repeat(1200));
  expect(bytes.length).toBeGreaterThan(2 * CHUNK_BYTES);
  const doc = { id: crypto.randomUUID(), digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  const progress: number[] = [];
  await print.upload(doc, { kind: 'chunks', bytes }, (p) => progress.push(p));
  expect(progress.at(-1)).toBe(1);
  // A second pass skips every stored chunk.
  await print.upload(doc, { kind: 'chunks', bytes });

  const job = await print.submit(doc.id, 'office', { copies: 2 }, false);
  expect(job.printer).toBe('office');
  expect(submitted.map(({ title: _, ...s }) => s)).toEqual([
    { printer: 'office', size: bytes.length, options: { copies: 2 } },
  ]);
  // A retry returns the same job and never prints twice.
  expect((await print.submit(doc.id, 'office', { copies: 2 }, false)).id).toBe(job.id);
  expect(submitted.length).toBe(1);

  expect((await print.call('jobs_list', {})).jobs.map((j) => j.id)).toEqual([job.id]);
  expect((await print.call('jobs_cancel', { id: job.id })).status).toBe('cancelled');

  await print.logout();
  await server.close();
});

test('signs in again by itself when the server forgets the session', async () => {
  const { portal, serverKey, signer } = setup();
  const first = await link(serverKey, portal);
  let current = first.transport;
  // A restarted server has an empty session table but sees the same session key.
  const transport: Transport = { session: current.session, call: (...a) => current.call(...a) };
  const print = new PrintClient({ pubkey: serverKey }, transport, signer);
  await print.login();
  await first.server.close();
  const second = await link(serverKey, portal, current.session);
  current = second.transport;
  expect((await print.call('printers_list')).printers).toEqual(['office', 'lab']);
  expect(signer.signed).toBe(2);
  await second.server.close();
});

test('parallel calls after a lost session share one sign in', async () => {
  const { portal, serverKey, signer } = setup();
  const first = await link(serverKey, portal);
  let current = first.transport;
  const transport: Transport = { session: current.session, call: (...a) => current.call(...a) };
  const print = new PrintClient({ pubkey: serverKey }, transport, signer);
  await print.login();
  await first.server.close();
  const second = await link(serverKey, portal, current.session);
  current = second.transport;
  // Each would otherwise start its own login, and each challenge replaces the last.
  const lists = await Promise.all([1, 2, 3, 4].map(() => print.call('printers_list')));
  expect(lists.map((l) => l.printers)).toEqual(Array(4).fill(['office', 'lab']));
  expect(signer.signed).toBe(2);
  // The next lost session signs in again.
  await second.server.close();
  const third = await link(serverKey, portal, current.session);
  current = third.transport;
  await Promise.all([print.call('jobs_list', {}), print.call('printers_list')]);
  expect(signer.signed).toBe(3);
  await third.server.close();
});

test('refuses a proof from a signer that changed keys', async () => {
  const { portal, serverKey, signer } = setup();
  const { server, transport } = await link(serverKey, portal);
  const other = generateSecretKey();
  const swapped: ProofSigner = { getPublicKey: signer.getPublicKey, signEvent: async (t) => finalizeEvent(t, other) };
  await expect(new PrintClient({ pubkey: serverKey }, transport, swapped).login()).rejects.toThrow('different key');
  await server.close();
});

test('refuses a challenge for another session when the transport knows its own', async () => {
  const { portal, serverKey, signer } = setup();
  const { server, transport } = await link(serverKey, portal);
  const wrong: Transport = { session: 'f'.repeat(64), call: transport.call };
  await expect(new PrintClient({ pubkey: serverKey }, wrong, signer).login()).rejects.toThrow('another session');
  // Without a known session (a shell-owned transport) the check is skipped.
  const shell: Transport = { call: transport.call };
  expect((await new PrintClient({ pubkey: serverKey }, shell, signer).login()).owner).toBe(1);
  await server.close();
});
