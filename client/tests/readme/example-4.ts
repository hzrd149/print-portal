import type { PreparedDoc, PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
declare const doc: PreparedDoc; // context
const job = await client.print(doc, {
  printer: 'office',
  options: { copies: 2 },
  onProgress: ({ stage, share, detail }) =>
    console.log(stage, share === null ? '' : `${Math.round(share * 100)}%`, detail ?? ''),
});
console.log('Queued as', job.id, job.status);
