import { INVALIDATES, type ToolName } from '@print-portal/client';
import type { PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
declare const id: string; // context

const cache = new Map<ToolName, unknown>();
try {
  await client.cancel(id);
} finally {
  for (const read of INVALIDATES.jobs_cancel ?? []) cache.delete(read); // jobs_list, jobs_get, jobs_stats
}
