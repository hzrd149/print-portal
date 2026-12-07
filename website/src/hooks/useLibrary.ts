import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { library, type JobRecord, type Preset } from '@/lib/library';

/** Changes whenever the local library is written; use it as a query key part to refetch. */
export function useLibraryVersion() {
  return useSyncExternalStore(library.subscribe, library.getVersion);
}

/** Remembered jobs for `user` (all users when omitted), newest first. */
export function useJobRecords(user?: string) {
  const version = useLibraryVersion();
  return useQuery<JobRecord[]>({
    queryKey: ['library', 'jobs', user ?? null, version],
    queryFn: () => library.list(user),
    staleTime: Infinity,
  });
}

/** Saved option presets, sorted by name. */
export function usePresets() {
  const version = useLibraryVersion();
  return useQuery<Preset[]>({
    queryKey: ['library', 'presets', version],
    queryFn: () => library.presets(),
    staleTime: Infinity,
  });
}

/** Library settings plus totals for the Settings page. */
export function useLibraryUsage() {
  const version = useLibraryVersion();
  return useQuery({
    queryKey: ['library', 'usage', version],
    queryFn: async () => ({ settings: library.settings(), ...(await library.usage()) }),
    staleTime: Infinity,
  });
}
