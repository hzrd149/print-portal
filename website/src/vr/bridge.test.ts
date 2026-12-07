// The VR bridge against the app's real print tray: the scene's actions land in
// the tray (stage, remove, printer, settings, send) and the tray's progress
// comes back as the station's state and cues.
import { describe, expect, it } from 'vitest';
import { NO_CAPABILITIES, type PrintCapabilities } from '@print-portal/client/print-options';
import type { Account, Job } from '@print-portal/client/protocol';
import { stageBytes } from '@/lib/print/stage';
import { Tray, type SendTarget } from '@/lib/print/tray';
import { buildState, VrBridge, type Cue, type StateInput } from './bridge';

const caps: PrintCapabilities = {
  ...NO_CAPABILITIES,
  copies: 99,
  media: { supported: ['iso_a4_210x297mm', 'na_letter_8.5x11in'], default: 'iso_a4_210x297mm' },
  sides: { supported: ['one-sided', 'two-sided-long-edge'], default: 'one-sided' },
  pageRanges: true,
};

const list = {
  printers: ['office', 'lab'],
  formats: { office: ['application/pdf', 'text/plain'], lab: ['application/pdf'] },
  options: { office: caps, lab: null },
  max_blob_bytes: 0,
};

const account: Account = {
  pubkey: 'a'.repeat(64),
  admin: 0,
  owner: 0,
  enabled: 1,
  printers: 'office,lab',
  daily_jobs: 10,
};

const job = (id: string, status: string, created = 1): Job => ({
  id,
  owner: account.pubkey,
  printer: 'office',
  status,
  created,
  options: '{}',
});

/** A bridge wired to a real tray and a fake print server, the way `useVrBridge` wires it in the app. */
function harness({ failUpload = false } = {}) {
  const tray = new Tray();
  const jobs: Job[] = [];
  const calls: string[] = [];
  const cues: Cue['type'][] = [];
  const extra: Partial<StateInput> = {};
  const client: SendTarget['client'] = {
    upload: async (doc) => {
      if (failUpload) throw Error('relay timeout');
      calls.push(`upload ${doc.id}`);
    },
    submit: async (id, printer, options) => {
      calls.push(`submit ${printer} ${JSON.stringify(options)}`);
      const done = { ...job(id, 'queued', Date.now()), printer, options: JSON.stringify(options) };
      jobs.unshift(done);
      return done;
    },
    job: async (id) => jobs.find((j) => j.id === id)!,
  };
  const printerOf = () => tray.getSnapshot().printer ?? list.printers[0];
  const bridge = new VrBridge();
  const sync = () =>
    bridge.update(
      buildState({
        tray: tray.getSnapshot(),
        list,
        printer: printerOf(),
        connection: { ready: true, label: 'Connected' },
        account,
        name: 'Alice',
        jobs,
        ...extra,
      }),
    );
  tray.subscribe(sync);
  bridge.onCue((cue) => cues.push(cue.type));
  bridge.setActions({
    setPrinter: (name) => tray.setPrinter(name),
    setOptions: (options) => tray.setBatch(options),
    stage: async () => ({ added: 0, skipped: 0, errors: [] }),
    remove: (id) => tray.remove(id),
    send: (id) =>
      tray.send(
        {
          server: 'c'.repeat(64),
          user: account.pubkey,
          client,
          printer: printerOf(),
          caps: list.options[printerOf() as 'office'] ?? null,
          formats: list.formats[printerOf() as 'office'],
          maxBlobBytes: 0,
          maxPending: 3,
          uploadBlob: () => Promise.reject(Error('no blobs')),
        },
        [id],
      ),
    cancelJob: async (id) => {
      const found = jobs.find((j) => j.id === id)!;
      found.status = 'cancelled';
      sync();
      return found;
    },
    refreshJobs: async () => sync(),
  });
  sync();
  /** Change what the React side would push next. */
  const set = (change: Partial<StateInput>) => {
    Object.assign(extra, change);
    sync();
  };
  return { tray, bridge, jobs, calls, cues, sync, set };
}

const memo = () => stageBytes('memo.txt', 'hello');

describe('buildState', () => {
  it('turns the tray, printers and jobs into the station state', async () => {
    const tray = new Tray();
    const pdf = await stageBytes('a.pdf', '%PDF-1.4\n%%EOF');
    const text = await memo();
    tray.add([pdf, text]);
    tray.setBatch({ copies: 2 });
    const state = buildState({
      tray: tray.getSnapshot(),
      list,
      printer: 'lab',
      connection: { ready: true, label: 'Connected' },
      account,
      name: 'Alice',
      jobs: [job('old', 'completed', 1), job('new', 'queued', 5)],
    });
    expect(state.printers).toEqual(['office', 'lab']);
    expect(state.caps).toBeNull();
    expect(state.options).toEqual({ copies: 2 });
    expect(state.docs.map((d) => [d.name, d.id, d.trayId, d.problem])).toEqual([
      // The lab queue reports no capabilities, so it takes no extra copies.
      ['a.pdf', pdf.digest, pdf.id, 'Copies must be between 1 and 1'],
      ['memo.txt', text.digest, text.id, 'Plain text is not supported by this printer'],
    ]);
    expect(state.jobs.map((j) => j.id)).toEqual(['new', 'old']);
  });
});

describe('VrBridge', () => {
  it('loads, prints through the tray, then cancels and archives by shredding', async () => {
    const { tray, bridge, calls, cues, jobs } = harness();
    tray.setBatch({ media: 'iso_a4_210x297mm' });
    const doc = await memo();
    tray.add([doc, doc]);
    expect(bridge.docs).toHaveLength(1);

    bridge.print();
    expect(bridge.message.tone).toBe('warn');

    bridge.load(doc.digest);
    expect(bridge.loadedDoc?.name).toBe('memo.txt');
    // The lab queue only takes PDF.
    bridge.stepPrinter(1);
    expect(tray.getSnapshot().printer).toBe('lab');
    expect(bridge.problem).toContain('not supported');
    bridge.print();
    expect(calls).toEqual([]);
    bridge.stepPrinter(1);
    expect(bridge.problem).toBe('');

    bridge.print();
    expect(bridge.busy).not.toBeNull();
    await tray.queue.idle();
    expect(calls).toEqual([`upload ${doc.id}`, `submit office {"media":"iso_a4_210x297mm"}`]);
    expect(cues).toContain('printed');
    expect(bridge.docs).toEqual([]);
    expect(bridge.loaded).toBe('');
    expect(bridge.selectedJob).toBe(doc.id);
    expect(bridge.busy).toBeNull();
    expect(bridge.message.tone).toBe('ok');

    await bridge.shredJob(doc.id);
    expect(jobs[0].status).toBe('cancelled');
    expect(cues).toContain('cancelled');
    expect(bridge.visibleJobs).toHaveLength(1);
    await bridge.shredJob(doc.id);
    expect(bridge.visibleJobs).toHaveLength(0);
  });

  it('follows a reprint of the same bytes, not the earlier send', async () => {
    const { tray, bridge, cues } = harness();
    const doc = await memo();
    tray.add([doc]);
    bridge.load(doc.digest);
    bridge.print();
    await tray.queue.idle();
    expect(cues.filter((c) => c === 'printed')).toHaveLength(1);

    // The same file again: the done item and the new one share a digest.
    tray.add([await memo()]);
    bridge.load(doc.digest);
    bridge.print();
    expect(bridge.busy).not.toBeNull();
    await tray.queue.idle();
    expect(cues.filter((c) => c === 'printed')).toHaveLength(2);
    expect(bridge.busy).toBeNull();
  });

  it('keeps a document loaded after a failed send and says why', async () => {
    const { tray, bridge, cues } = harness({ failUpload: true });
    const doc = await memo();
    tray.add([doc]);
    bridge.load(doc.digest);
    bridge.print();
    await tray.queue.idle();
    expect(cues).toEqual(['failed']);
    expect(bridge.message.tone).toBe('error');
    expect(bridge.message.text).toMatch(/reach the print server/);
    expect(bridge.loaded).toBe(doc.digest);
    expect(bridge.busy).toBeNull();
    expect(tray.item(doc.id)?.status).toBe('failed');
  });

  it('routes settings and shredding to the tray', async () => {
    const { tray, bridge, cues } = harness();
    const doc = await memo();
    tray.add([doc]);
    bridge.setOptions({ copies: 3 });
    expect(tray.getSnapshot().batch).toEqual({ copies: 3 });
    expect(bridge.options).toEqual({ copies: 3 });
    bridge.load(doc.digest);
    bridge.shredDoc(doc.digest);
    expect(tray.getSnapshot().items).toEqual([]);
    expect(bridge.loaded).toBe('');
    expect(cues).toEqual(['shredded-doc']);
  });

  it('cues job status changes and shows signer prompts', () => {
    const { bridge, jobs, cues, sync, set } = harness();
    jobs.push(job('j1', 'processing'));
    sync();
    jobs[0] = job('j1', 'completed');
    sync();
    expect(cues).toEqual(['job-changed']);

    set({ signing: true });
    expect(bridge.message).toEqual({ text: 'Approve the request on your signer…', tone: 'warn' });
    set({ signing: false });
    expect(bridge.message.text).toBe('Signer answered');

    set({ connection: { ready: false, label: 'Waiting for your signer…' } });
    expect(bridge.message).toEqual({ text: 'Waiting for your signer…', tone: 'warn' });
    bridge.load('');
    bridge.print();
    expect(bridge.message.text).toBe('Load a document into the printer first');
  });
});
