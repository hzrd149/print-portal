import { afterEach, expect, spyOn, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { bytesToHex } from 'nostr-tools/utils';
import { decodeNbunksec } from 'applesauce-signers/helpers/nbunksec';
import { nsecEncode } from 'nostr-tools/nip19';
import { BunkerSigner } from 'nostr-tools/nip46';
import { Identity } from '../src/identity';
import type { Job } from '@print-portal/client/protocol';
import type { PrintClient } from '@print-portal/client';
import { GatewayCore, remoteConnector } from '../src/core';

const dirs: string[] = [];
const cores = new Set<GatewayCore>();
afterEach(async () => {
  for (const core of cores) await core.close();
  cores.clear();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function directory() {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-core-'));
  dirs.push(dir);
  return dir;
}
const first = 'a'.repeat(64);
const second = 'b'.repeat(64);
const pdf = new TextEncoder().encode('%PDF-1.4\n');

function fixture(dir: string, lostReply = false) {
  const history: Job[] = [];
  let hold: Promise<unknown> = Promise.resolve();
  const start = () => {
    const core = new GatewayCore(
      dir,
      async (ref, signer) =>
        ({
          pubkey: async () => 'f'.repeat(64),
          printers: async () => ({ printers: ['office'], formats: {}, options: {}, maxBlobBytes: 0 }),
          upload: async () => {
            await hold;
          },
          submit: async (id, printer) => {
            const owner = await signer.getPublicKey();
            expect(ref.pubkey).toBe(first);
            const job = { id, printer, owner, created: 1, options: '{}', status: 'unknown' };
            history.push(job);
            if (lostReply) throw Error('Connection lost after submission');
            return job;
          },
          job: async (id) => {
            const job = history.find((x) => x.id === id);
            if (!job) throw Error('Job unavailable');
            return job;
          },
          cancel: async () => {
            throw Error('Cancellation unconfirmed');
          },
          close: async () => {},
        }) satisfies Pick<PrintClient, 'pubkey' | 'printers' | 'upload' | 'submit' | 'job' | 'cancel'> & {
          close(): Promise<void>;
        },
    );
    cores.add(core);
    return core;
  };
  return {
    start,
    history,
    holdUpload(p: Promise<unknown>) {
      hold = p;
    },
  };
}

async function stop(core: GatewayCore) {
  await core.close();
  cores.delete(core);
}

test('isolates same-name queues, preserves URIs and reconciles a lost remote receipt by UUID', async () => {
  const dir = directory();
  const fixtureState = fixture(dir, true);
  let core = fixtureState.start();
  await core.addServer(first, 'A');
  await core.addServer(second, 'B');
  const [a, b] = [first, second].map((server) => core.snapshot().printers.find((p) => p.server === server)!);
  expect(a.id).not.toBe(b.id);
  expect(a.enabled).toBe(false);
  core.configurePrinter(a.id, true, 'Studio');
  await expect(core.submit(b.id, pdf, {})).rejects.toThrow('not accepting');
  await expect(core.submit(a.id, new Uint8Array(2 ** 21 + 1), {})).rejects.toThrow('size limit');
  const id = await core.submit(a.id, pdf, {});
  await Bun.sleep(10);
  const job = core.getJob(id)!;
  expect(job.reason).toBe('Connection lost after submission');
  expect(existsSync(join(dir, 'spool', job.uuid))).toBe(true);
  const npub = core.snapshot().npub;
  core.configurePrinter(a.id, false, 'Studio');
  await expect(core.replaceIdentity(nsecEncode(generateSecretKey()))).rejects.toThrow('finish');
  await stop(core);
  core = fixtureState.start();
  await core.refresh(first);
  await Bun.sleep(10);
  expect(core.snapshot().npub).toBe(npub);
  expect(core.snapshot().printers.find((p) => p.id === a.id)).toMatchObject({
    enabled: false,
    name: 'Studio',
    ready: true,
  });
  expect(core.getJob(id)).toMatchObject({ uuid: job.uuid, status: 'unknown', reason: null });
  expect(existsSync(join(dir, 'spool', job.uuid))).toBe(false);
  expect(fixtureState.history).toHaveLength(1);
});

test('removing a server preserves other queues and refuses to strand active jobs', async () => {
  const state = fixture(directory());
  const core = state.start();
  await core.addServer(first, 'A');
  await core.addServer(second, 'B');
  const [a, b] = core.snapshot().printers;
  const target = a.server === first ? a : b;
  const other = a.server === first ? b : a;
  core.configurePrinter(target.id, true, target.name);
  const wait = Promise.withResolvers<void>();
  state.holdUpload(wait.promise);
  const id = await core.submit(target.id, pdf, {});
  try {
    expect(await core.removeServer(first)).toBe(false);
    await core.cancelJob(id);
    expect(await core.removeServer(first)).toBe(true);
  } finally {
    wait.resolve();
  }
  expect(core.getJob(id)?.status).toBe('cancelled');
  expect(core.snapshot().printers.map((p) => p.id)).toEqual([other.id]);
  expect(core.snapshot().servers.map((s) => s.pubkey)).toEqual([second]);
});

test('cancelling during upload never hands off to the printer', async () => {
  const dir = directory();
  const state = fixture(dir);
  const core = state.start();
  await core.addServer(first, 'A');
  const p = core.snapshot().printers[0];
  core.configurePrinter(p.id, true, p.name);
  const gate = Promise.withResolvers<void>();
  state.holdUpload(gate.promise);
  const id = await core.submit(p.id, pdf, {});
  await core.cancelJob(id);
  gate.resolve();
  await Bun.sleep(10);
  expect(state.history).toHaveLength(0);
  expect(core.getJob(id)?.status).toBe('cancelled');
  await core.replaceIdentity(nsecEncode(generateSecretKey()));
  expect(core.snapshot().printers[0].enabled).toBe(false);
});

test('fails closed on missing, exposed or corrupt identity and cleans interrupted replacement', async () => {
  const dir = directory();
  const state = fixture(dir);
  const core = state.start();
  const key = join(dir, 'identity.json');
  const saved = readFileSync(key, 'utf8');
  const npub = core.snapshot().npub;
  expect(JSON.stringify(core.snapshot())).not.toContain(JSON.parse(saved).key);
  expect(() => state.start()).toThrow();
  await stop(core);
  writeFileSync(key + '.tmp', 'interrupted');
  const restored = state.start();
  expect(restored.snapshot().npub).toBe(npub);
  expect(existsSync(key + '.tmp')).toBe(false);
  await stop(restored);
  chmodSync(key, 0o644);
  expect(() => state.start()).toThrow('owner-only');
  chmodSync(key, 0o600);
  writeFileSync(key, '{');
  expect(() => state.start()).toThrow('Unreadable');
  rmSync(key);
  expect(() => state.start()).toThrow();
  expect(existsSync(key)).toBe(false);
});

test('pins bunker public key for login and each signature after restart', async () => {
  const file = join(directory(), 'identity.json');
  writeFileSync(
    file,
    JSON.stringify({
      key: nsecEncode(generateSecretKey()),
      pubkey: first,
      bunker: { pubkey: second, relays: ['wss://example.com'], secret: null },
    }),
    { mode: 0o600 },
  );
  const changedSigner = { getPublicKey: async () => second, signEvent: async () => ({ pubkey: second }) };
  const stub = spyOn(BunkerSigner, 'fromBunker').mockReturnValue(changedSigner as unknown as BunkerSigner);
  try {
    const identity = Identity.load(file);
    await expect(identity.signer.getPublicKey()).rejects.toThrow('identity changed');
    await expect(identity.signer.signEvent({ kind: 1, tags: [], content: '', created_at: 0 })).rejects.toThrow(
      'identity changed',
    );
  } finally {
    stub.mockRestore();
  }
});

test('pairing persists a standard nbunksec only after confirmation; cancellation keeps the active identity', async () => {
  const dir = directory();
  const state = fixture(dir);
  const core = state.start();
  const file = join(dir, 'identity.json');
  const original = readFileSync(file, 'utf8');
  const approved = Promise.withResolvers<BunkerSigner>();
  const fromURI = spyOn(BunkerSigner, 'fromURI').mockReturnValue(approved.promise);
  const remote = {
    bp: { pubkey: second, relays: ['wss://relay.invalid'], secret: 'temporary' },
    getPublicKey: async () => first,
    close: async () => {},
  } as unknown as BunkerSigner;
  const fromBunker = spyOn(BunkerSigner, 'fromBunker').mockReturnValue(remote);
  try {
    const stale = core.startIdentityPairing();
    const pairing = core.startIdentityPairing();
    expect((fromURI.mock.calls[0]![3] as AbortSignal).aborted).toBe(true);
    await expect(core.finishIdentityPairing(stale.id)).rejects.toThrow('expired');
    expect(await core.finishIdentityPairing(pairing.id)).toBe(false);
    const key = fromURI.mock.calls[1]![0];
    expect(new URL(pairing.uri).hostname).toBe(getPublicKey(key));
    approved.resolve(remote);
    await Bun.sleep(0);
    expect(readFileSync(file, 'utf8')).toBe(original);
    expect(await core.finishIdentityPairing(pairing.id)).toBe(true);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.pubkey).toBe(first);
    expect(decodeNbunksec(saved.key)).toEqual({
      pubkey: second,
      local_key: bytesToHex(key),
      relays: ['wss://relay.invalid'],
    });
    expect(JSON.stringify(core.snapshot())).not.toContain(saved.key);
    const npub = core.snapshot().npub;
    await stop(core);
    const restarted = state.start();
    expect(restarted.snapshot().npub).toBe(npub);
    await restarted.replaceIdentity();
    expect(restarted.snapshot().npub).not.toBe(npub);
    expect(JSON.parse(readFileSync(file, 'utf8')).key).toStartWith('nsec1');
  } finally {
    fromURI.mockRestore();
    fromBunker.mockRestore();
  }
});

test('bunker import verifies the signing identity and drops the onboarding secret before saving', async () => {
  const dir = directory();
  const core = fixture(dir).start();
  const file = join(dir, 'identity.json');
  const old = readFileSync(file, 'utf8');
  let authorized = false;
  const signer = {
    connect: async () => {
      if (!authorized) throw Error('one-time-secret');
    },
    getPublicKey: async () => first,
    close: async () => {},
  } as unknown as BunkerSigner;
  const stub = spyOn(BunkerSigner, 'fromBunker').mockReturnValue(signer);
  try {
    const uri = `bunker://${second}?relay=wss://relay.invalid&secret=one-time-secret`;
    await expect(core.replaceIdentity(uri)).rejects.toThrow('Could not authorize');
    expect(readFileSync(file, 'utf8')).toBe(old);
    authorized = true;
    await core.replaceIdentity(uri);
    const { key, pubkey } = JSON.parse(readFileSync(file, 'utf8'));
    expect(pubkey).toBe(first);
    expect(decodeNbunksec(key)).toEqual({
      pubkey: second,
      relays: ['wss://relay.invalid'],
      local_key: bytesToHex(stub.mock.calls[1]![0]),
    });
    await expect(core.replaceIdentity('nbunksec1broken')).rejects.toThrow('Invalid gateway remote');
    expect(JSON.parse(readFileSync(file, 'utf8')).key).toBe(key);
  } finally {
    stub.mockRestore();
  }
});

test('pools discovery and print RPCs, replacing a failed link after its last active request', async () => {
  let connections = 0;
  let closes = 0;
  let fail = false;
  const uploading = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const core = new GatewayCore(directory(), async (_ref, signer) => {
    connections++;
    return {
      pubkey: async () => 'f'.repeat(64),
      printers: async () => {
        if (fail) throw Error('Connection closed');
        return { printers: ['office'], formats: {}, options: {}, maxBlobBytes: 0 };
      },
      upload: async () => {
        uploading.resolve();
        await finish.promise;
      },
      submit: async (id, printer) => ({
        id,
        printer,
        status: 'completed',
        owner: await signer.getPublicKey(),
        options: '{}',
        created: 1,
      }),
      cancel: async () => {
        throw Error();
      },
      job: async () => {
        throw Error();
      },
      close: async () => {
        closes++;
      },
    };
  });
  cores.add(core);
  await core.addServer(first, 'A');
  const p = core.snapshot().printers[0];
  core.configurePrinter(p.id, true, p.name);
  const job = await core.submit(p.id, pdf, {});
  await uploading.promise;
  fail = true;
  await expect(core.refresh(first)).rejects.toThrow('closed');
  expect(connections).toBe(1);
  expect(closes).toBe(0);
  fail = false;
  await core.refresh(first);
  expect(connections).toBe(2);
  finish.resolve();
  await Bun.sleep(10);
  expect(core.getJob(job)?.status).toBe('completed');
  expect(closes).toBe(1);
  await stop(core);
  expect(closes).toBe(2);
});

test('blocked server cannot delay another queue; changed printer options yield a terminal refusal', async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const core = new GatewayCore(directory(), async (ref) => ({
    pubkey: async () => 'f'.repeat(64),
    printers: async () => ({ printers: ['office'], formats: {}, options: {}, maxBlobBytes: 0 }),
    upload: async () => {},
    submit: async () => {
      if (ref.pubkey === first) {
        entered.resolve();
        await release.promise;
      }
      throw Error('Copies must be between 1 and 1');
    },
    job: async () => {
      throw Error('Job unavailable');
    },
    cancel: async () => {
      throw Error('Job unavailable');
    },
    close: async () => {},
  }));
  cores.add(core);
  await core.addServer(first, 'A');
  await core.addServer(second, 'B');
  const [a, b] = [first, second].map((s) => core.snapshot().printers.find((p) => p.server === s)!);
  for (const p of [a, b]) core.configurePrinter(p.id, true, 'Office');
  const stalled = await core.submit(a.id, pdf, {});
  await entered.promise;
  try {
    const other = await core.submit(b.id, pdf, {});
    await Bun.sleep(10);
    expect(core.getJob(other)?.status).toBe('rejected');
    expect(core.listJobs(b.id, 'completed').map((j) => j.id)).toEqual([other]);
    expect(core.countActiveJobs(a.id)).toBe(1);
    await core.cancelJob(stalled);
    expect(core.getJob(stalled)?.status).toBe('unknown');
  } finally {
    release.resolve();
  }
  await Bun.sleep(10);
  expect(core.getJob(stalled)?.status).toBe('cancelled');
});

test('cancel after a timeout drops the bytes but reconciles a delayed remote row across restart', async () => {
  const dir = directory();
  let row: Job | undefined;
  let visible = false;
  let sends = 0;
  let cancels = 0;
  const start = () => {
    const core = new GatewayCore(dir, async (_ref, signer) => ({
      pubkey: async () => 'f'.repeat(64),
      printers: async () => ({ printers: ['office'], formats: {}, options: {}, maxBlobBytes: 0 }),
      upload: async () => {},
      submit: async (id, printer) => {
        sends++;
        row = { id, owner: await signer.getPublicKey(), printer, options: '{}', status: 'processing', created: 1 };
        throw Error('Timeout');
      },
      job: async () => ({ ...row!, status: 'cancelled' }),
      cancel: async () => {
        if (!visible) throw Error('Job unavailable');
        cancels++;
        return { ...row!, reason: 'Cancellation requested' };
      },
      close: async () => {},
    }));
    cores.add(core);
    return core;
  };
  let core = start();
  await core.addServer(first, 'A');
  const p = core.snapshot().printers[0];
  core.configurePrinter(p.id, true, p.name);
  const id = await core.submit(p.id, pdf, {});
  await Bun.sleep(10);
  await core.cancelJob(id);
  await Bun.sleep(10);
  expect(core.getJob(id)?.reason).toContain('Cancellation unconfirmed');
  expect(existsSync(join(dir, 'spool', core.getJob(id)!.uuid))).toBe(false);
  visible = true;
  await stop(core);
  core = start();
  await Bun.sleep(10);
  expect(core.getJob(id)?.reason).toBe('Cancellation requested');
  await stop(core);
  core = start();
  await Bun.sleep(10);
  expect(core.getJob(id)?.status).toBe('cancelled');
  expect(cancels).toBe(1);
  expect(sends).toBe(1);
});

test('signs in to a remote server with CEP-75, authorizing with the gateway identity signer', async () => {
  const signer = {
    getPublicKey: async () => first,
    signEvent: async () => {
      throw Error('unused');
    },
  };
  const calls: string[] = [];
  let options: unknown;
  let authorized = false;
  const account = { pubkey: first, admin: 0, owner: 0, enabled: 1, printers: 'office', daily_jobs: 10 };
  const connect = remoteConnector(async (_server, opts) => {
    options = opts;
    return {
      session: second,
      authorization: () => 'optional' as const,
      authorize: async () => (authorized = true),
      call: async (name: string) => {
        calls.push(name);
        if (name === 'auth_account' && !authorized)
          return { isError: true, content: [{ type: 'text' as const, text: 'Sign in again' }] };
        if (name === 'auth_account') return { structuredContent: account, content: [] };
        return { structuredContent: {}, content: [] };
      },
      close: async () => {},
    };
  });
  const remote = await connect({ pubkey: 'c'.repeat(64), relays: ['wss://relay.invalid'] }, signer);
  expect(options).toEqual({ clientName: 'print-portal-gateway', authorization: { signer } });
  expect(authorized).toBe(true);
  expect(calls).toEqual(['auth_account', 'auth_account']);
  expect(await remote.pubkey()).toBe(first);
});
