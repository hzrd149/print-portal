import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createNostr } from '@print-portal/client/nostr';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import type { Connector } from '@/lib/connections';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';

// Never reached in these tests: nothing connects until a server is saved and someone is signed in.
const offline: Connector = () => Promise.reject(Error('offline'));

function renderApp(path: string, nostr = createNostr()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders nostr={nostr} connector={offline}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

describe('App', () => {
  it('shows the sign-in screen in the app when signed out', async () => {
    renderApp('/app');
    expect(await screen.findByRole('heading', { name: 'Sign in to start printing' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Extension/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Signer app/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Key/ })).toBeInTheDocument();
  });

  it('asks for a server once signed in', async () => {
    const nostr = createNostr();
    const account = PrivateKeyAccount.generateNew();
    nostr.accounts.addAccount(account);
    nostr.accounts.setActive(account);
    renderApp('/app', nostr);
    expect(await screen.findByRole('heading', { name: 'Add your first print server' })).toBeInTheDocument();
    expect(screen.getByLabelText('Server address')).toBeInTheDocument();
  });

  it('shows the landing page at the root', async () => {
    renderApp('/');
    expect(await screen.findByRole('link', { name: /Open app/ })).toBeInTheDocument();
  });
});
