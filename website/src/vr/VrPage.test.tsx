// The /vr route: the 2D gate signed out and signed in, the shared print tray
// and jobs reaching the station's bridge, and old VR portal links. The
// three.js station itself is replaced by a stub (the test DOM has no WebGL); the
// scene is checked in a real browser instead.
import 'fake-indexeddb/auto';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import { nprofileEncode } from 'nostr-tools/nip19';
import { createNostr } from '@/lib/nostr/accounts';
import type { Job } from '@print-portal/client/protocol';
import { stageBytes } from '@/lib/print/stage';
import { tray } from '@/lib/print/store';
import { ACTIVE_SERVER_KEY, SERVERS_KEY } from '@/lib/servers';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';
import { fakeConnector, type FakeServer } from '@/routes/jobs/fake-server';
import type { VrBridge } from './bridge';
import type { VrStationProps } from './VrStation';

const station = vi.hoisted(() => ({ bridge: undefined as VrBridge | undefined, entered: 0 }));

vi.mock('./VrStation', () => ({
  VrStation: ({ bridge, onReady }: VrStationProps) => {
    station.bridge = bridge;
    useEffect(() => {
      onReady({
        enterVR: async () => void station.entered++,
        exitVR: async () => {},
        inVR: () => false,
        look: () => {},
      });
    }, [onReady]);
    return <div data-testid="vr-world" />;
  },
}));

afterEach(() => {
  tray.clear();
  station.bridge = undefined;
});

const SERVER = 'c'.repeat(64);

function storage(entries: [string, string][] = []) {
  const map = new Map(entries);
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function setup(path: string, { signedIn = true, saved = true } = {}) {
  const nostr = createNostr();
  const account = PrivateKeyAccount.generateNew();
  if (signedIn) {
    nostr.accounts.addAccount(account);
    nostr.accounts.setActive(account);
  }
  const server: FakeServer = {
    calls: [],
    jobs: [
      { id: 'job-1', owner: account.pubkey, printer: 'office', status: 'processing', created: 5, options: '{}' } as Job,
    ],
  };
  const store = storage(
    saved
      ? [
          [
            SERVERS_KEY,
            JSON.stringify([{ pubkey: SERVER, relays: ['wss://relay.example.com'], name: 'Home', added: 1 }]),
          ],
          [ACTIVE_SERVER_KEY, SERVER],
        ]
      : [],
  );
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders nostr={nostr} connector={fakeConnector({ [SERVER]: server }, account.pubkey)} storage={store}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { router, server, store };
}

describe('/vr', () => {
  it('asks a signed-out visitor to sign in first', async () => {
    setup('/vr', { signedIn: false });
    const identity = await screen.findByRole('region', { name: 'Identity' });
    expect(within(identity).getByRole('tab', { name: /Signer app/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ENTER 3D|JACK IN/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('vr-world')).not.toBeInTheDocument();
    expect(document.title).toBe('Print Portal VR');
  });

  it(
    'signs in to the active server, shows the shared tray and jobs, and enters the station',
    { timeout: 15_000 },
    async () => {
      const user = userEvent.setup();
      setup('/vr');
      const uplink = await screen.findByRole('region', { name: 'Uplink' });
      await within(uplink).findByText('Connected', { selector: 'p' });

      tray.add([await stageBytes('memo.txt', 'hello')]);
      expect(await screen.findByText(/1 document in the print tray: memo\.txt/)).toBeInTheDocument();

      await waitFor(() => expect(station.bridge?.state.connection.ready).toBe(true));
      const bridge = station.bridge!;
      await waitFor(() => expect(bridge.jobs.map((j) => j.id)).toEqual(['job-1']));
      expect(bridge.printers).toEqual(['office']);
      expect(bridge.docs.map((d) => d.name)).toEqual(['memo.txt']);
      expect(bridge.account?.daily_jobs).toBe(10);

      const enter = screen.getByRole('button', { name: 'JACK IN' });
      await waitFor(() => expect(enter).toBeEnabled());
      await user.click(enter);
      expect(screen.queryByRole('region', { name: 'Uplink' })).not.toBeInTheDocument();
      expect(bridge.message.text).toMatch(/^Welcome/);
      await user.click(screen.getByRole('button', { name: 'MENU' }));
      expect(screen.getByRole('button', { name: 'RETURN TO STATION' })).toBeInTheDocument();
    },
  );

  it('offers to add a server when none is saved', async () => {
    setup('/vr', { saved: false });
    const uplink = await screen.findByRole('region', { name: 'Uplink' });
    expect(within(uplink).getByLabelText('Server address')).toBeInTheDocument();
    expect(screen.getByText('Add a print server to enter.')).toBeInTheDocument();
  });

  it('sends old VR portal links from the site root to /vr and saves their server', async () => {
    const nprofile = nprofileEncode({ pubkey: 'e'.repeat(64), relays: ['wss://relay.example.com'] });
    const { router, store } = setup(`/?server=${nprofile}`, { saved: false });
    await waitFor(() => expect(router.state.location.pathname).toBe('/vr'));
    await waitFor(() => expect(store.map.get(ACTIVE_SERVER_KEY)).toBe('e'.repeat(64)));
    expect(router.state.location.search).toBe('');
  });
});
