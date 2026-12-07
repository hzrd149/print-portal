import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createNostr } from '@print-portal/client/nostr';
import type { Connector } from '@/lib/connections';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';
import { GATEWAY_README_URL, GATEWAY_STEPS } from '@/components/gateway/steps';
import { LANDING_TITLE } from './LandingPage';

const offline: Connector = () => Promise.reject(Error('offline'));

function renderLanding(path = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders nostr={createNostr()} connector={offline}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

describe('LandingPage', () => {
  it('renders the hero, the connect box and every section', async () => {
    renderLanding();
    expect(
      await screen.findByRole('heading', { level: 1, name: /Print from anywhere to your own printer, privately/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Got a server address?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Server address or share link')).toBeInTheDocument();
    for (const [id, title] of [
      ['privacy', /nobody in between/],
      ['how-it-works', /four steps/],
      ['features', /small print shop/],
      ['self-host', /Your own print server/],
      ['clients', /many ways in/],
      ['gateway', /normal printer on your computer/],
      ['faq', /Questions, answered/],
    ] as const) {
      const section = document.getElementById(id);
      expect(section, id).not.toBeNull();
      expect(within(section!).getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
    expect(document.title).toBe(LANDING_TITLE);
  });

  it('tells the privacy story', async () => {
    renderLanding();
    const privacy = await screen.findByRole('region', { name: /nobody in between/ });
    for (const point of [
      'No open ports',
      'End-to-end encrypted',
      'An npub allowlist',
      'Filenames stay with you',
      'Big files sealed first',
    ])
      expect(within(privacy).getByRole('heading', { name: point })).toBeInTheDocument();
  });

  it('offers the main calls to action and a copyable self-host snippet', async () => {
    renderLanding();
    const hero = await screen.findByRole('region', { name: /Print from anywhere/ });
    expect(within(hero).getByRole('link', { name: /Open the app/ })).toHaveAttribute('href', '/app');
    expect(within(hero).getByRole('link', { name: /Connect to a server/ })).toHaveAttribute('href', '/#connect');
    expect(screen.getByRole('button', { name: 'Copy Docker Compose' })).toBeInTheDocument();
    expect(screen.getByText(/docker compose run --rm print-portal pubkey/)).toBeInTheDocument();
    expect(within(hero).getByRole('link', { name: /Enter VR/ })).toHaveAttribute('href', '/vr');
    const clients = screen.getByRole('region', { name: /many ways in/ });
    expect(within(clients).getByRole('link', { name: /Enter VR/ })).toHaveAttribute('href', '/vr');
  });

  it('shows the gateway path and its setup steps', async () => {
    renderLanding();
    const gateway = await screen.findByRole('region', { name: /normal printer on your computer/ });
    expect(within(gateway).getByRole('list', { name: /printed through the gateway/ })).toBeInTheDocument();
    const steps = within(within(gateway).getByRole('list', { name: 'Gateway setup' })).getAllByRole('listitem');
    expect(steps.map((step) => within(step).getByRole('heading').textContent)).toEqual(
      GATEWAY_STEPS.map((step) => step.title),
    );
    expect(within(gateway).getByRole('button', { name: 'Copy Install and start the gateway' })).toBeInTheDocument();
    expect(within(gateway).getByText('bun gateway')).toBeInTheDocument();
    expect(within(gateway).getByText(/lpadmin -p print-portal -E -v "\$uri" -m everywhere/)).toBeInTheDocument();
    expect(within(gateway).getByRole('link', { name: /Read the gateway guide/ })).toHaveAttribute(
      'href',
      GATEWAY_README_URL,
    );
    const clients = screen.getByRole('region', { name: /many ways in/ });
    expect(within(clients).getByRole('link', { name: /Print from any app/ })).toHaveAttribute('href', '/#gateway');
  });

  it('opens old /web/ links at the root', async () => {
    const router = renderLanding('/web/connect?x=1#server=abc');
    await waitFor(() => expect(router.state.location.pathname).toBe('/connect'));
    expect(router.state.location.search).toBe('?x=1');
  });
});
