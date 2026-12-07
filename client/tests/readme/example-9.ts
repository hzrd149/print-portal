import type { Job } from '@print-portal/client';
import type { PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context

// Your jobs, newest first, 50 per page; a shorter page is the last.
const history: Job[] = [];
for (let offset = 0; ; offset += 50) {
  const { jobs } = await client.call('jobs_list', { offset });
  history.push(...jobs);
  if (jobs.length < 50) break;
}

// Your quota and usage over the last 30 UTC days.
const stats = await client.call('jobs_stats', { days: 30 });
console.log(`${stats.remaining} of ${stats.daily_jobs} jobs left today`);
if (stats.invite) console.log('Guest invite, jobs left:', stats.invite.jobs_left);

// A tool newer than this library: name the result type yourself.
const extra = await client.call<{ note: string }>('some_future_tool', { verbose: true });
