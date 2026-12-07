import { useState, type ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { AccountsProvider, EventStoreProvider } from 'applesauce-react/providers';
import type { NostrContext } from '@print-portal/client/nostr';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Connector } from '@/lib/connections';
import { getNostr } from '@/lib/nostr';
import { createQueryClient } from '@/lib/query';
import type { ServerStorage } from '@/lib/servers';
import { useLibrarySync } from '@/hooks/useLibrary';
import { ServerProvider } from './ServerProvider';
import { SignInProvider } from './SignInProvider';
import { ThemeProvider } from './ThemeProvider';

export interface AppProvidersProps {
  children: ReactNode;
  /** Defaults to the app-wide context from `getNostr()`. */
  nostr?: NostrContext;
  /** Server list storage; defaults to localStorage. */
  storage?: ServerStorage;
  /** How to reach a print server; defaults to `connectNostr`. */
  connector?: Connector;
  queryClient?: QueryClient;
}

/** Every provider the app needs, outermost first. Tests pass their own nostr context, storage and connector. */
export function AppProviders({ children, nostr, storage, connector, queryClient }: AppProvidersProps) {
  const [context] = useState(() => nostr ?? getNostr());
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <QueryClientProvider client={client}>
      <EventStoreProvider eventStore={context.eventStore}>
        <AccountsProvider manager={context.accounts}>
          <ThemeProvider>
            <ServerProvider storage={storage} connector={connector}>
              <LibrarySync />
              <TooltipProvider>
                <SignInProvider>
                  {children}
                  <Toaster position="top-center" />
                </SignInProvider>
              </TooltipProvider>
            </ServerProvider>
          </ThemeProvider>
        </AccountsProvider>
      </EventStoreProvider>
    </QueryClientProvider>
  );
}

function LibrarySync() {
  useLibrarySync();
  return null;
}
