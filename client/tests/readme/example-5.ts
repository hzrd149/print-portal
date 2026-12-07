import { PrintError, type Job, type PrintState } from '@print-portal/client';
import type { PreparedDoc, PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
declare const doc: PreparedDoc; // context

let state: PrintState | undefined; // persist this with the document to resume after a restart
let job: Job | undefined;
for (let attempt = 0; !job; attempt++) {
  try {
    job = await client.print(doc, { printer: 'office', state, onState: (s) => (state = s) });
  } catch (e) {
    if (!(e instanceof PrintError) || e.kind === 'refused' || attempt === 3) throw e;
    await new Promise((r) => setTimeout(r, 5000));
  }
}
