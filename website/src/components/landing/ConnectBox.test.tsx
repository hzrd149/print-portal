import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { nprofileEncode } from 'nostr-tools/nip19';
import { connectTarget, parseServerInput } from '@/lib/servers';
import { ConnectBox } from './ConnectBox';

const PUBKEY = 'a'.repeat(64);
const RELAYS = ['wss://relay.example.org'];

function ConnectStub() {
  const { search, hash } = useLocation();
  return <p data-testid="target">{connectTarget(search, hash)}</p>;
}

function renderBox() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <ConnectBox /> },
      { path: '/connect', element: <ConnectStub /> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('ConnectBox', () => {
  it('goes to /connect with a valid nprofile', async () => {
    const user = userEvent.setup();
    const router = renderBox();
    const nprofile = nprofileEncode({ pubkey: PUBKEY, relays: RELAYS });
    await user.type(screen.getByLabelText('Server address or share link'), nprofile);
    await user.click(screen.getByRole('button', { name: /Connect/ }));
    const target = await screen.findByTestId('target');
    expect(router.state.location.pathname).toBe('/connect');
    expect(parseServerInput(target.textContent ?? '')).toEqual({ pubkey: PUBKEY, relays: RELAYS });
  });

  it('accepts a share link and passes on the server inside it', async () => {
    const user = userEvent.setup();
    const router = renderBox();
    const nprofile = nprofileEncode({ pubkey: PUBKEY, relays: RELAYS });
    await user.type(
      screen.getByLabelText('Server address or share link'),
      `https://print.example/connect#server=${nprofile}{Enter}`,
    );
    await screen.findByTestId('target');
    expect(router.state.location.pathname).toBe('/connect');
    expect(parseServerInput(screen.getByTestId('target').textContent ?? '').pubkey).toBe(PUBKEY);
  });

  it('shows a friendly error and stays put for an invalid address', async () => {
    const user = userEvent.setup();
    const router = renderBox();
    const input = screen.getByLabelText('Server address or share link');
    await user.type(input, 'npub1notreal');
    await user.click(screen.getByRole('button', { name: /Connect/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a server nprofile, npub, hex key or a share link.',
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(router.state.location.pathname).toBe('/');

    await user.type(input, 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for an address when the box is empty', async () => {
    const user = userEvent.setup();
    renderBox();
    await user.click(screen.getByRole('button', { name: /Connect/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Paste the server address/);
  });
});
