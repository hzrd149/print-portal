// Runtime smoke test for the core entry: sign in, prepare, print (chunks) and
// watch a job against an in-memory fake server. Standard APIs only
// (`node:test`, `node:assert`, WebCrypto), so it runs unchanged under
// `node --test`, `deno test` and `bun test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTHORIZATION_DECLINED,
  CHUNK_BYTES,
  PROOF_KIND,
  PrintClient,
  PrintError,
  prepare,
  type Job,
  type ProofSigner,
  type ToolCallResult,
  type Transport,
} from '../../src/index.ts';

const SERVER = 'a'.repeat(64);
const USER = 'b'.repeat(64);
const SESSION = 'c'.repeat(64);

/**
 * Just enough of a print server: the tools `login`, `print` and `watch` use.
 * With `cep75`, the transport advertises CEP-75 and its `authorize()` accepts
 * or declines, standing in for the user's signer and the server.
 */
function fakeServer(cep75?: 'accept' | 'decline', mode: 'optional' | 'required' = 'optional') {
  const uploads = new Map<string, { size: number; chunks: Map<number, string> }>();
  const jobs = new Map<string, Job>();
  let loggedIn = false;
  let polls = 0;
  const ok = (value: unknown): ToolCallResult => ({
    structuredContent: value,
    content: [{ type: 'text', text: JSON.stringify(value) }],
  });
  const account = (pubkey: string) => ({ pubkey, admin: 0, owner: 0, enabled: 1, printers: 'office', daily_jobs: 10 });
  const fail = (text: string): ToolCallResult => ({ isError: true, content: [{ type: 'text', text }] });
  const tools: Record<string, (args: Record<string, any>) => ToolCallResult> = {
    auth_challenge: () => ok({ session: SESSION, challenge: 'nonce', server: SERVER }),
    login: ({ proof }) => {
      const tag = (name: string) => proof.tags.find((t: string[]) => t[0] === name)?.[1];
      if (
        proof.kind !== PROOF_KIND ||
        tag('p') !== SERVER ||
        tag('session') !== SESSION ||
        tag('challenge') !== 'nonce'
      )
        return fail('Invalid proof');
      loggedIn = true;
      return ok(account(proof.pubkey));
    },
    auth_account: () => ok(account(USER)),
    uploads_begin: ({ id, size }) => {
      const upload = uploads.get(id) ?? { size, chunks: new Map() };
      uploads.set(id, upload);
      return ok({ positions: [...upload.chunks.keys()] });
    },
    uploads_put: ({ id, pos, data }) => {
      uploads.get(id)!.chunks.set(pos, data);
      return ok({});
    },
    jobs_submit: ({ id, printer }) => {
      const upload = uploads.get(id);
      if (!upload) return fail('Upload unavailable');
      const job: Job = {
        id,
        owner: USER,
        printer,
        status: 'pending',
        created: Date.now(),
        options: '{}',
        reason: null,
      };
      jobs.set(id, job);
      return ok(job);
    },
    jobs_get: ({ id }) => {
      const job = jobs.get(id);
      if (!job) return fail('Job unavailable');
      polls++;
      if (polls === 2) job.status = 'processing';
      if (polls >= 3) job.status = 'completed';
      return ok({ ...job });
    },
  };
  const transport: Transport = {
    session: SESSION,
    async call(name, args) {
      if (name !== 'auth_challenge' && name !== 'login' && !loggedIn) return fail('Sign in again');
      const tool = tools[name];
      return tool ? tool(args) : fail(`Unknown tool ${name}`);
    },
    ...(cep75
      ? {
          authorization: () => mode,
          authorize: async () => (loggedIn = cep75 === 'accept'),
        }
      : {}),
  };
  return { transport, uploads, jobs };
}

const signer: ProofSigner = {
  getPublicKey: async () => USER,
  signEvent: async (template) => ({ ...template, id: 'd'.repeat(64), pubkey: USER, sig: 'e'.repeat(128) }),
};

test('prepare sniffs and hashes a document', async () => {
  const doc = await prepare(new TextEncoder().encode('hello printer\n'));
  assert.equal(doc.format.mime, 'text/plain');
  assert.equal(doc.size, 14);
  assert.match(doc.digest, /^[0-9a-f]{64}$/);
  assert.match(doc.id, /^[0-9a-f-]{36}$/);
  await assert.rejects(prepare(new Uint8Array([0, 1, 2, 3])), /Unsupported file/);
});

test('signs in, prints in chunks and watches the job to the end', async () => {
  const server = fakeServer();
  const client = new PrintClient({ pubkey: SERVER, relays: [] }, server.transport, signer);
  const account = await client.login();
  assert.equal(account.pubkey, USER);

  const bytes = new TextEncoder().encode('x'.repeat(CHUNK_BYTES * 2 + 5));
  const doc = await prepare(bytes);
  const states: unknown[] = [];
  const job = await client.print(doc, { printer: 'office', onState: (s) => states.push(s) });
  assert.equal(job.id, doc.id);
  assert.equal(job.status, 'pending');
  assert.equal(server.uploads.get(doc.id)?.chunks.size, 3);
  assert.deepEqual(states.at(-1), { id: doc.id, uploaded: true, attempt: undefined });

  const seen: string[] = [];
  for await (const j of client.watch(job.id, { interval: 1 })) seen.push(j.status);
  assert.deepEqual(seen, ['pending', 'processing', 'completed']);
});

test('a refused submit is a PrintError', async () => {
  const server = fakeServer();
  const client = new PrintClient({ pubkey: SERVER }, server.transport, signer);
  await client.login();
  await assert.rejects(client.submit('missing', 'office', {}, false), /Upload unavailable/);
  const doc = await prepare(new TextEncoder().encode('hi'));
  server.transport.call = async () => ({ isError: true, content: [{ type: 'text', text: 'Daily quota reached' }] });
  await assert.rejects(client.print(doc, { printer: 'office' }), (e: unknown) => {
    assert.ok(e instanceof PrintError);
    assert.equal(e.kind, 'refused');
    return true;
  });
});

test('signs in with CEP-75 when the transport reports server support', async () => {
  const kinds: number[] = [];
  const counting: ProofSigner = {
    ...signer,
    signEvent: (template) => (kinds.push(template.kind), signer.signEvent(template)),
  };
  const server = fakeServer('accept');
  const client = new PrintClient({ pubkey: SERVER }, server.transport, counting);
  const steps: string[] = [];
  const account = await client.login((step) => steps.push(step));
  assert.equal(account.pubkey, USER);
  assert.deepEqual(steps, ['contact', 'sign', 'verify']);
  assert.deepEqual(kinds, []); // The transport's authorize() asks the signer, not the client.
  assert.equal(client.account?.pubkey, USER);

  // A failed authorization against an optional server falls back to the legacy proof.
  const fallback = new PrintClient({ pubkey: SERVER }, fakeServer('decline').transport, counting);
  assert.equal((await fallback.login()).pubkey, USER);
  assert.deepEqual(kinds, [PROOF_KIND]);

  // A server that requires CEP-75 leaves no fallback.
  const declined = new PrintClient({ pubkey: SERVER }, fakeServer('decline', 'required').transport, counting);
  await assert.rejects(declined.login(), { message: AUTHORIZATION_DECLINED });
  assert.deepEqual(kinds, [PROOF_KIND]);
});
