import { useState } from 'react';
import { errorText } from '@print-portal/client/jobs';

/** Run one sign-in attempt at a time, with a status line and a readable error. */
export function useLoginAction(onDone: () => void) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  const run = async (pending: string, action: () => unknown) => {
    setBusy(pending);
    setError(undefined);
    try {
      await action();
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  return { busy, error, setBusy, setError, run };
}
