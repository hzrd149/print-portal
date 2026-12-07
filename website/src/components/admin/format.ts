// Small, pure text helpers for the admin pages. Job statuses, ids and times
// live in components/jobs/job-model.ts.

/** The queues in a comma-separated grant string. */
export const grantsOf = (printers: string | undefined) => (printers ?? '').split(',').filter(Boolean);

/** "a, b and c". */
export function listText(items: readonly string[]) {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** "1 job", "3 jobs". */
export const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;
