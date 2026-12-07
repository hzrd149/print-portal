// Run as an ordinary Linux user: bun gateway/scripts/cups-smoke.ts
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { NO_CAPABILITIES, type PrintOptions } from '../../napplet/src/print-options.ts';
import { createIppHandler, type IppCore } from '../src/ipp.ts';

const sample = '/usr/share/cups/data/default-testpage.pdf';
const missing = ['cupsd', 'lpadmin', 'lp', 'lpstat', 'ipptool', 'pdftotext'].filter((name) => !Bun.which(name));
if (!statSync(sample, { throwIfNoEntry: false })) missing.push(sample);
if (process.platform !== 'linux' || missing.length || process.getuid?.() === 0) {
  console.log('SKIP: needs non-root Linux with CUPS; missing prerequisites:', missing.join(', ') || 'none');
  process.exit(0);
}

const root = mkdtempSync(join(tmpdir(), 'gateway-cups-'));
const socket = join(root, 'cups.sock');
const env = { ...process.env, HOME: root, CUPS_SERVER: socket, LC_ALL: 'C' };
const run = (name: string, args: string[]) => promisify(execFile)(name, args, { env, timeout: 15000 });
const id = 'smoke';
const sides = 'two-sided-long-edge';
const media = 'iso_a4_210x297mm';
const printer = {
  id,
  name: 'Gateway Smoke',
  enabled: true,
  ready: true,
  maxBytes: 2 ** 20,
  formats: ['application/pdf'],
  capabilities: {
    ...NO_CAPABILITIES,
    copies: 5,
    media: { supported: [media], default: media },
    sides: { supported: ['one-sided', sides], default: 'one-sided' },
  },
};
const received: { bytes: Buffer; options: PrintOptions }[] = [];
const jobs: ReturnType<IppCore['snapshot']>['jobs'] = [];
async function waitFor(check: () => boolean | Promise<boolean>, message: string) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await Bun.sleep(100);
  }
  throw Error(message);
}
const core: IppCore = {
  snapshot: () => ({ printers: [printer], jobs }),
  submit(printerId, bytes, options) {
    assert.equal(printerId, id);
    received.push({ bytes: Buffer.from(bytes), options });
    const job = { id: jobs.length + 1, printerId, status: 'completed', reason: null };
    jobs.push(job);
    return job.id;
  },
  getJob: (jobId) => jobs.find((job) => job.id === jobId),
  cancelJob() {
    throw Error('Unexpected Cancel-Job');
  },
};
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(null, { status: 503 }) });
server.reload({ fetch: createIppHandler(core, server.url.origin) });
const uri = `ipp://127.0.0.1:${server.port}/printers/${id}`;
let daemon: ReturnType<typeof Bun.spawn> | undefined;
try {
  for (const dir of ['etc', 'run', 'cache', 'spool', 'tmp']) mkdirSync(join(root, dir));
  writeFileSync(
    join(root, 'files.conf'),
    `ServerRoot ${root}/etc
StateDir ${root}/run
CacheDir ${root}/cache
RequestRoot ${root}/spool
TempDir ${root}/tmp
ErrorLog ${root}/error.log
AccessLog ${root}/access.log
PageLog ${root}/page.log
`,
  );
  writeFileSync(
    join(root, 'cupsd.conf'),
    `Listen ${socket}
Browsing Off
WebInterface No
LogLevel debug
<Policy default>
<Limit All>
Order allow,deny
Allow all
</Limit>
</Policy>
`,
  );
  daemon = Bun.spawn(['cupsd', '-f', '-c', join(root, 'cupsd.conf'), '-s', join(root, 'files.conf')], { env });
  for (let i = 0; !statSync(socket, { throwIfNoEntry: false })?.isSocket(); i++) {
    if (i === 100 || daemon.exitCode !== null) throw Error('Private scheduler did not open its Unix socket');
    await Bun.sleep(50);
  }
  const file = join(root, 'sample.pdf');
  const pdf = readFileSync(sample);
  writeFileSync(file, pdf);
  const testFile = join(root, 'print.test');
  writeFileSync(
    testFile,
    `{
NAME "Send unfiltered PDF"
OPERATION Print-Job
GROUP operation
ATTR charset attributes-charset utf-8
ATTR language attributes-natural-language en
ATTR uri printer-uri $uri
ATTR mimeMediaType document-format application/pdf
GROUP job
ATTR integer copies 2
ATTR keyword sides ${sides}
FILE $filename
STATUS successful-ok
EXPECT job-id OF-TYPE integer
}`,
  );
  await run('ipptool', ['-t', '-f', file, uri, testFile]);
  assert(received[0]?.bytes.equals(pdf), 'ipptool PDF bytes changed');
  assert.equal(received[0].options.copies, 2);
  assert.equal(received[0].options.sides, sides);
  console.log(`PASS ipptool Print-Job: ${pdf.length} identical PDF bytes, copies=2, sides=${sides}`);
  await run('lpadmin', ['-h', socket, '-p', id, '-E', '-v', uri, '-m', 'everywhere']);
  // Driverless setup is asynchronous on some CUPS versions.
  const ppd = join(root, 'etc', 'ppd', `${id}.ppd`);
  await waitFor(
    () => Boolean(statSync(ppd, { throwIfNoEntry: false })?.size),
    'lpadmin -m everywhere did not generate a PPD',
  );
  console.log('PASS lpadmin -m everywhere: private queue generated a driverless PPD');
  const { stdout } = await run('lp', ['-h', socket, '-d', id, '-n', '2', '-o', `sides=${sides}`, file]);
  await waitFor(() => received.length >= 2, `No gateway receipt for ${stdout.trim()}`);
  const printed = received[1];
  assert.equal(printed.options.sides, sides);
  assert.equal(printed.options.copies, 2);
  const output = join(root, 'received.pdf');
  writeFileSync(output, printed.bytes);
  const originalText = (await run('pdftotext', [file, '-'])).stdout;
  assert(originalText.trim().length > 0);
  assert.equal((await run('pdftotext', [output, '-'])).stdout, originalText);
  console.log(
    `PASS lp: ${stdout.trim()}, ${printed.bytes.length} PDF bytes, matching text, ${JSON.stringify(printed.options)}`,
  );
  // Already print-ready PDFs bypass pdftopdf; verify byte preservation through the same driverless queue.
  await run('lp', [
    '-h',
    socket,
    '-d',
    id,
    '-n',
    '2',
    '-o',
    `sides=${sides}`,
    '-o',
    'document-format=application/vnd.cups-pdf',
    file,
  ]);
  await waitFor(() => received.length >= 3, 'No gateway receipt for print-ready PDF');
  assert(received[2].bytes.equals(pdf), 'print-ready PDF bytes changed');
  assert.equal(received[2].options.sides, sides);
  assert.equal(received[2].options.copies, 2);
  console.log(`PASS lp print-ready PDF: ${pdf.length} identical bytes, ${JSON.stringify(received[2].options)}`);
  await waitFor(async () => {
    const list = await run('lpstat', ['-h', socket, '-W', 'completed', '-o', id]);
    return list.stdout.trim().split('\n').length === 2;
  }, 'CUPS did not finish both lp jobs');
  assert.equal(received.length, 3, 'Gateway received an unexpected duplicate submission');
} catch (error) {
  const log = Bun.file(join(root, 'error.log'));
  if (await log.exists()) console.error((await log.text()).split('\n').slice(-65).join('\n'));
  throw error;
} finally {
  daemon?.kill();
  await daemon?.exited;
  await server.stop(true);
  rmSync(root, { recursive: true, force: true });
}
