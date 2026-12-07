import type { PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
declare const id: string; // context
const stop = new AbortController();
setTimeout(() => stop.abort(), 10 * 60_000); // stop following after ten minutes
for await (const job of client.watch(id, { interval: 5000, signal: stop.signal })) {
  console.log(job.status, job.reason ?? '');
  if (job.status === 'held') await client.cancel(job.id);
}
