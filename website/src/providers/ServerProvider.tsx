import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useActiveAccount } from 'applesauce-react/hooks';
import { toolQueryOptions } from '@/hooks/useTool';
import { ConnectionPool, type Connector } from '@/lib/connections';
import { tray } from '@/lib/print/store';
import { ServerStore, type ServerStorage } from '@/lib/servers';
import { signing } from '@/lib/signing';
import { ServerContext } from './server-context';

export interface ServerProviderProps {
  children: ReactNode;
  /** Defaults to localStorage. */
  storage?: ServerStorage;
  /** Defaults to `nostrTransport`; tests pass an in-memory transport. */
  connector?: Connector;
}

/**
 * The saved server list and the connection pool. Signs every connection in as
 * the active applesauce account, and starts over when that account changes.
 */
export function ServerProvider({ children, storage, connector }: ServerProviderProps) {
  const [store] = useState(() => new ServerStore(storage ?? localStorage));
  const queryClient = useQueryClient();
  // Loading printers_list into the query cache doubles as the login check.
  const [pool] = useState(
    () =>
      new ConnectionPool(connector, (client, server, user) =>
        queryClient.fetchQuery(toolQueryOptions({ server: { pubkey: server }, user, client }, 'printers_list', {})),
      ),
  );
  const account = useActiveAccount();

  useEffect(() => {
    const before = pool.userPubkey;
    pool.setUser(
      account
        ? {
            pubkey: account.pubkey,
            signer: {
              getPublicKey: async () => account.pubkey,
              signEvent: (t) => signing.track(account.signEvent(t)),
            },
          }
        : undefined,
    );
    // The tray, and cached tool results, belong to the previous account.
    tray.setUser(account?.pubkey);
    if (before && before !== account?.pubkey) queryClient.removeQueries({ queryKey: ['tool'] });
  }, [account, pool, queryClient]);

  useEffect(() => () => pool.closeAll(), [pool]);

  return <ServerContext value={{ store, pool }}>{children}</ServerContext>;
}
