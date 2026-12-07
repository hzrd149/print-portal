import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { createNostr } from '@print-portal/client/nostr';
import { ACTIVE_SERVER_KEY, SERVERS_KEY } from '@/lib/servers';
import { AppProviders } from '@/providers/AppProviders';
import { fakeConnector, type FakeServer } from '@/routes/jobs/fake-server';
import type { Job } from '../../../napplet/src/protocol';
import { toolKey, usePrinters, useTool, useToolMutation } from './useTool';

const SERVER = 'a'.repeat(64);
const job: Job = { id: 'j1', owner: 'u', printer: 'office', status: 'queued', created: 1, options: '{}' };

function setup() {
  const nostr = createNostr();
  const account = PrivateKeyAccount.generateNew();
  nostr.accounts.addAccount(account);
  nostr.accounts.setActive(account);
  const server: FakeServer = { calls: [], jobs: [{ ...job }] };
  const storage = new Map([
    [SERVERS_KEY, JSON.stringify([{ pubkey: SERVER, relays: ['wss://relay.example.com'], name: 'Home', added: 1 }])],
    [ACTIVE_SERVER_KEY, SERVER],
  ]);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AppProviders
      nostr={nostr}
      queryClient={queryClient}
      connector={fakeConnector({ [SERVER]: server }, account.pubkey)}
      storage={{
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => void storage.set(k, v),
        removeItem: (k) => void storage.delete(k),
      }}
    >
      {children}
    </AppProviders>
  );
  return { server, queryClient, wrapper, user: account.pubkey };
}

describe('usePrinters', () => {
  it('reads the printers_list loaded at sign-in, with the limits older servers omit', async () => {
    const { server, wrapper } = setup();
    const { result } = renderHook(() => usePrinters(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toMatchObject({ printers: ['office'], max_blob_bytes: 0, max_pending_uploads: 3 });
    // Fetched once, by the sign-in, not again by the hook.
    expect(server.calls.filter((c) => c.name === 'printers_list')).toHaveLength(1);
  });
});

describe('useToolMutation', () => {
  it('refetches the reads INVALIDATES lists for its tool', async () => {
    const { server, queryClient, wrapper, user } = setup();
    const { result } = renderHook(
      () => ({ list: useTool('jobs_list', { offset: 0 }), cancel: useToolMutation('jobs_cancel') }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.data?.jobs[0].status).toBe('queued'));
    const before = server.calls.filter((c) => c.name === 'jobs_list').length;
    await act(() => result.current.cancel.mutateAsync({ id: 'j1' }));
    await waitFor(() => expect(result.current.list.data?.jobs[0].status).toBe('cancelled'));
    expect(server.calls.filter((c) => c.name === 'jobs_list').length).toBe(before + 1);
    expect(queryClient.getQueryState(toolKey(SERVER, user, 'printers_list', {}))?.isInvalidated).toBe(false);
  });
});
