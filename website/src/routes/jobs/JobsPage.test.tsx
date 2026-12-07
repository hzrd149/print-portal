import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { createNostr } from '@print-portal/client/nostr';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';
import { ACTIVE_SERVER_KEY, SERVERS_KEY } from '@/lib/servers';
import type { Job } from '../../../../napplet/src/protocol';
import { fakeConnector, type FakeServer } from './fake-server';

const HOME = 'a'.repeat(64);
const OFFICE = 'b'.repeat(64);

const job = (id: string, created: number, extra: Partial<Job> = {}): Job => ({
  id,
  owner: 'u',
  printer: 'office',
  status: 'completed',
  created,
  options: '{}',
  ...extra,
});

function setup(path: string) {
  const nostr = createNostr();
  const account = PrivateKeyAccount.generateNew();
  nostr.accounts.addAccount(account);
  nostr.accounts.setActive(account);
  const now = Date.now();
  const servers: Record<string, FakeServer> = {
    [HOME]: {
      calls: [],
      jobs: [
        job('11111111-aaaa', now - 1000, { status: 'queued' }),
        job('22222222-aaaa', now - 5000, { status: 'failed', reason: 'media-empty-error' }),
      ],
      stats: {
        today: 3,
        daily_jobs: 10,
        remaining: 7,
        days: [{ day: '2026-12-07', jobs: 3, copies: 5 }],
        by_status: { completed: 2, failed: 1 },
        by_printer: { office: 3 },
      },
    },
    [OFFICE]: { calls: [], jobs: [job('33333333-bbbb', now - 3000, { printer: 'lab', options: '{"copies":2}' })] },
  };
  const storage = new Map<string, string>([
    [
      SERVERS_KEY,
      JSON.stringify([
        { pubkey: HOME, relays: ['wss://relay.example.com'], name: 'Home', added: 1 },
        { pubkey: OFFICE, relays: ['wss://relay.example.com'], name: 'Office', added: 2 },
      ]),
    ],
    [ACTIVE_SERVER_KEY, HOME],
  ]);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders
      nostr={nostr}
      connector={fakeConnector(servers, account.pubkey)}
      storage={{
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => void storage.set(k, v),
        removeItem: (k) => void storage.delete(k),
      }}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { servers, router };
}

describe('JobsPage', () => {
  it('lists jobs from every server, newest first, and filters through the URL', async () => {
    const user = userEvent.setup();
    const { router } = setup('/app/jobs');
    const list = await screen.findByRole('list', { name: 'Jobs' }, { timeout: 5000 });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
    const names = within(list)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/Job 11111111.*Queued.*Home/);
    expect(names[1]).toMatch(/Job 33333333.*lab.*Office.*2 copies/);
    expect(names[2]).toMatch(/Failed.*media-empty-error/);

    await user.click(screen.getByRole('button', { name: 'Failed', pressed: false }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(router.state.location.search).toContain('status=failed');

    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'nothing like this');
    expect(await screen.findByRole('heading', { name: 'No jobs match' })).toBeInTheDocument();
  });

  it('opens a deep-linked job and cancels it after a confirm', async () => {
    const user = userEvent.setup();
    const { servers } = setup(`/app/jobs?job=${HOME}:11111111-aaaa`);
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByText('Waiting for its turn')).toBeInTheDocument();
    expect(within(sheet).getByText(/sent from another device/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Cancel job' }));
    const confirm = await screen.findByRole('dialog', { name: /Cancel Job 11111111/ });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel job' }));
    await waitFor(() => expect(servers[HOME].calls.some((c) => c.name === 'jobs_cancel')).toBe(true));
    expect(await within(sheet).findByText('Cancelled', { selector: '[data-slot=badge]' })).toBeInTheDocument();
  });
});

describe('UsagePage', () => {
  it('shows the quota and breakdowns for the active server', async () => {
    setup('/app/usage');
    expect(await screen.findByRole('meter', { name: "Today's jobs" })).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByText(/7 jobs left today/)).toBeInTheDocument();
    expect(screen.getByText('By status')).toBeInTheDocument();
    expect(screen.getByText('Printed', { selector: '[data-slot=badge]' })).toBeInTheDocument();
  });
});
