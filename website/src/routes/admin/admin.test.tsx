// The admin pages through the whole app (router, providers, connection pool,
// PrintClient login) against an in-memory server.
import { describe, expect, it } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AccountManager } from 'applesauce-accounts';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import { EventStore } from 'applesauce-core';
import { RelayPool } from 'applesauce-relay';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import type { NostrContext } from '@/lib/nostr/accounts';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';
import type { Account } from '@print-portal/client/protocol';
import { parseInvite } from '@/lib/invite';
import { FakeServer, storageWith } from './fake-server';

// cmdk measures its list; the test DOM may have no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
// cmdk scrolls the selected item into view.
Element.prototype.scrollIntoView ??= function () {};

/** Base UI switches are spans; they mark a disabled state with aria-disabled / data-disabled. */
const locked = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled');

const ownerKey = generateSecretKey();
const owner = getPublicKey(ownerKey);
const adminKey = generateSecretKey();
const admin = getPublicKey(adminKey);
const bobKey = generateSecretKey();
const bob = getPublicKey(bobKey);

const accounts: Account[] = [
  { pubkey: owner, admin: 1, owner: 1, enabled: 1, printers: 'office', daily_jobs: 10 },
  { pubkey: admin, admin: 1, owner: 0, enabled: 1, printers: 'office', daily_jobs: 10 },
  { pubkey: bob, admin: 0, owner: 0, enabled: 1, printers: '', daily_jobs: 10 },
];

function setup(path: string, me: Uint8Array, events: Parameters<EventStore['add']>[0][] = [], extra: Account[] = []) {
  const server = new FakeServer({ queues: ['office', 'lab'], accounts: [...accounts, ...extra], me: getPublicKey(me) });
  const storage = storageWith(server);
  const eventStore = new EventStore();
  for (const event of events) eventStore.add(event);
  const manager = new AccountManager();
  const account = PrivateKeyAccount.fromKey(me);
  manager.addAccount(account);
  manager.setActive(account);
  const nostr: NostrContext = { pool: new RelayPool(), eventStore, accounts: manager };
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders nostr={nostr} connector={server.connector} storage={storage}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { server, router, storage };
}

const profile = (key: Uint8Array, name: string) =>
  finalizeEvent({ kind: 0, created_at: 1, tags: [], content: JSON.stringify({ name }) }, key);

describe('Printers page', () => {
  it('flips a grant at once, saves it, and rolls back when the server refuses', async () => {
    const user = userEvent.setup();
    const { server } = setup('/app/admin/printers', ownerKey, [profile(bobKey, 'Bob')]);
    const bobLab = await screen.findByRole('switch', { name: 'Bob may print on lab' });
    expect(bobLab).not.toBeChecked();

    // Saved: the switch turns on before the server answers, and stays on.
    server.hold('admin_printers_grant');
    await user.click(bobLab);
    expect(screen.getByRole('switch', { name: 'Bob may print on lab' })).toBeChecked();
    act(() => server.release('admin_printers_grant'));
    await waitFor(() => expect(server.accounts.find((a) => a.pubkey === bob)?.printers).toBe('lab'));
    await waitFor(() => expect(locked(screen.getByRole('switch', { name: 'Bob may print on lab' }))).toBe(false));
    expect(screen.getByRole('switch', { name: 'Bob may print on lab' })).toBeChecked();
    expect(server.callsTo('admin_printers_grant')[0]?.args).toEqual({ printer: 'lab', pubkey: bob, granted: true });

    // Refused: it flips back and says why.
    server.failNext.set('admin_printers_grant', 'Unknown queue');
    await user.click(screen.getByRole('switch', { name: 'Bob may print on office' }));
    expect(await screen.findByText('Unknown queue')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Bob may print on office' })).not.toBeChecked());
    expect(server.accounts.find((a) => a.pubkey === bob)?.printers).toBe('lab');
  });

  it("keeps the owner's grants locked for a delegated admin", async () => {
    setup('/app/admin/printers', adminKey, [profile(ownerKey, 'Olivia')]);
    const ownerOffice = await screen.findByRole('switch', { name: 'Olivia may print on office' });
    expect(locked(ownerOffice)).toBe(true);
    expect(locked(screen.getByRole('switch', { name: 'Olivia may print on lab' }))).toBe(true);
    // The reason reaches screen readers, not only the tooltip.
    expect(ownerOffice).toHaveAccessibleDescription("Only the server owner changes the owner's printers");
  });

  it('does not report a saved grant on yourself as failed when the reload fails', async () => {
    const user = userEvent.setup();
    const { server } = setup('/app/admin/printers', ownerKey, [profile(ownerKey, 'Olivia')]);
    const mine = await screen.findByRole('switch', { name: 'Olivia may print on lab' });
    const before = screen.queryAllByText(/Could not grant/).length;
    server.failNext.set('printers_list', 'relay connection lost');
    await user.click(mine);
    await waitFor(() => expect(server.accounts.find((a) => a.pubkey === owner)?.printers).toBe('office,lab'));
    await waitFor(() => expect(server.callsTo('printers_list').length).toBeGreaterThan(1));
    // Toasts from earlier tests may linger; no new one may appear.
    expect(screen.queryAllByText(/Could not grant/)).toHaveLength(before);
  });

  it('shares the server as a web link, a Kehto Paja link and an nprofile', async () => {
    const user = userEvent.setup();
    setup('/app/admin/printers', ownerKey);
    await user.click(await screen.findByRole('button', { name: /Share/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/\/connect#server=nprofile1/)).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'QR code for the web link' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: /Napplet/ }));
    expect(within(dialog).getByText(/kehto\.github\.io.*intent=napplet%3Aprint%2Fopen/)).toBeInTheDocument();
  });
});

describe('Accounts page', () => {
  it('protects the owner row and edits other accounts', async () => {
    const user = userEvent.setup();
    const { server } = setup('/app/admin/accounts', ownerKey, [profile(ownerKey, 'Olivia'), profile(bobKey, 'Bob')]);

    const ownerEnabled = await screen.findByRole('switch', { name: 'Olivia is enabled' });
    expect(locked(ownerEnabled)).toBe(true);
    expect(ownerEnabled).toHaveAccessibleDescription(/owner/i);
    expect(locked(screen.getByRole('switch', { name: 'Olivia is an admin' }))).toBe(true);
    expect(locked(screen.getByRole('switch', { name: 'Bob is an admin' }))).toBe(false);

    // The owner's sheet offers no removal.
    await user.click(screen.getByRole('button', { name: 'Edit Olivia' }));
    const ownerSheet = await screen.findByRole('dialog');
    expect(within(ownerSheet).queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(within(ownerSheet).getByText(/cannot be removed, disabled or demoted/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Bob can be made an admin, disabled and removed.
    await user.click(screen.getByRole('switch', { name: 'Bob is an admin' }));
    await waitFor(() => expect(server.accounts.find((a) => a.pubkey === bob)?.admin).toBe(1));
    await user.click(screen.getByRole('switch', { name: 'Bob is enabled' }));
    await waitFor(() => expect(server.accounts.find((a) => a.pubkey === bob)?.enabled).toBe(0));

    await user.click(screen.getByRole('button', { name: 'Edit Bob' }));
    await user.click(await screen.findByRole('button', { name: 'Remove Bob' }));
    const confirm = await screen.findByRole('dialog', { name: 'Remove Bob?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(server.accounts.some((a) => a.pubkey === bob)).toBe(false));
    expect(server.callsTo('admin_users_remove')).toHaveLength(1);
  });

  it('rolls an admin switch back when the server refuses', async () => {
    const user = userEvent.setup();
    const { server } = setup('/app/admin/accounts', ownerKey, [profile(bobKey, 'Bob')]);
    server.failNext.set('admin_users_set_role', 'Server owner required');
    await user.click(await screen.findByRole('switch', { name: 'Bob is an admin' }));
    expect(await screen.findByText('Server owner required')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Bob is an admin' })).not.toBeChecked());
  });

  it('adds someone found by name among the owner’s follows', async () => {
    const user = userEvent.setup();
    const carolKey = generateSecretKey();
    const carol = getPublicKey(carolKey);
    const follows = finalizeEvent(
      {
        kind: 3,
        created_at: 1,
        tags: [
          ['p', carol],
          ['p', bob],
        ],
        content: '',
      },
      ownerKey,
    );
    const { server } = setup('/app/admin/accounts', ownerKey, [
      follows,
      profile(carolKey, 'Carol Singer'),
      profile(bobKey, 'Bob'),
    ]);
    await screen.findByRole('button', { name: 'Edit Bob' });
    await user.click(screen.getByRole('button', { name: 'Add account' }));
    await user.type(await screen.findByRole('combobox', { name: 'Find a person' }), 'singer');
    await user.click(await screen.findByRole('option', { name: /Carol Singer/ }));
    await user.click(await screen.findByRole('checkbox', { name: 'lab' }));
    const quota = screen.getByLabelText('Jobs per day');
    await user.clear(quota);
    await user.type(quota, '25');
    await user.click(screen.getByRole('button', { name: 'Add Carol Singer' }));
    await waitFor(() =>
      expect(server.callsTo('admin_users_add')[0]?.args).toEqual({
        pubkey: carol,
        printers: ['lab'],
        daily_jobs: 25,
        enabled: true,
      }),
    );
  });

  it('creates an invite with the chosen limits, shows the link once and never stores the key', async () => {
    const user = userEvent.setup();
    const { server, storage } = setup('/app/admin/accounts', ownerKey, [profile(bobKey, 'Bob')]);
    await screen.findByRole('button', { name: 'Edit Bob' });
    await user.click(screen.getByRole('button', { name: 'Create invite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create an invite' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'lab' }));
    await user.click(within(dialog).getByRole('button', { name: '1 day' }));
    await user.click(within(dialog).getByRole('button', { name: '20 prints' }));
    const before = Date.now();
    await user.click(within(dialog).getByRole('button', { name: 'Create invite' }));
    const result = await screen.findByRole('dialog', { name: 'Your invite link' });
    const args = server.callsTo('admin_invites_create')[0]!.args as Record<string, unknown>;
    expect(args).toMatchObject({ printers: ['lab'], daily_jobs: 10, max_jobs: 20 });
    expect(Number(args.expires)).toBeGreaterThanOrEqual(before + 86_400_000);
    expect(Number(args.expires)).toBeLessThan(Date.now() + 86_400_000 + 1000);
    // Only the public key went to the server; the link carries the matching secret.
    expect(JSON.stringify(server.calls)).not.toMatch(/nsec1/);
    const link = within(result).getByTitle(/\/invite#key=nsec1/).textContent!;
    const invite = parseInvite(new URL(link).hash);
    expect(invite.pubkey).toBe(args.pubkey);
    expect(invite.server.pubkey).toBe(server.pubkey);
    expect(invite.by).toBe(owner);
    expect(within(result).getByText(/works like a password/)).toBeInTheDocument();
    // Nothing the app saves holds the secret.
    expect(storage.dump()).not.toMatch(/nsec1/);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/nsec1/);
    await user.click(within(result).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(link)).toBeNull());
    // The new guest is listed with its limits.
    expect(await screen.findByText('Guest')).toBeInTheDocument();
    expect(screen.getByText(/20 of 20 prints left/)).toBeInTheDocument();
  });

  it('refuses an invite without any limit before calling the server', async () => {
    const user = userEvent.setup();
    const { server } = setup('/app/admin/accounts', ownerKey);
    await user.click(await screen.findByRole('button', { name: 'Create invite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create an invite' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'office' }));
    await user.click(within(dialog).getByRole('button', { name: 'No expiry' }));
    await user.click(within(dialog).getByRole('button', { name: 'No limit' }));
    expect(within(dialog).getByText(/needs an expiry, a print limit or both/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Create invite' })).toBeDisabled();
    expect(server.callsTo('admin_invites_create')).toHaveLength(0);
  });

  it('ends an invite early', async () => {
    const user = userEvent.setup();
    const guest = getPublicKey(generateSecretKey());
    const { server } = setup(
      '/app/admin/accounts?show=guests',
      ownerKey,
      [],
      [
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
          jobs_left: 2,
        },
      ],
    );
    expect(await screen.findByText(/2 of 5 prints left/)).toBeInTheDocument();
    expect(screen.getByText('Guests are never admins')).toBeInTheDocument();
    const edit = screen.getAllByRole('button', { name: /^Edit / }).at(-1)!;
    await user.click(edit);
    await user.click(await screen.findByRole('button', { name: 'End invite' }));
    const confirm = await screen.findByRole('dialog', { name: 'End this invite?' });
    await user.click(within(confirm).getByRole('button', { name: 'End invite' }));
    await waitFor(() => expect(server.accounts.find((a) => a.pubkey === guest)?.enabled).toBe(0));
  });

  it('lists members and guests on separate tabs with their counts', async () => {
    const user = userEvent.setup();
    const invite = (pubkey: string, extra: Partial<Account>): Account => ({
      pubkey,
      admin: 0,
      owner: 0,
      enabled: 1,
      printers: 'office',
      daily_jobs: 10,
      invite: 1,
      expires: null,
      max_jobs: 5,
      jobs_left: 5,
      ...extra,
    });
    const active = getPublicKey(generateSecretKey());
    setup(
      '/app/admin/accounts',
      ownerKey,
      [profile(bobKey, 'Bob')],
      [
        invite(active, {}),
        invite(getPublicKey(generateSecretKey()), { jobs_left: 0 }),
        invite(getPublicKey(generateSecretKey()), { enabled: 0 }),
      ],
    );
    await screen.findByRole('button', { name: 'Edit Bob' });
    const members = screen.getByRole('tab', { name: /Members/ });
    const guests = screen.getByRole('tab', { name: /Guests/ });
    expect(members).toHaveTextContent(String(accounts.length));
    expect(guests).toHaveTextContent('3');
    expect(screen.queryByText('Guest')).toBeNull();
    await user.click(guests);
    expect(await screen.findByText('1 active · 2 expired, ended or used up')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Guests' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Edit Bob' })).toBeNull();
  });

  it('is only for the owner', async () => {
    setup('/app/admin/accounts', adminKey);
    expect(await screen.findByRole('heading', { name: 'For the server owner' })).toBeInTheDocument();
  });
});

describe('Audit page', () => {
  it('reads rows as sentences and tells delegated admins what they cannot see', async () => {
    const server = setup('/app/admin/audit', adminKey, [profile(adminKey, 'Ada'), profile(bobKey, 'Bob')]).server;
    server.audit = [
      { id: 2, actor: admin, action: 'grant', target: bob, detail: 'lab', created: Date.now() },
      { id: 1, actor: owner, action: 'account', target: bob, detail: '{}', created: Date.now() - 1000 },
    ];
    expect(await screen.findByText(/granted/)).toHaveTextContent('Ada granted Bob access to lab');
    expect(screen.getByText(/only the server owner sees them/)).toBeInTheDocument();
    expect(screen.queryByText(/changed Bob/)).toBeNull();
  });
});
