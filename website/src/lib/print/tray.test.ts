// The tray's submit flow through the real PrintClient and `print()` against a
// fake server transport that enforces the pending-upload cap the way the print server does.
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { PrintClient, type ProofSigner, type SignedEvent, type Transport } from '@print-portal/client';
import type { BlobUploader } from '@print-portal/client';
import { NO_CAPABILITIES, type PrintCapabilities } from '@print-portal/client/print-options';
import { CHUNK_BYTES, MAX_BYTES, type Job } from '@print-portal/client/protocol';
import { Library } from '@/lib/library';
import { stageBytes } from './stage';
import { Tray, type SendTarget } from './tray';

const SERVER = 'a'.repeat(64);
const USER = 'b'.repeat(64);

const signer: ProofSigner = {
  getPublicKey: async () => USER,
  signEvent: async (t) => ({ ...t, id: '0'.repeat(64), pubkey: USER, sig: '0'.repeat(128) }) as SignedEvent,
};

interface FakeOptions {
  maxPending: number;
  /** Fail the first `uploads_put` of these ids once. */
  dropPut?: Set<string>;
  /** Hold each `jobs_submit` until released. */
  slowSubmit?: boolean;
  /** Time out the next `jobs_submit`: after committing the job (`after`) or before (`before`). */
  loseSubmit?: 'after' | 'before';
}

/** A print server in memory: uploads, chunks, a pending cap and jobs. */
function fakeServer(opts: FakeOptions) {
  const { maxPending, dropPut = new Set(), slowSubmit } = opts;
  const pending = new Map<string, { size: number; chunks: Set<number>; blob?: unknown }>();
  const jobs = new Map<string, Job>();
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let peak = 0;
  const releases: (() => void)[] = [];
  const answer = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    calls.push({ name, args });
    const id = args.id as string;
    switch (name) {
      case 'uploads_begin': {
        if (!pending.has(id)) {
          if (pending.size >= maxPending) throw Error(`Upload limit reached: at most ${maxPending} pending uploads`);
          pending.set(id, { size: args.size as number, chunks: new Set(), blob: args.blob });
        }
        peak = Math.max(peak, pending.size);
        return { positions: [...pending.get(id)!.chunks] };
      }
      case 'uploads_put': {
        if (dropPut.delete(id)) throw Error('relay connection lost');
        pending.get(id)!.chunks.add(args.pos as number);
        return {};
      }
      case 'jobs_get': {
        if (!jobs.has(id)) throw Error('Job unavailable');
        return jobs.get(id);
      }
      case 'jobs_submit': {
        if (jobs.has(id)) {
          if (jobs.get(id)!.printer !== args.printer) throw Error('Job conflict');
          return jobs.get(id);
        }
        if (opts.loseSubmit === 'before') {
          opts.loseSubmit = undefined;
          throw Error('Request timed out');
        }
        const up = pending.get(id);
        if (!up) throw Error('Upload unavailable');
        if (!up.blob && up.chunks.size < Math.ceil(up.size / CHUNK_BYTES)) throw Error('Incomplete upload');
        if (slowSubmit) await new Promise<void>((r) => releases.push(r));
        pending.delete(id);
        const job: Job = {
          id,
          owner: USER,
          printer: args.printer as string,
          status: 'accepted',
          created: 1,
          options: JSON.stringify(args.options ?? {}),
        };
        jobs.set(id, job);
        if (opts.loseSubmit === 'after') {
          opts.loseSubmit = undefined;
          throw Error('Request timed out');
        }
        return job;
      }
    }
    throw Error(`unexpected ${name}`);
  };
  const transport: Transport = {
    session: 'c'.repeat(64),
    call: async (name, args) => {
      try {
        const result = await answer(name, args);
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: (e as Error).message }] };
      }
    },
  };
  return {
    print: new PrintClient({ pubkey: SERVER }, transport, signer),
    calls,
    jobs,
    pending,
    peak: () => peak,
    release: () => releases.splice(0).forEach((r) => r()),
  };
}

const caps: PrintCapabilities = {
  ...NO_CAPABILITIES,
  copies: 5,
  sides: { supported: ['one-sided', 'two-sided-long-edge'], default: 'one-sided' },
  pageRanges: true,
};

const text = (n: number, size = 40) => stageBytes(`doc${n}.txt`, `document ${n} `.repeat(size));

function target(fake: ReturnType<typeof fakeServer>, extra: Partial<SendTarget> = {}): SendTarget {
  return {
    server: SERVER,
    user: USER,
    client: fake.print,
    printer: 'office',
    caps,
    formats: ['application/pdf', 'text/plain'],
    maxBlobBytes: 0,
    maxPending: 2,
    ...extra,
  };
}

const storage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as Storage;
};

describe('Tray', () => {
  it('sends a batch with at most max_pending_uploads in flight and records each job', async () => {
    const fake = fakeServer({ maxPending: 2, slowSubmit: true });
    const library = { record: vi.fn(async () => {}) };
    const tray = new Tray({ library });
    const docs = await Promise.all([1, 2, 3, 4, 5].map((n) => text(n)));
    expect(tray.add(docs)).toHaveLength(5);
    // The same bytes again are not staged twice.
    expect(tray.add([await text(1)])).toHaveLength(0);

    tray.setBatch({ sides: 'two-sided-long-edge' });
    tray.setOverrides(docs[0].id, { copies: 3 });
    const done = vi.fn();
    expect(tray.send(target(fake, { onDone: done }))).toBe(5);
    await vi.waitFor(() => expect(fake.calls.filter((c) => c.name === 'jobs_submit')).toHaveLength(2));
    const statuses = tray.getSnapshot().items.map((it) => it.status);
    expect(statuses.filter((s) => s === 'sending')).toHaveLength(2);
    expect(statuses.filter((s) => s === 'queued')).toHaveLength(3);

    // A queued document can be taken out and stays in the tray.
    expect(tray.cancel(docs[4].id)).toBe(true);
    expect(tray.item(docs[4].id)?.status).toBe('staged');

    while (tray.queue.size) {
      fake.release();
      await new Promise((r) => setTimeout(r, 5));
    }
    await tray.queue.idle();
    expect(fake.peak()).toBeLessThanOrEqual(2);
    expect(fake.jobs.size).toBe(4);
    expect(done).toHaveBeenCalledTimes(4);
    expect(JSON.parse(fake.jobs.get(docs[0].id)!.options)).toEqual({ copies: 3, sides: 'two-sided-long-edge' });
    expect(library.record).toHaveBeenCalledWith(
      expect.objectContaining({
        server: SERVER,
        user: USER,
        job: docs[1].id,
        name: 'doc2.txt',
        format: 'text/plain',
        printer: 'office',
        options: { sides: 'two-sided-long-edge' },
      }),
      docs[1].bytes,
    );
    expect(tray.getSnapshot().items.filter((it) => it.status === 'done')).toHaveLength(4);
    tray.clearDone();
    expect(tray.getSnapshot().items.map((it) => it.doc.id)).toEqual([docs[4].id]);
  });

  it('retries a failed upload under the same id, resuming from the stored chunks', async () => {
    const big = await stageBytes('big.txt', 'x'.repeat(CHUNK_BYTES * 3 + 10));
    const fake = fakeServer({ maxPending: 3, dropPut: new Set([big.id]) });
    const tray = new Tray();
    tray.add([big]);
    const failed = vi.fn();
    tray.send(target(fake, { onFailed: failed }));
    await tray.queue.idle();
    const item = tray.item(big.id)!;
    expect(item.status).toBe('failed');
    expect(item.problem?.title).toMatch(/reach/);
    expect(failed).toHaveBeenCalledOnce();

    tray.send(target(fake), [big.id]);
    await tray.queue.idle();
    expect(tray.item(big.id)?.status).toBe('done');
    const puts = fake.calls.filter((c) => c.name === 'uploads_put').map((c) => c.args.pos);
    // The second pass sends only the chunks the server does not hold yet.
    expect(puts).toEqual([0, 0, CHUNK_BYTES, CHUNK_BYTES * 2, CHUNK_BYTES * 3]);
    expect(fake.calls.filter((c) => c.name === 'jobs_submit')).toHaveLength(1);
  });

  it('refuses documents the printer cannot take, before uploading', async () => {
    const fake = fakeServer({ maxPending: 3 });
    const tray = new Tray();
    const doc = await text(1);
    tray.add([doc], 'file', { copies: 9 });
    expect(tray.problemFor(tray.item(doc.id)!, target(fake))).toMatch(/Copies/);
    tray.send(target(fake));
    expect(tray.item(doc.id)?.status).toBe('failed');
    expect(tray.item(doc.id)?.problem?.title).toMatch(/settings/);

    const other = await text(2);
    tray.add([other]);
    tray.send(target(fake, { formats: ['application/pdf'] }), [other.id]);
    expect(tray.item(other.id)?.problem?.detail).toMatch(/not supported/);
    expect(fake.calls).toHaveLength(0);
  });

  it('sends large documents as an encrypted blob when the server downloads them', async () => {
    const fake = fakeServer({ maxPending: 3 });
    const tray = new Tray();
    const doc = await stageBytes('poster.txt', 'y'.repeat(MAX_BYTES + 1));
    tray.add([doc]);
    tray.send(target(fake, { maxBlobBytes: 0 }));
    expect(tray.item(doc.id)?.problem?.detail).toMatch(/limit/);

    const labels: string[] = [];
    tray.subscribe(() => {
      const label = tray.item(doc.id)?.progress?.label;
      if (label && labels.at(-1) !== label) labels.push(label);
    });
    const upload = vi.fn<BlobUploader['upload']>(async (ciphertext, _sha256, progress) => {
      expect(ciphertext).toHaveLength(doc.bytes.length + 16);
      progress?.(1, 'Uploaded');
      return { urls: ['https://files.example/abc'] };
    });
    tray.send(target(fake, { maxBlobBytes: 50 * 1024 * 1024, uploader: { upload } }));
    await tray.queue.idle();
    const item = tray.item(doc.id)!;
    expect(item.status).toBe('done');
    expect(upload).toHaveBeenCalledOnce();
    expect(fake.calls.find((c) => c.name === 'uploads_begin')?.args.blob).toEqual(item.doc.blob);
    expect(item.doc.blob?.urls).toEqual(['https://files.example/abc']);
    expect(fake.calls.some((c) => c.name === 'uploads_put')).toBe(false);
    expect(labels).toEqual([
      'Waiting for a free slot',
      'Starting',
      'Encrypting',
      'Uploaded',
      'Registering the upload',
      'The server is fetching the file',
    ]);
  });

  it('keeps the bytes in the library when the user opted in', async () => {
    const library = new Library(new IDBFactory(), storage());
    await library.setSettings({ keepFiles: true });
    const fake = fakeServer({ maxPending: 3 });
    const tray = new Tray({ library });
    const doc = await text(7);
    tray.add([doc]);
    tray.send(target(fake));
    await tray.queue.idle();
    const record = await library.get(SERVER, doc.id);
    expect(record).toMatchObject({ name: 'doc7.txt', kept: true, printer: 'office' });
    expect([...(await library.file(SERVER, doc.id))!]).toEqual([...doc.bytes]);
  });

  it('adopts a job that landed although its submit timed out, with the settings the server holds', async () => {
    const fake = fakeServer({ maxPending: 3, loseSubmit: 'after' });
    const library = { record: vi.fn(async () => {}) };
    const tray = new Tray({ library });
    const doc = await text(1);
    tray.add([doc]);
    tray.setBatch({ copies: 2 });
    tray.send(target(fake));
    await tray.queue.idle();
    expect(tray.item(doc.id)?.status).toBe('failed');
    expect(tray.item(doc.id)?.attempt).toEqual({ printer: 'office', options: { copies: 2 }, at: expect.any(Number) });

    // The retry changes the settings; the job already exists, so it is adopted, not resent.
    tray.setBatch({ copies: 4 });
    tray.send(target(fake), [doc.id]);
    await tray.queue.idle();
    expect(tray.item(doc.id)?.status).toBe('done');
    expect(fake.calls.filter((c) => c.name === 'jobs_submit')).toHaveLength(1);
    expect(fake.calls.at(-1)?.name).toBe('jobs_get');
    expect(library.record).toHaveBeenCalledWith(
      expect.objectContaining({ job: doc.id, printer: 'office', options: { copies: 2 } }),
      doc.bytes,
    );
  });

  it('refuses another printer while an unclear submit may still land', async () => {
    const fake = fakeServer({ maxPending: 3, loseSubmit: 'before' });
    const tray = new Tray();
    const doc = await text(1);
    tray.add([doc]);
    tray.send(target(fake));
    await tray.queue.idle();
    tray.send(target(fake, { printer: 'lab' }), [doc.id]);
    await tray.queue.idle();
    const [item] = tray.getSnapshot().items;
    expect(item.status).toBe('failed');
    expect(item.doc.id).toBe(doc.id);
    expect(item.problem?.title).toBe('The last attempt may still be printing');
    expect(fake.calls.filter((c) => c.name === 'jobs_submit')).toHaveLength(1);
  });

  it('sends under a new id when an unclear submit did not land and the printer changed', async () => {
    const fake = fakeServer({ maxPending: 3, loseSubmit: 'before' });
    const tray = new Tray({ settleMs: 0 });
    const doc = await text(1);
    tray.add([doc]);
    tray.send(target(fake));
    await tray.queue.idle();
    expect(tray.item(doc.id)?.status).toBe('failed');

    tray.send(target(fake, { printer: 'lab' }), [doc.id]);
    await tray.queue.idle();
    const [item] = tray.getSnapshot().items;
    expect(item.status).toBe('done');
    expect(item.doc.id).not.toBe(doc.id);
    expect(fake.jobs.get(item.doc.id)?.printer).toBe('lab');
    expect(fake.calls.filter((c) => c.name === 'uploads_begin').map((c) => c.args.id)).toEqual([doc.id, item.doc.id]);
  });

  it('waits and tries again when the server holds too many uploads', async () => {
    const fake = fakeServer({ maxPending: 1 });
    // An unfinished upload from another device holds the only slot.
    fake.pending.set('other', { size: 1, chunks: new Set() });
    const tray = new Tray({ limitWait: 10 });
    const doc = await text(1);
    tray.add([doc]);
    const failed = vi.fn();
    tray.send(target(fake, { onFailed: failed }));
    await vi.waitFor(() => expect(tray.item(doc.id)?.progress?.label).toMatch(/free an upload slot/));
    expect(tray.item(doc.id)?.status).toBe('queued');
    expect(tray.busy).toBe(true);
    fake.pending.delete('other');
    await vi.waitFor(() => expect(tray.item(doc.id)?.status).toBe('done'));
    expect(failed).not.toHaveBeenCalled();
  });

  it('empties the tray, and frees its previews, when another account signs in', async () => {
    const release = vi.fn();
    const tray = new Tray({ release });
    tray.setUser(USER);
    const docs = await Promise.all([1, 2].map((n) => text(n)));
    tray.add(docs);
    tray.setBatch({ copies: 2 });
    tray.setPrinter('office');
    tray.setUser(USER);
    expect(tray.getSnapshot().items).toHaveLength(2);

    tray.setUser('d'.repeat(64));
    expect(tray.getSnapshot()).toEqual({ items: [], batch: {}, printer: undefined });
    expect(release.mock.calls.map(([id]) => id)).toEqual(docs.map((d) => d.id));
  });

  it('sends a document again under a new id for another user', async () => {
    const doc = await text(1);
    const fake = fakeServer({ maxPending: 3, dropPut: new Set([doc.id]) });
    const tray = new Tray();
    tray.add([doc]);
    tray.send(target(fake));
    await tray.queue.idle();
    expect(tray.item(doc.id)?.status).toBe('failed');

    const other = 'e'.repeat(64);
    tray.send(target(fake, { user: other }), [doc.id]);
    await tray.queue.idle();
    const [item] = tray.getSnapshot().items;
    expect(item).toMatchObject({ status: 'done', user: other, server: SERVER });
    expect(item.doc.id).not.toBe(doc.id);
  });
});
