import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import {
  decodeIppResponse,
  encodeIppRequest,
  getAttribute,
  IppOperation as Op,
  IppStatusCode as Status,
  IppTag as T,
  type IppAttribute,
  type IppOperationId,
} from '@pnosolutions/ipp-core';
import { NO_CAPABILITIES } from '../../napplet/src/print-options.ts';
import { createIppHandler, type IppCore } from '../src/ipp.ts';

const paper = 'iso_a4_210x297mm';
function fixture() {
  const jobs: ReturnType<IppCore['snapshot']>['jobs'] = [];
  const printers = ['a', 'b'].map((id) => ({
    id,
    name: 'Office',
    ready: true,
    enabled: true,
    formats: ['application/pdf'],
    maxBytes: 1024 * 1024,
    capabilities: { ...NO_CAPABILITIES, copies: 4, media: { default: paper, supported: [paper] } },
  }));
  const core: IppCore = {
    snapshot: () => ({ printers, jobs }),
    submit(printerId) {
      const job = { id: jobs.length + 1, printerId, status: 'queued', reason: null };
      jobs.push(job);
      return job.id;
    },
    getJob: (id) => jobs.find((j) => j.id === id),
    listJobs: (id, which, limit) =>
      jobs
        .filter(
          (j) => j.printerId === id && (which === 'all' || (j.status === 'cancelled') === (which === 'completed')),
        )
        .slice(0, limit),
    countActiveJobs: (id) => jobs.filter((j) => j.printerId === id && j.status !== 'cancelled').length,
    cancelJob(id) {
      jobs.find((j) => j.id === id)!.status = 'cancelled';
    },
  };
  const origin = 'http://127.0.0.1:8631';
  const handler = createIppHandler(core, origin);
  async function call(
    op: IppOperationId,
    printer = 'a',
    args: IppAttribute[] = [],
    settings: IppAttribute[] = [],
    data?: string,
  ) {
    const path = `/printers/${printer}`;
    const body = encodeIppRequest({
      operation: op,
      requestId: 987,
      groups: [
        {
          tag: T.OperationAttributes,
          attributes: [
            { tag: T.Charset, name: 'attributes-charset', value: 'utf-8' },
            { tag: T.NaturalLanguage, name: 'attributes-natural-language', value: 'en' },
            { tag: T.Uri, name: 'printer-uri', value: origin.replace('http', 'ipp') + path },
            ...args,
          ],
        },
        ...(settings.length ? [{ tag: T.JobAttributes, attributes: settings }] : []),
      ],
      data: data === undefined ? undefined : Buffer.from(data),
    });
    const response = await handler(
      new Request(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/ipp' }, body }),
    );
    const decoded = decodeIppResponse(new Uint8Array(await response.arrayBuffer()));
    expect(decoded.requestId).toBe(987);
    return decoded;
  }
  return { core, printers, jobs, handler, call };
}

test('validates PDF format, bounds and options before spooling; disabled queues retain job status', async () => {
  const { call, jobs, printers } = fixture();
  const unsupportedCopies = [{ tag: T.Integer, name: 'copies', value: 5 }];
  const strict = [{ tag: T.Boolean, name: 'ipp-attribute-fidelity', value: true }];
  expect((await call(Op.ValidateJob, 'a', strict, unsupportedCopies)).statusCode).toBe(
    Status.ClientErrorAttributesOrValuesNotSupported,
  );
  expect((await call(Op.PrintJob, 'a', strict, unsupportedCopies, '%PDF-1.7')).statusCode).toBe(
    Status.ClientErrorAttributesOrValuesNotSupported,
  );
  expect((await call(Op.ValidateJob, 'a', [], unsupportedCopies)).statusCode).toBe(
    Status.SuccessfulOkIgnoredOrSubstituted,
  );
  expect(
    (await call(Op.PrintJob, 'a', [], [{ tag: T.Keyword, name: 'job-hold-until', value: 'indefinite' }], '%PDF-1.7'))
      .statusCode,
  ).toBe(Status.ClientErrorAttributesOrValuesNotSupported);
  expect((await call(Op.PrintJob, 'a', [], [], 'not PDF')).statusCode).toBe(
    Status.ClientErrorDocumentFormatNotSupported,
  );
  printers[0].maxBytes = 10;
  expect((await call(Op.PrintJob, 'a', [], [], '%PDF-1234567')).statusCode).toBe(Status.ClientErrorBadRequest);
  expect(jobs).toHaveLength(0);
  const submit = await call(Op.PrintJob, 'a', [], unsupportedCopies, '%PDF-1.7');
  expect(submit.statusCode).toBe(Status.SuccessfulOkIgnoredOrSubstituted);
  expect(submit.groups.find((g) => g.tag === T.UnsupportedAttributes)?.attributes[0].name).toBe('copies');
  expect(getAttribute(submit, 'job-id')).toBe(1);
  const id = [{ tag: T.Integer, name: 'job-id', value: 1 }];
  printers[0].enabled = false;
  expect((await call(Op.PrintJob, 'a', [], [], '%PDF-1.7')).statusCode).toBe(Status.ServerErrorServiceUnavailable);
  expect((await call(Op.GetJobAttributes, 'b', id)).statusCode).toBe(Status.ClientErrorNotFound);
  expect((await call(Op.CancelJob, 'b', id)).statusCode).toBe(Status.ClientErrorNotFound);
  expect(getAttribute(await call(Op.GetJobs, 'b'), 'job-id')).toBeUndefined();
  expect((await call(Op.CancelJob, 'a', id)).statusCode).toBe(0);
  expect(getAttribute(await call(Op.GetJobAttributes, 'a', id), 'job-state')).toBe(7);
  expect((await call(Op.CancelJob, 'a', id)).statusCode).toBe(Status.ClientErrorNotPossible);
});

test('anonymous IPP accepts only direct workstation requests', async () => {
  const { core, handler } = fixture();
  expect(() => createIppHandler(core, 'http://192.168.1.1:631')).toThrow('loopback');
  for (const request of [
    new Request('http://elsewhere.example:8631/printers/a'),
    new Request('http://127.0.0.1:8631/printers/a', { headers: { Origin: 'https://elsewhere.example' } }),
  ])
    expect((await handler(request)).status).toBe(403);
});

test('fresh Print-Job requests have separate IDs; Portal states map to IPP states', async () => {
  const { call, jobs } = fixture();
  for (const id of [1, 2]) {
    expect(getAttribute(await call(Op.PrintJob, 'a', [], [], '%PDF-1.7'), 'job-id')).toBe(id);
  }
  for (const [status, state] of Object.entries({
    pending: 3,
    accepted: 3,
    queued: 3,
    held: 4,
    printing: 5,
    'cancellation requested': 5,
    stopped: 6,
    unknown: 6,
    cancelled: 7,
    failed: 8,
    rejected: 8,
    completed: 9,
  })) {
    jobs[0].status = status;
    const reply = await call(Op.GetJobAttributes, 'a', [{ name: 'job-id', tag: T.Integer, value: 1 }]);
    expect(getAttribute(reply, 'job-state'), status).toBe(state);
  }
});

const suite = '/usr/share/cups/ipptool/';
const pdf = '/usr/share/cups/data/default-testpage.pdf';
test.skipIf(!Bun.which('ipptool') || !existsSync(suite + 'get-printer-attributes.test') || !existsSync(pdf))(
  'Linux ipptool negotiates attributes, validates, submits a PDF and reads its job URI',
  async () => {
    const { core, jobs } = fixture();
    let handler: ReturnType<typeof createIppHandler>;
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (req) => handler(req) });
    handler = createIppHandler(core, server.url.origin);
    const uri = `ipp://127.0.0.1:${server.port}/printers/a`;
    async function check(args: string[]) {
      const child = Bun.spawn(['ipptool', '-t', ...args], { stdout: 'pipe', stderr: 'pipe' });
      const [code, log, errors] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(code, log + errors).toBe(0);
    }
    try {
      await check([
        '-f',
        pdf,
        uri,
        ...[
          'get-printer-attributes',
          'get-printer-description-attributes',
          'get-job-template-attributes',
          'validate-job',
          'print-job',
          'get-jobs',
        ].map((n) => suite + n + '.test'),
      ]);
      expect(jobs).toHaveLength(1);
      await check([uri + '/jobs/1', suite + 'get-job-attributes.test']);
      await check([uri, suite + 'cancel-current-job.test']);
      expect(jobs[0].status).toBe('cancelled');
    } finally {
      await server.stop(true);
    }
  },
);
