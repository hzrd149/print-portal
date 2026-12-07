import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LZString from 'lz-string';
import { nprofileEncode } from 'nostr-tools/nip19';
import { toast } from 'sonner';
import { GENERIC_SERVER, PUBLIC_GUIDE_URL, PUBLIC_SITE, SHAKESPEARE_URL } from '@/build/prompts';
import { BuildClientDialog, SHAKESPEARE_TOAST } from './BuildClientDialog';

const NPROFILE = nprofileEncode({ pubkey: 'a'.repeat(64), relays: ['wss://relay.example.org'] });

function setup(nprofile?: string) {
  const user = userEvent.setup();
  // userEvent installs its own clipboard; spy on it after setup.
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const success = vi.spyOn(toast, 'success');
  render(<BuildClientDialog open onOpenChange={() => {}} nprofile={nprofile} serverName={nprofile && 'Office'} />);
  const copied = () => writeText.mock.lastCall?.[0] ?? '';
  return { user, writeText, open, success, copied };
}

afterEach(() => vi.restoreAllMocks());

describe('BuildClientDialog', () => {
  it('copies the short prompt with the server address and the hosted guide', async () => {
    const { user, copied } = setup(NPROFILE);
    expect(screen.getByRole('heading', { name: 'Build your own client for Office' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Copy prompt$/ }));
    expect(copied()).toContain(NPROFILE);
    // The builders fetch the public site's copy, wherever this app runs.
    expect(copied()).toContain(PUBLIC_GUIDE_URL);
    // The link for the reader points at this site's own copy.
    expect(screen.getByRole('link', { name: /Open the guide/ })).toHaveAttribute(
      'href',
      `${window.location.origin}/build/context.md`,
    );
  });

  it('leaves the address out when asked', async () => {
    const { user, copied } = setup(NPROFILE);
    await user.click(screen.getByRole('switch', { name: /Leave the server address out/ }));
    await user.click(screen.getByRole('button', { name: /^Copy prompt$/ }));
    expect(copied()).not.toContain(NPROFILE);
    expect(copied()).toContain(GENERIC_SERVER);
    await user.click(screen.getByRole('button', { name: /Copy full context/ }));
    expect(copied()).toContain('# Build a Print Portal client');
    expect(copied()).toContain(GENERIC_SERVER);
    const replit = screen.getByRole('link', { name: /Open in Replit/ }).getAttribute('href') ?? '';
    const prompt = LZString.decompressFromEncodedURIComponent(new URL(replit).searchParams.get('prompt') ?? '');
    expect(prompt).not.toContain(NPROFILE);
  });

  it('copies the full context and puts it in the Replit link', async () => {
    const { user, copied } = setup(NPROFILE);
    await user.click(screen.getByRole('button', { name: /Copy full context/ }));
    expect(copied()).toContain('# Build a Print Portal client');
    expect(copied()).toContain(`Server address: \`${NPROFILE}\``);
    const link = screen.getByRole('link', { name: /Open in Replit/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const url = new URL(link.getAttribute('href') ?? '');
    expect(url.origin + url.pathname).toBe('https://replit.com/');
    expect(url.searchParams.get('stack')).toBe('Build');
    expect(url.searchParams.get('referrer')).toBe(PUBLIC_SITE);
    const prompt = LZString.decompressFromEncodedURIComponent(url.searchParams.get('prompt') ?? '');
    expect(prompt).toContain(copied());
  });

  it('copies the prompt, then opens Shakespeare in a new tab', async () => {
    const { user, writeText, open, success, copied } = setup(NPROFILE);
    await user.click(screen.getByRole('button', { name: /Copy prompt & open Shakespeare/ }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(copied()).toContain(NPROFILE);
    expect(success).toHaveBeenCalledWith(SHAKESPEARE_TOAST, expect.anything());
    expect(open).toHaveBeenCalledWith(SHAKESPEARE_URL, '_blank', 'noopener,noreferrer');
    expect(writeText.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
  });

  it('does not open Shakespeare when the clipboard is blocked', async () => {
    const { user, writeText, open } = setup(NPROFILE);
    writeText.mockRejectedValueOnce(new Error('denied'));
    await user.click(screen.getByRole('button', { name: /Copy prompt & open Shakespeare/ }));
    expect(open).not.toHaveBeenCalled();
  });

  it('switches to the inline prompt', async () => {
    const { user, copied } = setup(NPROFILE);
    await user.click(screen.getByRole('switch', { name: /Put the essentials in the prompt/ }));
    await user.click(screen.getByRole('button', { name: /^Copy prompt$/ }));
    expect(copied()).toContain('auth_challenge');
    expect(copied()).not.toContain('/build/context.md');
  });

  it('builds a generic prompt, or one for a pasted server', async () => {
    const { user, copied } = setup();
    expect(screen.queryByRole('switch', { name: /Leave the server address out/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Copy prompt$/ }));
    expect(copied()).toContain(GENERIC_SERVER);

    const input = screen.getByLabelText('Server address (optional)');
    await user.type(input, 'not a server');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    await user.click(input);
    await user.paste(NPROFILE);
    expect(input).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: /^Copy prompt$/ }));
    expect(copied()).toContain(NPROFILE);
  });
});
