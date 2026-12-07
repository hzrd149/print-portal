// TanStack Query over CVM tool calls. Keys are
// ['tool', serverPubkey, userPubkey, toolName, args], so results never mix
// across servers or accounts, and a mutation can invalidate a whole tool.
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseQueryOptions,
} from '@tanstack/react-query';
import type { PrintClient } from '@print-portal/client/cvm';
import { useServer, useServerConnection, type ServerHandle } from './useServers';

export type ToolArgs = Record<string, unknown>;

/** The query key for a tool call; omit trailing parts to match more (for invalidation). */
export function toolKey(server?: string, user?: string, name?: string, args?: ToolArgs): QueryKey {
  const key: unknown[] = ['tool', server, user, name, args];
  while (key.length > 1 && key[key.length - 1] === undefined) key.pop();
  return key;
}

/**
 * Query options for `name(args)` on a server handle, for `useQueries` across
 * servers. Disabled until the handle is signed in.
 */
export function toolQueryOptions<T>(target: ServerHandle, name: string, args: ToolArgs = {}) {
  const client: PrintClient | undefined = target.client;
  return {
    queryKey: toolKey(target.server?.pubkey ?? '', target.user ?? '', name, args),
    queryFn: () => {
      if (!client) throw Error('Not signed in to this server');
      return client.call<T>(name, args);
    },
    enabled: !!client,
  } satisfies UseQueryOptions<T>;
}

export interface UseToolOptions<T> extends Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> {
  /** A saved server's pubkey; defaults to the active server. */
  server?: string;
}

/** Call a read-only tool on the active (or given) server and cache the result. */
export function useTool<T>(name: string, args: ToolArgs = {}, options: UseToolOptions<T> = {}) {
  const { server, enabled = true, ...rest } = options;
  const active = useServer();
  const other = useServerConnection(server);
  const target = server ? other : active;
  const base = toolQueryOptions<T>(target, name, args);
  return useQuery<T>({ ...rest, ...base, enabled: base.enabled && enabled });
}

export interface UseToolMutationOptions<T, A extends ToolArgs> extends Omit<
  UseMutationOptions<T, Error, A>,
  'mutationFn'
> {
  /** A saved server's pubkey; defaults to the active server. */
  server?: string;
  /** Tool names whose cached results to refetch once it settles (success or error), e.g. ['jobs_list']. */
  invalidates?: string[];
}

/** Call a tool that changes something; `mutate(args)` runs it on the active (or given) server. */
export function useToolMutation<T, A extends ToolArgs = ToolArgs>(
  name: string,
  options: UseToolMutationOptions<T, A> = {},
) {
  const { server, invalidates = [], onSettled, ...rest } = options;
  const queryClient = useQueryClient();
  const active = useServer();
  const other = useServerConnection(server);
  const target = server ? other : active;
  return useMutation<T, Error, A>({
    ...rest,
    mutationFn: (args) => {
      if (!target.client) throw Error('Not signed in to this server');
      return target.client.call<T>(name, args);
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
