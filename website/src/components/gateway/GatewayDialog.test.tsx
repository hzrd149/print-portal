import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { nprofileEncode } from 'nostr-tools/nip19';
import { GatewayDialog } from './GatewayDialog';
import { bodyParts, GATEWAY_ADD_PRINTER, GATEWAY_README_URL, GATEWAY_RUN, GATEWAY_STEPS } from './steps';

const NPROFILE = nprofileEncode({ pubkey: 'b'.repeat(64), relays: ['wss://relay.example.org'] });

afterEach(() => vi.restoreAllMocks());

describe('GatewayDialog', () => {
  it('fills the server address into the add-server step', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<GatewayDialog open onOpenChange={() => {}} nprofile={NPROFILE} serverName="Office" />);

    expect(screen.getByRole('heading', { name: 'Print from your computer to Office' })).toBeInTheDocument();
    const steps = within(screen.getByRole('list', { name: 'Gateway setup' })).getAllByRole('listitem');
    expect(steps).toHaveLength(GATEWAY_STEPS.length);
    const serverStep = steps[GATEWAY_STEPS.findIndex((s) => s.id === 'server')];
    expect(within(serverStep).getByText(NPROFILE)).toBeInTheDocument();

    await user.click(within(serverStep).getByRole('button', { name: 'Copy server address' }));
    expect(writeText).toHaveBeenLastCalledWith(NPROFILE);

    await user.click(screen.getByRole('button', { name: 'Copy Install and start the gateway' }));
    expect(writeText).toHaveBeenLastCalledWith(GATEWAY_RUN);
    await user.click(screen.getByRole('button', { name: 'Copy Add the printer to CUPS' }));
    expect(writeText).toHaveBeenLastCalledWith(GATEWAY_ADD_PRINTER);

    expect(screen.getByRole('link', { name: /Read the gateway guide/ })).toHaveAttribute('href', GATEWAY_README_URL);
  });
});

describe('bodyParts', () => {
  it('splits labels and code from text', () => {
    expect(bodyParts('Choose **Add server**, then run `bun gateway`.')).toEqual([
      { text: 'Choose ', kind: 'text' },
      { text: 'Add server', kind: 'label' },
      { text: ', then run ', kind: 'text' },
      { text: 'bun gateway', kind: 'code' },
      { text: '.', kind: 'text' },
    ]);
  });
});
