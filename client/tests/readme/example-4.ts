import type { PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
const { jobs } = await client.call('admin_jobs_list', { status: 'unknown' });
await client.call('admin_printers_grant', { printer: 'office', pubkey: jobs[0].owner, granted: true });
const stats = await client.call('jobs_stats', { days: 30 });
console.log(`${stats.remaining} of ${stats.daily_jobs} jobs left today`);
