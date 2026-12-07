// Jobs as the admin tools return them.
import type { Job } from '@print-portal/client/protocol';

/** A job as the admin tools return it (with the CUPS job id). */
export type AdminJob = Job & { cups_id?: number | null };
