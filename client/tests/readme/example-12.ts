import { PrintClient, type Job, type ToolCallResult, type Transport } from '@print-portal/client';
import type { ProofSigner, ServerRef } from '@print-portal/client'; // context
declare const server: ServerRef; // context
declare const signer: ProofSigner; // context

const ok = (value: unknown): ToolCallResult => ({ structuredContent: value });
const fake: Transport = {
  async call(name, args, { timeoutMs }) {
    if (name !== 'jobs_get')
      return { isError: true, content: [{ type: 'text', text: `No tool ${name} (${timeoutMs} ms)` }] };
    const job: Job = {
      id: String(args.id),
      owner: 'ab'.repeat(32),
      printer: 'office',
      status: 'completed',
      created: Date.now(),
      options: '{}',
    };
    return ok(job);
  },
};
const job = await new PrintClient(server, fake, signer).job('5c0f…');
