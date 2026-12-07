// The local library (job names, kept files, presets) through TanStack Query.
// Every query lives under ['library']; `useLibrarySync` invalidates them all
// whenever the library is written.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { library as appLibrary, type JobRecord, type Library, type Preset } from '@/lib/library';

/** Refetch every library query after each write. Mounted once, in AppProviders. */
export function useLibrarySync(library: Library = appLibrary) {
  const qc = useQueryClient();
  useEffect(() => library.subscribe(() => void qc.invalidateQueries({ queryKey: ['library'] })), [library, qc]);
}

/** Remembered jobs for `user` (all users when omitted), newest first. */
export function useJobRecords(user?: string) {
  return useQuery<JobRecord[]>({
    queryKey: ['library', 'jobs', user ?? null],
    queryFn: () => appLibrary.list(user),
    staleTime: Infinity,
  });
}

/** Saved option presets, sorted by name. */
export function usePresets() {
  return useQuery<Preset[]>({
    queryKey: ['library', 'presets'],
    queryFn: () => appLibrary.presets(),
    staleTime: Infinity,
  });
}

/** Library settings plus totals for the Settings page. */
export function useLibraryUsage(library: Library = appLibrary) {
  return useQuery({
    queryKey: ['library', 'usage'],
    queryFn: async () => ({ settings: library.settings(), ...(await library.usage()) }),
    staleTime: Infinity,
  });
}
