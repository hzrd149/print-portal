// The napplet adapters against a fake shell whose NAP-CVM reaches the real
// server tools in memory.
import { expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { PrintClient, type EventTemplate } from '../src/client.ts';
import { prepare } from '../src/documents.ts';
import { nappletSigner, nappletTransport, nappletUploader, type NappletUploadResult } from '../src/napplet.ts';
import { uploadBlob } from '../src/print.ts';
import { parseBlossomUri } from '../src/blob.ts';
import { link, setup } from './harness.ts';

async function shell() {
  const env = setup();
  const { server, transport } = await link(env.serverKey, env.portal);
  const calls: { server: unknown; name: string; options: unknown }[] = [];
  const published: { template: EventTemplate; options: unknown }[] = [];
  let user = env.user;
  const cvm = {
    async callTool(
      ref: { pubkey: string },
      name: string,
      args: Record<string, unknown> = {},
      options: { timeoutMs?: number } = {},
    ) {
      calls.push({ server: ref, name, options });
      return transport.call(name, args, { timeoutMs: options.timeoutMs ?? 1000 });
    },
  };
  const identity = { getPublicKey: async () => user };
  const outbox = {
    async publish(template: EventTemplate, options?: unknown) {
      published.push({ template, options });
      return { ok: true, event: await env.signer.signEvent(template) };
    },
  };
  return { ...env, server, cvm, identity, outbox, calls, published, switchUser: (k: string) => (user = k) };
}

test('signs in and prints through NAP-CVM and NAP-OUTBOX', async () => {
  const s = await shell();
  const ref = { pubkey: s.serverKey, relays: ['wss://relay.example.com'] };
  const client = new PrintClient(
    ref,
    nappletTransport({ cvm: s.cvm, identity: s.identity, user: s.user }, ref),
    nappletSigner(s.outbox, s.identity, ref),
  );
  expect((await client.login()).pubkey).toBe(s.user);
  expect(s.calls[0]).toEqual({
    server: ref,
    name: 'auth_challenge',
    options: { initialize: true, payment: 'deny', timeoutMs: 30_000 },
  });
  expect(s.calls[1].options).toEqual({ initialize: false, payment: 'deny', timeoutMs: 20_000 });
  // The proof goes to the server's relays only.
  expect(s.published[0].options).toEqual({ toOutbox: false, relays: ['wss://relay.example.com'] });
  const job = await client.print(await prepare(new TextEncoder().encode('hello\n')), { printer: 'office' });
  expect(job.printer).toBe('office');
  expect(s.submitted.length).toBe(1);

  // Another shell user: every later call refuses.
  s.switchUser(getPublicKey(generateSecretKey()));
  await expect(client.call('printers_list')).rejects.toThrow('Shell identity changed; reconnect');
  await s.server.close();
});

test('the signer refuses when the shell does not sign', async () => {
  const signer = nappletSigner(
    { publish: async () => ({ ok: false, error: 'denied' }) },
    { getPublicKey: async () => 'a'.repeat(64) },
    { pubkey: 'b'.repeat(64) },
  );
  await expect(signer.signEvent({ kind: 1, created_at: 0, content: '', tags: [] })).rejects.toThrow(
    'The shell did not sign: denied',
  );
});

function fakeUpload(steps: Partial<NappletUploadResult & { bytesSent: number; bytesTotal: number }>[]) {
  const base: NappletUploadResult = { ok: true, uploadId: 'u1', status: 'pending', rail: 'blossom' };
  const requests: unknown[] = [];
  let polls = 0;
  return {
    requests,
    async upload(request: unknown) {
      requests.push(request);
      return { ...base, ...steps[0] };
    },
    async status() {
      return { ...base, ...steps[++polls] };
    },
  };
}

test('the uploader follows a pending upload and adds a BUD-10 URI for Blossom', async () => {
  const user = getPublicKey(generateSecretKey());
  const steps = [
    { status: 'pending' },
    { status: 'uploading', bytesSent: 10, bytesTotal: 20 },
    { status: 'complete', url: 'https://cdn.example.com/x', fallbackUrls: ['https://b.example.org/x'] },
  ];
  const upload = fakeUpload(steps);
  const progress: [number, string][] = [];
  const bytes = await prepare(new TextEncoder().encode('%PDF-1.7\n'.repeat(10)));
  const ref = await uploadBlob(bytes.bytes, nappletUploader(upload, { pollMs: 1 }), user, (share, note) =>
    progress.push([share, note]),
  );
  expect(ref.urls.slice(0, 2)).toEqual(['https://cdn.example.com/x', 'https://b.example.org/x']);
  expect(parseBlossomUri(ref.urls[2])?.authors).toEqual([user]);
  expect(progress).toContainEqual([0.5, 'Uploading']);
  expect(upload.requests[0]).toMatchObject({ mimeType: 'application/octet-stream', noTransform: true });
});

test('the uploader refuses a changed, failed or link-less upload', async () => {
  const sealed = new Uint8Array([1, 2, 3]);
  const run = (step: Partial<NappletUploadResult>, rail = 'nip96') =>
    uploadBlob(sealed, nappletUploader(fakeUpload([{ rail, ...step }]), { pollMs: 1 }), 'a'.repeat(64));
  await expect(run({ status: 'complete', url: 'https://x', sha256: 'f'.repeat(64) })).rejects.toThrow(
    'The file host changed the upload',
  );
  await expect(run({ ok: false, status: 'failed', error: 'quota' })).rejects.toThrow('The upload failed: quota');
  await expect(run({ status: 'cancelled' })).rejects.toThrow('The upload was cancelled');
  await expect(run({ status: 'complete', url: 'http://plain.example.com/x' })).rejects.toThrow('no https link');
  // NIP-96 hosts get no BUD-10 URI.
  const ref = await run({ status: 'complete', url: 'https://nip96.example.com/x' });
  expect(ref.urls).toEqual(['https://nip96.example.com/x']);
});
