// The /invite route through the whole app (router, providers, connection
// pool, PrintClient login) against an in-memory server, plus the guest banner.
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AccountManager } from 'applesauce-accounts';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import { EventStore } from 'applesauce-core';
import { RelayPool } from 'applesauce-relay';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import type { NostrContext } from '@print-portal/client/nostr';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';
import { accountLabel } from '@/lib/accounts';
import { scrubFragment, siteInviteLink } from '@/lib/invite';
import { ACTIVE_SERVER_KEY, serverNprofile, SERVERS_KEY } from '@/lib/servers';
import type { Account } from '../../../../napplet/src/protocol';
import { FakeServer } from '../admin/fake-server';

const ownerKey = generateSecretKey();
const owner = getPublicKey(ownerKey);

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function setup(limits: Partial<Account>, signedInAs?: Uint8Array) {
  const secret = generateSecretKey();
  const guest = getPublicKey(secret);
  const server = new FakeServer({
    queues: ['office'],
    accounts: [
      { pubkey: owner, admin: 1, owner: 1, enabled: 1, printers: 'office', daily_jobs: 10 },
      {
        pubkey: guest,
        admin: 0,
        owner: 0,
        enabled: 1,
        printers: 'office',
        daily_jobs: 10,
        invite: 1,
        expires: null,
        max_jobs: 5,
        jobs_left: 3,
        ...limits,
      },
    ],
    me: guest,
  });
  const relays = ['wss://relay.example.com'];
  const link = siteInviteLink(
    { secret, server: serverNprofile({ pubkey: server.pubkey, relays }), by: owner, name: 'Office' },
    'https://print.example/',
  );
  const hash = new URL(link).hash;
  // The address bar holds the secret until the page removes it.
  window.history.pushState({}, '', `/invite${hash}`);
  const manager = new AccountManager();
  if (signedInAs) {
    const other = PrivateKeyAccount.fromKey(signedInAs);
    manager.addAccount(other);
    manager.setActive(other);
  }
  const nostr: NostrContext = { pool: new RelayPool(), eventStore: new EventStore(), accounts: manager };
  const storage = memoryStorage();
  const router = createMemoryRouter(routes, { initialEntries: [`/invite${hash}`] });
  render(
    <AppProviders nostr={nostr} connector={server.connector} storage={storage}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { server, guest, manager, storage, router, secret };
}

afterEach(() => window.history.replaceState({}, '', '/'));

describe('invite links', () => {
  it('drops the fragment from the address bar', () => {
    window.history.pushState({ keep: 1 }, '', '/invite?x=1#key=nsec1abc&server=x');
    expect(scrubFragment()).toBe(true);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/invite?x=1');
    expect(window.history.state).toEqual({ keep: 1 });
    expect(scrubFragment()).toBe(false);
  });
});

describe('/invite', () => {
  it('signs in with the guest key, adds the server and shows the guest limits', async () => {
    const user = userEvent.setup();
    const { server, guest, manager, storage, router } = setup({});
    const start = await screen.findByRole('button', { name: 'Start printing' });
    expect(window.location.hash).toBe('');
    expect(screen.getByText('Office')).toBeInTheDocument();
    expect(screen.getByText(/kept in this browser/)).toBeInTheDocument();
    await user.click(start);
    expect(manager.active?.pubkey).toBe(guest);
    expect(accountLabel(manager.active!)).toBe('Guest (Office)');
    expect(JSON.parse(storage.map.get(SERVERS_KEY)!)).toMatchObject([{ pubkey: server.pubkey, name: 'Office' }]);
    expect(storage.map.get(ACTIVE_SERVER_KEY)).toBe(server.pubkey);
    await waitFor(() => expect(router.state.location.pathname).toBe('/app'));
    expect(await screen.findByText('Guest access')).toBeInTheDocument();
    expect(await screen.findByText('3 of 5 prints left')).toBeInTheDocument();
    expect(server.callsTo('login')).toHaveLength(1);
  });

  it('adds the guest next to an account already signed in', async () => {
    const user = userEvent.setup();
    const { guest, manager } = setup({}, ownerKey);
    await user.click(await screen.findByRole('button', { name: 'Add as another account' }));
    expect(manager.accounts.map((a) => a.pubkey)).toEqual([owner, guest]);
    expect(manager.active?.pubkey).toBe(guest);
  });

  it('tells a guest whose invite is used up to ask for a new one', async () => {
    const user = userEvent.setup();
    setup({ jobs_left: 0 });
    await user.click(await screen.findByRole('button', { name: 'Start printing' }));
    expect(await screen.findByText('This invite has no prints left')).toBeInTheDocument();
    expect(screen.getByText(/Ask the owner for a new invite/)).toBeInTheDocument();
  });

  it('explains a broken link', async () => {
    window.history.pushState({}, '', '/invite#server=x');
    const router = createMemoryRouter(routes, { initialEntries: ['/invite#server=x'] });
    const nostr: NostrContext = {
      pool: new RelayPool(),
      eventStore: new EventStore(),
      accounts: new AccountManager(),
    };
    render(
      <AppProviders nostr={nostr} storage={memoryStorage()}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    expect(await screen.findByText("That invite link didn't work")).toBeInTheDocument();
    expect(screen.getByText(/incomplete/)).toBeInTheDocument();
  });
});
