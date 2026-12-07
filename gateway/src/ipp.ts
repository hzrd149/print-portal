import {
  decodeIppResponse,
  encodeIppRequest,
  IppOperation as Op,
  IppStatusCode as Status,
  IppTag as T,
  type IppAttribute,
  type IppAttributeGroup,
  type IppOperationId,
  type IppResponse,
} from '@pnosolutions/ipp-core';
import { PDF, sniffFormat } from '../../napplet/src/formats.ts';
import {
  checkOptions,
  MAX_COPIES,
  mediaSize,
  NO_CAPABILITIES,
  type PrintCapabilities,
  type PrintOptions,
} from '../../napplet/src/print-options.ts';

interface Printer {
  id: string;
  name: string;
  enabled: boolean;
  ready: boolean;
  formats: string[];
  capabilities: PrintCapabilities | null;
  maxBytes: number;
}
interface Job {
  id: number;
  printerId: string;
  status: string;
  reason: string | null;
}
export interface IppCore {
  snapshot(): { printers: Printer[]; jobs: Job[] };
  submit(printerId: string, bytes: Uint8Array, options: PrintOptions): Promise<number> | number;
  getJob(id: number): Job | undefined;
  cancelJob(id: number): Promise<unknown> | void;
  // A paginated management snapshot can omit older jobs; use queue-scoped
  // reads when available. A minimal adapter supplies all jobs in snapshot().
  listJobs?(printerId: string, which: 'all' | 'completed' | 'not-completed', limit?: number): Job[];
  countActiveJobs?(printerId: string): number;
}

const operations = [
  Op.GetPrinterAttributes,
  Op.ValidateJob,
  Op.PrintJob,
  Op.GetJobs,
  Op.GetJobAttributes,
  Op.CancelJob,
];
const metadataLimit = 64 * 1024;
const states: Record<string, number> = {
  pending: 3,
  accepted: 3,
  queued: 3,
  held: 4,
  printing: 5,
  stopped: 6,
  unknown: 6,
  'cancellation requested': 5,
  cancelled: 7,
  rejected: 8,
  failed: 8,
  completed: 9,
};
const settings = [
  ['media', 'media', T.Keyword],
  ['sides', 'sides', T.Keyword],
  ['print-color-mode', 'color', T.Keyword],
  ['orientation-requested', 'orientation', T.Enum],
  ['print-scaling', 'scaling', T.Keyword],
  ['number-up', 'numberUp', T.Integer],
] as const;

class IppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly groups: IppAttributeGroup[] = [],
  ) {
    super(message);
  }
}
function bad(message: string): never {
  throw new IppError(Status.ClientErrorBadRequest, message);
}
function unsupported(name: string): never {
  throw new IppError(Status.ClientErrorAttributesOrValuesNotSupported, `Unsupported attribute: ${name}`);
}
const attr = (tag: number, name: string, value: IppAttribute['value']): IppAttribute => ({ tag, name, value });
const language = [
  attr(T.Charset, 'attributes-charset', 'utf-8'),
  attr(T.NaturalLanguage, 'attributes-natural-language', 'en'),
];
function range(low: number, high: number) {
  const bytes = Buffer.alloc(8);
  bytes.writeInt32BE(low);
  bytes.writeInt32BE(high, 4);
  return bytes;
}

// The codec shares request/response wire layouts. Bound its work and decode
// only the attribute section, leaving the (potentially large) PDF as a view.
function decode(bytes: Buffer) {
  let pos = 8;
  let depth = 0;
  for (let records = 0; records < 512 && pos < metadataLimit && pos < bytes.length; records++) {
    const tag = bytes[pos++];
    if (tag === T.EndOfAttributes && depth === 0) {
      const message = decodeIppResponse(bytes.subarray(0, pos));
      message.data = bytes.subarray(pos);
      return message;
    }
    if (tag === T.BegCollection && ++depth > 4) break;
    if (tag === T.EndCollection && --depth < 0) break;
    if (tag === T.OperationAttributes || tag === T.JobAttributes) {
      if (depth !== 0) break;
      continue;
    }
    if (tag < 0x10) break;
    const nameLength = bytes.readUInt16BE(pos);
    pos += 2 + nameLength;
    const size = bytes.readUInt16BE(pos);
    if (((tag === T.Integer || tag === T.Enum) && size !== 4) || (tag === T.Boolean && size !== 1)) break;
    pos += 2 + size;
  }
  return bad('Invalid or oversized IPP attributes');
}

async function body(request: Request, limit: number) {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
}

function attributes(group: IppAttributeGroup | undefined) {
  const result = new Map<string, IppAttribute>();
  for (const a of group?.attributes ?? []) {
    if (!a.name || result.has(a.name)) bad('Duplicate or unnamed attribute');
    result.set(a.name, a);
  }
  return result;
}
function checkedOption(a: IppAttribute, attrs: Map<string, IppAttribute>, caps: PrintCapabilities) {
  const options: PrintOptions = {};
  const setting = settings.find(([name]) => name === a.name);
  if (setting && a.tag === setting[2]) Object.assign(options, { [setting[1]]: a.value });
  else if (a.name === 'copies' && a.tag === T.Integer && typeof a.value === 'number') options.copies = a.value;
  else if (a.name === 'page-ranges' && a.tag === T.RangeOfInteger) {
    const ranges = Array.isArray(a.value) ? a.value : [a.value];
    options.pages = ranges
      .map((r) => {
        if (!(r instanceof Uint8Array) || r.length !== 8) return unsupported(a.name);
        const view = new DataView(r.buffer, r.byteOffset, 8);
        return `${view.getInt32(0)}-${view.getInt32(4)}`;
      })
      .join(',');
  } else if (a.name === 'media-col' && a.tag === T.BegCollection) {
    const col = a.value;
    if (!col || typeof col !== 'object' || Array.isArray(col) || !('media-size' in col)) unsupported(a.name);
    const size = col['media-size'];
    if (typeof size !== 'object' || !('x-dimension' in size) || !('y-dimension' in size)) unsupported(a.name);
    const media = caps.media.supported.find((m) => {
      const dims = mediaSize(m);
      return dims && dims.x === size['x-dimension'] && dims.y === size['y-dimension'];
    });
    if (!media || attrs.has('media') || Object.keys(col).some((k) => k !== 'media-size')) unsupported(a.name);
    options.media = media;
  } else unsupported(a.name);
  return checkOptions(options, caps);
}
function optionsFor(attrs: Map<string, IppAttribute>, caps: PrintCapabilities, fidelity: boolean) {
  const options: PrintOptions = {};
  const ignored: IppAttribute[] = [];
  for (const a of attrs.values()) {
    try {
      Object.assign(options, checkedOption(a, attrs, caps));
    } catch {
      // Echo the submitted name; do not reflect potentially private values.
      ignored.push(attr(T.Unsupported, a.name, ''));
    }
  }
  if (ignored.length && fidelity)
    throw new IppError(Status.ClientErrorAttributesOrValuesNotSupported, 'Unsupported job attributes', [
      { tag: T.UnsupportedAttributes, attributes: ignored },
    ]);
  return { options, ignored };
}

function printerAttributes(p: Printer, uri: string, queued: number, uptime: number, authentication: string) {
  const caps = p.capabilities ?? NO_CAPABILITIES;
  const accepting = p.enabled && p.ready && p.formats.includes(PDF) && p.maxBytes > 0;
  const supported = ['copies'];
  const result = [
    attr(T.Uri, 'printer-uri-supported', uri),
    attr(T.Keyword, 'uri-authentication-supported', authentication),
    attr(T.Keyword, 'uri-security-supported', uri.startsWith('ipps:') ? 'tls' : 'none'),
    attr(T.NameWithoutLanguage, 'printer-name', p.name),
    attr(T.TextWithoutLanguage, 'printer-info', p.name),
    attr(T.TextWithoutLanguage, 'printer-location', 'Print Portal'),
    attr(T.TextWithoutLanguage, 'printer-make-and-model', 'Print Portal PDF Gateway'),
    attr(T.Uri, 'printer-more-info', uri.replace(/^ipp/, 'http')),
    attr(T.Keyword, 'ipp-versions-supported', ['1.1', '2.0']),
    attr(T.Enum, 'operations-supported', operations),
    attr(T.Charset, 'charset-configured', 'utf-8'),
    attr(T.Charset, 'charset-supported', 'utf-8'),
    attr(T.NaturalLanguage, 'natural-language-configured', 'en'),
    attr(T.NaturalLanguage, 'generated-natural-language-supported', 'en'),
    attr(T.MimeMediaType, 'document-format-supported', PDF),
    attr(T.MimeMediaType, 'document-format-default', PDF),
    attr(T.Keyword, 'compression-supported', 'none'),
    attr(T.Keyword, 'pdl-override-supported', 'not-attempted'),
    attr(T.Boolean, 'multiple-document-jobs-supported', false),
    attr(T.Enum, 'printer-state', accepting ? 3 : 5),
    attr(T.Keyword, 'printer-state-reasons', accepting ? 'none' : 'paused'),
    attr(T.Boolean, 'printer-is-accepting-jobs', accepting),
    attr(T.Integer, 'printer-up-time', uptime),
    attr(T.Integer, 'queued-job-count', queued),
    attr(T.Keyword, 'which-jobs-supported', ['completed', 'not-completed', 'all']),
    attr(T.RangeOfInteger, 'copies-supported', range(1, Math.min(MAX_COPIES, caps.copies))),
    attr(T.Integer, 'copies-default', 1),
    attr(T.Boolean, 'page-ranges-supported', caps.pageRanges),
    attr(T.Boolean, 'color-supported', caps.color.supported.includes('color')),
  ];
  for (const [name, key, tag] of settings) {
    const choice = caps[key];
    if (!choice.supported.length) continue;
    supported.push(name);
    result.push(attr(tag, name + '-supported', choice.supported));
    if (choice.default !== null) result.push(attr(tag, name + '-default', choice.default));
  }
  const sizes = caps.media.supported.flatMap((m) => {
    const size = mediaSize(m);
    return size ? [{ media: m, collection: { 'media-size': { 'x-dimension': size.x, 'y-dimension': size.y } } }] : [];
  });
  if (sizes.length) {
    supported.push('media-col');
    result.push(
      attr(T.Keyword, 'media-col-supported', 'media-size'),
      attr(
        T.BegCollection,
        'media-col-database',
        sizes.map((s) => s.collection),
      ),
      attr(
        T.BegCollection,
        'media-col-default',
        (sizes.find((s) => s.media === caps.media.default) ?? sizes[0]).collection,
      ),
    );
  }
  if (caps.pageRanges) supported.push('page-ranges');
  result.push(attr(T.Keyword, 'job-creation-attributes-supported', supported));
  return result;
}

function jobAttributes(job: Job, printerUri: string) {
  const state = states[job.status] ?? 6;
  return [
    attr(T.Integer, 'job-id', job.id),
    attr(T.Uri, 'job-uri', `${printerUri}/jobs/${job.id}`),
    attr(T.Uri, 'job-printer-uri', printerUri),
    attr(T.Enum, 'job-state', state),
    attr(T.Keyword, 'job-state-reasons', state === 6 ? 'job-stopped' : 'none'),
    attr(T.TextWithoutLanguage, 'job-state-message', job.reason || job.status),
    attr(T.NameWithoutLanguage, 'job-name', `Job ${job.id}`),
    attr(T.NameWithoutLanguage, 'job-originating-user-name', 'gateway'),
  ];
}

export function createIppHandler(core: IppCore, origin: string, authorizeLan?: (request: Request) => boolean) {
  const base = new URL(origin);
  // Anonymous printing is a single-user workstation feature. Every local
  // process can inspect/cancel that workstation's jobs. The listener must
  // bind this literal loopback address; do not put it behind a reverse proxy.
  if (
    authorizeLan
      ? base.protocol !== 'ipps:'
      : !['127.0.0.1', '[::1]'].includes(base.hostname) || !['http:', 'https:', 'ipp:', 'ipps:'].includes(base.protocol)
  )
    throw Error('Anonymous IPP requires a literal loopback origin');
  const secure = ['https:', 'ipps:'].includes(base.protocol);
  const ippOrigin = `${secure ? 'ipps' : 'ipp'}://${base.host}`;
  const httpBase = new URL(`${secure ? 'https' : 'http'}://${base.host}`);
  // libcups canonicalizes the HTTP Host to localhost even when the IPP URI
  // uses a numeric loopback address.
  const localhost = 'localhost' + (httpBase.port ? `:${httpBase.port}` : '');
  const started = performance.now();
  let reading = 0;
  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if ((url.host !== httpBase.host && (authorizeLan || url.host !== localhost)) || request.headers.has('origin'))
      return new Response(null, { status: 403 });
    if (authorizeLan && !authorizeLan(request))
      return new Response(null, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="Print Portal", charset="UTF-8"' },
      });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    if (request.headers.get('content-type')?.toLowerCase().split(';')[0].trim() !== 'application/ipp')
      return new Response(null, { status: 415 });
    const path = /^\/printers\/([a-zA-Z0-9_-]+)(?:\/jobs\/([1-9]\d{0,9}))?$/.exec(url.pathname);
    if (!path || url.search) return new Response(null, { status: 404 });
    const snapshot = core.snapshot();
    const printer = snapshot.printers.find((p) => p.id === path[1]);
    if (!printer) return new Response(null, { status: 404 });
    if (authorizeLan && !printer.enabled) return new Response(null, { status: 404 });
    const limit = printer.maxBytes + metadataLimit;
    if (Number(request.headers.get('content-length')) > limit) return new Response(null, { status: 413 });
    if (reading >= 4) return new Response(null, { status: 503, headers: { 'Retry-After': '1' } });
    let bytes: Buffer | null;
    reading++;
    try {
      bytes = await body(request, limit);
    } finally {
      reading--;
    }
    if (!bytes) return new Response(null, { status: 413 });
    if (bytes.length < 8) return new Response(null, { status: 400 });
    const requestId = bytes.readUInt32BE(4);
    const version: [number, number] = bytes[0] === 1 && bytes[1] === 1 ? [1, 1] : [2, 0];
    function reply(status: number, groups: IppAttributeGroup[] = [], message?: string) {
      const response = encodeIppRequest({
        version,
        requestId,
        operation: status as IppOperationId,
        groups: [
          {
            tag: T.OperationAttributes,
            attributes: message ? [...language, attr(T.TextWithoutLanguage, 'status-message', message)] : language,
          },
          ...groups,
        ],
      });
      return new Response(response, { headers: { 'Content-Type': 'application/ipp', 'Cache-Control': 'no-store' } });
    }
    try {
      if (bytes[0] !== version[0] || bytes[1] !== version[1]) return reply(Status.ServerErrorVersionNotSupported);
      let message: IppResponse;
      try {
        message = decode(bytes);
      } catch {
        return reply(Status.ClientErrorBadRequest);
      }
      const op = message.statusCode;
      if (!operations.some((code) => code === op)) return reply(Status.ServerErrorOperationNotSupported);
      const [first, second] = message.groups;
      if (
        !requestId ||
        requestId > 0x7fffffff ||
        first?.tag !== T.OperationAttributes ||
        (second && second.tag !== T.JobAttributes) ||
        message.groups.length > 2
      )
        bad('Invalid IPP request');
      const args = attributes(first);
      if (args.get('attributes-charset')?.value !== 'utf-8' || !args.has('attributes-natural-language'))
        bad('UTF-8 and natural language required');
      const value = (name: string) => args.get(name)?.value;
      const uri = `${ippOrigin}/printers/${printer.id}`;
      const jobOp = op === Op.GetJobAttributes || op === Op.CancelJob;
      const jobUri = value('job-uri');
      let jobId = value('job-id');
      if (jobUri !== undefined) {
        if (
          !jobOp ||
          typeof jobUri !== 'string' ||
          !jobUri.startsWith(uri + '/jobs/') ||
          value('printer-uri') !== undefined ||
          jobId !== undefined
        )
          bad('Invalid job target');
        const suffix = jobUri.slice(uri.length + 6);
        if (!/^[1-9]\d{0,9}$/.test(suffix)) bad('Invalid job URI');
        jobId = Number(suffix);
      } else if (value('printer-uri') !== uri) bad('Printer URI does not match request path');
      if (path[2] && (!jobOp || Number(path[2]) !== jobId)) bad('Job URI does not match request path');
      if (op !== Op.PrintJob && message.data?.length) bad('Unexpected document data');
      const requested = value('requested-attributes');
      const names = Array.isArray(requested) ? requested : [requested];
      const group = (tag: number, attrs: IppAttribute[]) => {
        return {
          tag,
          attributes: attrs.filter((a) => {
            if (names.includes(a.name)) return true;
            if (a.name === 'media-col-database') return false; // expensive; explicitly requested only
            if (!requested || names.includes('all')) return true;
            if (tag === T.JobAttributes) return names.includes('job-description');
            const template =
              /^(copies|page-ranges|media|media-col|sides|print-color-mode|orientation-requested|print-scaling|number-up)-(supported|default)$/.test(
                a.name,
              );
            return names.includes(template ? 'job-template' : 'printer-description');
          }),
        };
      };
      const isActive = (j: Job) => (states[j.status] ?? 6) < 7;
      if (op === Op.GetPrinterAttributes) {
        const queued =
          core.countActiveJobs?.(printer.id) ??
          snapshot.jobs.filter((j) => j.printerId === printer.id && isActive(j)).length;
        return reply(0, [
          group(
            T.PrinterAttributes,
            printerAttributes(
              printer,
              uri,
              queued,
              Math.floor((performance.now() - started) / 1000),
              authorizeLan ? 'basic' : 'none',
            ),
          ),
        ]);
      }
      if (op === Op.GetJobs) {
        const which = value('which-jobs') ?? 'not-completed';
        const count = value('limit');
        if (count !== undefined && (typeof count !== 'number' || !Number.isInteger(count) || count < 1))
          bad('Invalid job limit');
        if (which !== 'all' && which !== 'completed' && which !== 'not-completed') bad('Invalid job filter');
        // All local callers share one principal; requesting-user-name is
        // neither an authentication credential nor an ownership boundary.
        const jobs =
          core.listJobs?.(printer.id, which, count) ??
          snapshot.jobs
            .filter(
              (j) => j.printerId === printer.id && (which === 'all' || isActive(j) === (which === 'not-completed')),
            )
            .slice(0, count);
        return reply(
          0,
          jobs.map((j) => group(T.JobAttributes, jobAttributes(j, uri))),
        );
      }
      if (jobOp) {
        if (typeof jobId !== 'number' || !Number.isInteger(jobId) || jobId < 1) bad('Missing job-id');
        const job = core.getJob(jobId);
        if (!job || job.printerId !== printer.id) return reply(Status.ClientErrorNotFound);
        if (op === Op.GetJobAttributes) return reply(0, [group(T.JobAttributes, jobAttributes(job, uri))]);
        if ((states[job.status] ?? 6) >= 7) return reply(Status.ClientErrorNotPossible);
        await core.cancelJob(jobId);
        return reply(0);
      }
      if (!printer.enabled || !printer.ready || !printer.formats.includes(PDF) || printer.maxBytes < 1)
        return reply(Status.ServerErrorServiceUnavailable);
      if ((value('document-format') ?? PDF) !== PDF) return reply(Status.ClientErrorDocumentFormatNotSupported);
      if ((value('compression') ?? 'none') !== 'none') unsupported('compression');
      const ticket = attributes(second);
      // Do not silently release a private job immediately.
      for (const fields of [args, ticket]) {
        for (const name of ['job-password', 'job-password-encryption', 'job-hold-until-time'])
          if (fields.has(name)) unsupported(name);
        if (fields.has('job-hold-until') && fields.get('job-hold-until')?.value !== 'no-hold')
          unsupported('job-hold-until');
      }
      const { options, ignored } = optionsFor(
        ticket,
        printer.capabilities ?? NO_CAPABILITIES,
        value('ipp-attribute-fidelity') === true,
      );
      const result = ignored.length ? Status.SuccessfulOkIgnoredOrSubstituted : Status.SuccessfulOk;
      const groups = ignored.length ? [{ tag: T.UnsupportedAttributes as number, attributes: ignored }] : [];
      if (op === Op.ValidateJob) return reply(result, groups);
      const data = message.data;
      if (!data?.length || data.length > printer.maxBytes) return reply(Status.ClientErrorBadRequest);
      if (sniffFormat(data.subarray(0, 5)) !== PDF) return reply(Status.ClientErrorDocumentFormatNotSupported);
      const id = await core.submit(printer.id, data, options);
      const job = core.getJob(id) ?? { id, printerId: printer.id, status: 'pending', reason: null };
      groups.push({ tag: T.JobAttributes, attributes: jobAttributes(job, uri) });
      return reply(result, groups);
    } catch (err) {
      if (err instanceof IppError) return reply(err.status, err.groups, err.message);
      return reply(Status.ServerErrorServiceUnavailable, [], 'Gateway operation unavailable');
    }
  };
}
