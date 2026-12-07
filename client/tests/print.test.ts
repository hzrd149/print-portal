// print(): upload, submit and safe retries against the real server tools.
import { expect, test } from 'bun:test';
import { PrintClient, type Transport } from '../src/client.ts';
import { prepare, type PreparedDoc } from '../src/documents.ts';
import { PrintError, answered, printErrorKind } from '../src/errors.ts';
import { SUBMIT_SETTLING, type BlobUploader, type PrintState } from '../src/print.ts';
import { CHUNK_BYTES, MAX_BYTES } from '../src/protocol.ts';
import { parseBlossomUri } from '../src/blob.ts';
import { link, setup } from './harness.ts';

const text = (n: number) => new TextEncoder().encode('hello from cyberspace\n'.repeat(Math.ceil(n / 22)).slice(0, n));

/** A transport that lets a test break chosen calls, before or after the server sees them. */
function flaky(inner: Transport) {
  const calls: string[] = [];
  const t = {
    calls,
    /** Return an error to throw for this call, or undefined to let it through. */
    before: (_name: string, _args: Record<string, unknown>): string | undefined => undefined,
    after: (_name: string): string | undefined => undefined,
    session: inner.session,
    async call(name: string, args: Record<string, unknown>, opts: { timeoutMs: number }) {
      calls.push(name);
      const early = t.before(name, args);
      if (early) throw Error(early);
      const result = await inner.call(name, args, opts);
      const late = t.after(name);
      if (late) throw Error(late);
      return result;
    },
  };
  return t;
}

async function start(opts: Parameters<typeof setup>[0] = {}) {
  const env = setup(opts);
  const { server, transport } = await link(env.serverKey, env.portal);
  const wire = flaky(transport);
  const client = new PrintClient({ pubkey: env.serverKey }, wire, env.signer);
  await client.login();
  return { ...env, server, wire, client };
}

test('prepare sniffs, hashes and names a document', async () => {
  const doc = await prepare(new TextEncoder().encode('%PDF-1.7\n'));
  expect(doc.format.mime).toBe('application/pdf');
  expect(doc.size).toBe(9);
  expect(doc.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(doc.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(await prepare(new Uint8Array([1, 2]), 'x').catch((e: Error) => e.message)).toMatch(/Unsupported file/);
});

test('prints a small document in chunks and reports its progress and state', async () => {
  const { client, submitted, server } = await start();
  const doc = await prepare(text(3 * CHUNK_BYTES + 5));
  const stages: string[] = [];
  const states: PrintState[] = [];
  const job = await client.print(doc, {
    printer: 'office',
    options: { copies: 2 },
    onProgress: (p) => stages.push(p.detail ? `${p.stage} ${p.detail}` : p.stage),
    onState: (s) => states.push(s),
  });
  expect(job.id).toBe(doc.id);
  expect(submitted).toEqual([{ printer: 'office', title: doc.id, size: doc.size, options: { copies: 2 } }]);
  expect(stages[0]).toBe('uploading 0 of 4 chunks');
  expect(stages.at(-1)).toBe('submitting');
  expect(states.at(-1)).toEqual({ id: doc.id, uploaded: true, attempt: undefined });
  await server.close();
});

test('resumes an upload that broke off, without sending stored chunks again', async () => {
  const { client, wire, submitted, server } = await start();
  const doc = await prepare(text(5 * CHUNK_BYTES));
  let puts = 0;
  wire.before = (name) => (name === 'uploads_put' && ++puts === 3 ? 'Connection closed' : undefined);
  let state: PrintState | undefined;
  const error = await client.print(doc, { printer: 'office', onState: (s) => (state = s) }).catch((e) => e);
  expect(error).toBeInstanceOf(PrintError);
  expect(error.kind).toBe('unanswered');
  expect(error.message).toBe('Connection closed');
  expect(state).toBeUndefined(); // Nothing changed yet.
  wire.calls.length = 0;
  await client.print(doc, { printer: 'office', state });
  // Two chunks were stored before the break; three remain.
  expect(wire.calls.filter((c) => c === 'uploads_put').length).toBe(3);
  expect(submitted.length).toBe(1);
  await server.close();
});

test('a retry after a lost answer finds the job that landed and never prints twice', async () => {
  const { client, wire, submitted, server } = await start();
  const doc = await prepare(text(100));
  wire.after = (name) => (name === 'jobs_submit' ? 'Request timed out' : undefined);
  let state: PrintState | undefined;
  const error = await client.print(doc, { printer: 'office', onState: (s) => (state = s) }).catch((e) => e);
  expect(error.kind).toBe('unanswered');
  expect(state?.attempt).toEqual({ printer: 'office', options: {}, at: expect.any(Number) });
  wire.after = () => undefined;
  wire.calls.length = 0;
  const stages: string[] = [];
  const job = await client.print(doc, {
    printer: 'office',
    state,
    onState: (s) => (state = s),
    onProgress: (p) => stages.push(p.stage),
  });
  expect(job.id).toBe(doc.id);
  expect(wire.calls).toEqual(['jobs_get']);
  expect(stages).toEqual(['checking']);
  expect(state?.attempt).toBeUndefined();
  expect(submitted.length).toBe(1);
  await server.close();
});

test('changed settings right after an unconfirmed submit are refused, since it may still land', async () => {
  const { client, wire, submitted, server } = await start();
  const doc = await prepare(text(100));
  wire.before = (name) => (name === 'jobs_submit' ? 'Request timed out' : undefined);
  let state: PrintState | undefined;
  await client.print(doc, { printer: 'office', options: { copies: 2 }, onState: (s) => (state = s) }).catch(() => {});
  const before = state;
  wire.before = () => undefined;
  wire.calls.length = 0;
  const error = await client
    .print(doc, { printer: 'lab', options: { copies: 3 }, state, onState: (s) => (state = s) })
    .catch((e) => e);
  expect(error).toBeInstanceOf(PrintError);
  expect(error.kind).toBe('unanswered');
  expect(error.message).toBe(SUBMIT_SETTLING);
  expect(state).toBe(before!); // Same id, same attempt.
  expect(wire.calls).toEqual(['jobs_get']);
  // The same settings still go through under the same id.
  const job = await client.print(doc, { printer: 'office', options: { copies: 2 }, state });
  expect(job.id).toBe(doc.id);
  expect(submitted.length).toBe(1);
  await server.close();
});

test('changed settings once an unconfirmed submit has settled go out under a fresh id', async () => {
  const { client, wire, submitted, server } = await start();
  const doc = await prepare(text(100));
  wire.before = (name) => (name === 'jobs_submit' ? 'Request timed out' : undefined);
  let state: PrintState | undefined;
  await client.print(doc, { printer: 'office', options: { copies: 2 }, onState: (s) => (state = s) }).catch(() => {});
  expect(state).toMatchObject({ id: doc.id, uploaded: true, attempt: { printer: 'office', options: { copies: 2 } } });
  wire.before = () => undefined;
  const job = await client.print(doc, {
    printer: 'lab',
    options: { copies: 3 },
    state,
    settleMs: 0,
    onState: (s) => (state = s),
  });
  expect(job.id).not.toBe(doc.id);
  expect(state).toEqual({ id: job.id, uploaded: true, attempt: undefined });
  expect(submitted).toEqual([{ printer: 'lab', title: job.id, size: doc.size, options: { copies: 3 } }]);
  await server.close();
});

test('an attempt saved without a time counts as settled', async () => {
  const { client, submitted, server } = await start();
  const doc = await prepare(text(100));
  const job = await client.print(doc, {
    printer: 'lab',
    state: { id: doc.id, uploaded: false, attempt: { printer: 'office', options: {} } },
  });
  expect(job.id).not.toBe(doc.id);
  expect(submitted.map((s) => s.printer)).toEqual(['lab']);
  await server.close();
});

test('the same settings after an unconfirmed submit keep the id', async () => {
  const { client, wire, submitted, server } = await start();
  const doc = await prepare(text(100));
  wire.before = (name) => (name === 'jobs_submit' ? 'Request timed out' : undefined);
  let state: PrintState | undefined;
  await client.print(doc, { printer: 'office', options: { copies: 2 }, onState: (s) => (state = s) }).catch(() => {});
  wire.before = () => undefined;
  const job = await client.print(doc, { printer: 'office', options: { copies: 2 }, state });
  expect(job.id).toBe(doc.id);
  expect(submitted.length).toBe(1);
  await server.close();
});

test('a refusal clears the attempt and keeps the server text', async () => {
  const { client, server } = await start();
  const doc = await prepare(text(100));
  let state: PrintState | undefined;
  const error = await client
    .print(doc, { printer: 'office', options: { copies: 500 }, onState: (s) => (state = s) })
    .catch((e) => e);
  expect(error).toBeInstanceOf(PrintError);
  expect(error.kind).toBe('refused');
  expect(error.message).toMatch(/^Copies must be between 1 and \d+$/);
  expect(state).toEqual({ id: doc.id, uploaded: true, attempt: undefined });
  await server.close();
});

test('reports a full upload slot as upload-limit', async () => {
  const { client, server } = await start({ maxPending: 1 });
  const held = await prepare(text(100));
  await client.call('uploads_begin', { id: held.id, size: held.size, digest: held.digest });
  const error = await client.print(await prepare(text(200)), { printer: 'office' }).catch((e) => e);
  expect(error.kind).toBe('upload-limit');
  expect(error.message).toMatch(/^Upload limit reached/);
  await server.close();
});

test('a lost upload resets `uploaded`, so the retry sends it again', async () => {
  const { client, submitted, server } = await start();
  const doc = await prepare(text(100));
  let state: PrintState | undefined;
  const error = await client
    .print(doc, { printer: 'office', state: { id: doc.id, uploaded: true }, onState: (s) => (state = s) })
    .catch((e) => e);
  expect(error.kind).toBe('upload-lost');
  expect(error.message).toBe('Upload unavailable');
  expect(state).toEqual({ id: doc.id, uploaded: false, attempt: undefined });
  await client.print(doc, { printer: 'office', state });
  expect(submitted.length).toBe(1);
  await server.close();
});

/** A file host in memory and a server that downloads from it. */
function host() {
  const stored = new Map<string, Uint8Array<ArrayBuffer>>();
  let uploads = 0;
  const uploader: BlobUploader & { uploads(): number } = {
    uploads: () => uploads,
    async upload(ciphertext, sha256, onProgress) {
      uploads++;
      onProgress?.(0.5, 'Uploading to files.example.com');
      stored.set(sha256, ciphertext);
      return { urls: [`https://files.example.com/${sha256}`, 'http://insecure.example.com/x'], blossom: true };
    },
  };
  const blobs = {
    maxBytes: 8 * 1024 * 1024,
    download: async (blob: { sha256: string }) => {
      const bytes = stored.get(blob.sha256);
      if (!bytes) throw Error('Could not download the document');
      return { bytes, from: 'files.example.com' };
    },
  };
  return { uploader, blobs };
}

test('sends a large document as an encrypted blob through the uploader', async () => {
  const { uploader, blobs } = host();
  const { client, submitted, server, user, wire } = await start({ blobs });
  const doc = await prepare(text(MAX_BYTES + 1000));
  const stages: string[] = [];
  let state: PrintState | undefined;
  let begun: Record<string, unknown> | undefined;
  wire.before = (name, args) => {
    if (name === 'uploads_begin') begun = args;
    return undefined;
  };
  const job = await client.print(doc, {
    printer: 'office',
    uploader,
    onProgress: (p) => stages.push(p.stage),
    onState: (s) => (state = s),
  });
  expect(job.id).toBe(doc.id);
  expect(submitted).toEqual([{ printer: 'office', title: doc.id, size: doc.size, options: {} }]);
  expect([...new Set(stages)]).toEqual(['encrypting', 'uploading', 'registering', 'submitting']);
  const blob = state!.blob!;
  expect(begun?.blob).toEqual(blob);
  expect(blob.urls[0]).toBe(`https://files.example.com/${blob.sha256}`);
  expect(blob.urls.length).toBe(2);
  expect(parseBlossomUri(blob.urls[1])).toEqual({
    sha256: blob.sha256,
    extension: '',
    servers: ['https://files.example.com'],
    authors: [user],
    size: doc.size + 16,
  });
  await server.close();
});

test('a retry reuses the uploaded blob', async () => {
  const { uploader, blobs } = host();
  const { client, wire, server } = await start({ blobs });
  const doc: PreparedDoc = await prepare(text(MAX_BYTES + 10));
  wire.before = (name) => (name === 'uploads_begin' ? 'Connection closed' : undefined);
  let state: PrintState | undefined;
  expect(
    (await client.print(doc, { printer: 'office', uploader, onState: (s) => (state = s) }).catch((e) => e)).kind,
  ).toBe('unanswered');
  expect(state?.blob).toBeDefined();
  wire.before = () => undefined;
  await client.print(doc, { printer: 'office', uploader, state });
  expect(uploader.uploads()).toBe(1);
  await server.close();
});

test('a large document whose blob is already uploaded needs no uploader to register it again', async () => {
  const { uploader, blobs } = host();
  const { client, wire, submitted, server } = await start({ blobs });
  const doc = await prepare(text(MAX_BYTES + 10));
  wire.before = (name) => (name === 'uploads_begin' ? 'Connection closed' : undefined);
  let state: PrintState | undefined;
  await client.print(doc, { printer: 'office', uploader, onState: (s) => (state = s) }).catch(() => {});
  expect(state?.blob).toBeDefined();
  wire.before = () => undefined;
  const job = await client.print(doc, { printer: 'office', state });
  expect(job.id).toBe(doc.id);
  expect(submitted.length).toBe(1);
  await server.close();
});

test('blob download failures and a changed shell identity are refusals, not lost answers', () => {
  for (const text of [
    'Could not download the document (connect ECONNREFUSED 203.0.113.5:443)',
    'Could not download the document (timeout)',
    'Could not download the document: no usable https or blossom: location',
    'Shell identity changed; reconnect',
  ]) {
    expect(answered(Error(text))).toBe(true);
    expect(printErrorKind(Error(text))).toBe('refused');
  }
  expect(printErrorKind(Error('Request timed out'))).toBe('unanswered');
  expect(printErrorKind(Error('Relay connection closed'))).toBe('unanswered');
});

test('a large document without an uploader is refused before any call', async () => {
  const { client, wire, server } = await start();
  wire.calls.length = 0;
  const error = await client.print(await prepare(text(MAX_BYTES + 1)), { printer: 'office' }).catch((e) => e);
  expect(error.kind).toBe('refused');
  expect(wire.calls).toEqual([]);
  await server.close();
});
