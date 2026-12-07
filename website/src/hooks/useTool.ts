// TanStack Query over CVM tool calls. Keys are
// ['tool', serverPubkey, userPubkey, toolName, args], so results never mix
// across servers or accounts, and a mutation can invalidate a whole tool. The
// tool name types the arguments and the result (`Tools` in
// @print-portal/client/tools), and a mutation refetches the reads its tool
// makes stale (`INVALIDATES`).
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { INVALIDATES, type ToolArgs, type ToolName, type ToolResult } from '@print-portal/client/tools';
import type { PrintClient } from '@print-portal/client/cvm';
import { DEFAULT_MAX_PENDING_UPLOADS } from '../../../napplet/src/protocol';
import { useServer, useServerConnection } from './useServers';

export { INVALIDATES };
export type { ToolArgs, ToolName, ToolResult };

/** The query key for a tool call; omit trailing parts to match more (for invalidation). */
export function toolKey(server?: string, user?: string, name?: ToolName, args?: object): QueryKey {
  const key: unknown[] = ['tool', server, user, name, args];
  while (key.length > 1 && key[key.length - 1] === undefined) key.pop();
  return key;
}

/** Where a tool runs: a server, the signed-in user and their client (a `ServerHandle` fits). */
export interface ToolTarget {
  server?: { pubkey: string };
  user?: string;
  client?: PrintClient;
}

/**
 * Query options for `name(args)` on a server handle, for `useQueries` across
 * servers. Disabled until the handle is signed in.
 */
export function toolQueryOptions<N extends ToolName>(target: ToolTarget, name: N, args: ToolArgs<N>) {
  const client = target.client;
  return {
    queryKey: toolKey(target.server?.pubkey ?? '', target.user ?? '', name, args),
    queryFn: (): Promise<ToolResult<N>> => {
      if (!client) throw Error('Not signed in to this server');
      return client.call(name, args);
    },
    enabled: !!client,
  } satisfies UseQueryOptions<ToolResult<N>>;
}

export interface UseToolOptions<R, D = R> extends Omit<UseQueryOptions<R, Error, D>, 'queryKey' | 'queryFn'> {
  /** A saved server's pubkey; defaults to the active server. */
  server?: string;
}

/** Call a read-only tool on the active (or given) server and cache the result. */
export function useTool<N extends ToolName, D = ToolResult<N>>(
  name: N,
  args: ToolArgs<N>,
  options: UseToolOptions<ToolResult<N>, D> = {},
) {
  const { server, enabled = true, ...rest } = options;
  const active = useServer();
  const other = useServerConnection(server);
  const target = server ? other : active;
  const base = toolQueryOptions(target, name, args);
  return useQuery<ToolResult<N>, Error, D>({ ...rest, ...base, enabled: base.enabled && enabled });
}

export interface UseToolMutationOptions<N extends ToolName> extends Omit<
  UseMutationOptions<ToolResult<N>, Error, ToolArgs<N>>,
  'mutationFn'
> {
  /** A saved server's pubkey; defaults to the active server. */
  server?: string;
  /** Tools whose cached results to refetch once it settles (success or error); defaults to `INVALIDATES[name]`. */
  invalidates?: readonly ToolName[];
}

/** Call a tool that changes something; `mutate(args)` runs it on the active (or given) server. */
export function useToolMutation<N extends ToolName>(name: N, options: UseToolMutationOptions<N> = {}) {
  const { server, invalidates = INVALIDATES[name] ?? [], onSettled, ...rest } = options;
  const queryClient = useQueryClient();
  const active = useServer();
  const other = useServerConnection(server);
  const target = server ? other : active;
  return useMutation<ToolResult<N>, Error, ToolArgs<N>>({
    ...rest,
    mutationFn: (args) => {
      if (!target.client) throw Error('Not signed in to this server');
      return target.client.call(name, args);
    },
    // After an error too: a timed-out call may still have changed the server,
    // so optimistic switches resync with what it really holds.
    onSettled: async (...params) => {
      await Promise.all(
        invalidates.map((tool) =>
          queryClient.invalidateQueries({ queryKey: toolKey(target.server?.pubkey, target.user, tool) }),
        ),
      );
      await onSettled?.(...params);
    },
  });
}

/** `printers_list` from older servers lacks the limits; these are what they enforce. */
function withDefaults(list: ToolResult<'printers_list'>) {
  return {
    ...list,
    formats: list.formats ?? {},
    options: list.options ?? {},
    max_blob_bytes: list.max_blob_bytes ?? 0,
    max_pending_uploads: list.max_pending_uploads ?? DEFAULT_MAX_PENDING_UPLOADS,
  };
}

export type ServerPrinters = ReturnType<typeof withDefaults>;

/**
 * The queues you may print to on the active (or given) server, what each takes
 * and the server's limits. Loaded at sign-in and kept for a minute (the server
 * caches capabilities as long); invalidate `printers_list` to reload sooner.
 */
export function usePrinters(server?: string) {
  return useTool('printers_list', {}, { server, select: withDefaults, staleTime: 60_000 });
}
