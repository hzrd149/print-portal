import { QueryClient } from '@tanstack/react-query';

/** Tool results stay fresh for 15 s; failed calls retry once (PrintClient already re-logs in on "Sign in again"). */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false },
    },
  });
}
