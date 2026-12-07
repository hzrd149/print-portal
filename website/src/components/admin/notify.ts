import { toast } from 'sonner';
import { describeProblem } from '@/lib/errors';

/** Show a failed tool call as a toast, in kind words. */
export function toastProblem(error: unknown, what?: string) {
  const problem = describeProblem(error);
  toast.error(what ?? problem.title, {
    description: problem.kind === 'unknown' ? problem.detail : problem.hint,
  });
}
