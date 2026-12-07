import { createContext } from 'react';
import type { ConnectionPool } from '@/lib/connections';
import type { ServerStore } from '@/lib/servers';

export interface ServerContextValue {
  store: ServerStore;
  pool: ConnectionPool;
}

export const ServerContext = createContext<ServerContextValue | null>(null);
