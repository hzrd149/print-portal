import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import { createNostr } from '@print-portal/client/nostr';
import type { Link } from '@print-portal/client/cvm';
import { NO_CAPABILITIES } from '../../../../napplet/src/print-options';
import type { Job } from '../../../../napplet/src/protocol';
import type { Connector } from '@/lib/connections';
import { library } from '@/lib/library';
import { tray } from '@/lib/print/store';
import { ACTIVE_SERVER_KEY, SERVERS_KEY } from '@/lib/servers';
import { AppProviders } from '@/providers/AppProviders';
import { routes } from '@/routes';

const SERVER = 'c'.repeat(64);
const SESSION = 'd'.repeat(64);
const JOB = '0b6c1f0e-4f8e-4b1e-9d55-1f0b8c3c2a11';

beforeAll(() => {
  // jsdom's Blob cannot read itself as an ArrayBuffer; browsers can.
  if (!Blob.prototype.arrayBuffer)
    Blob.prototype.arrayBuffer = function (this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
});

afterEach(() => tray.clear());

/** A print server in memory with one queue, `office`, that takes PDFs and text. */
function fakeServer(user: string) {
  const submitted: Record<string, unknown>[] = [];
  const answer = (name: string, args: Record<string, unknown>): unknown => {
    switch (name) {
      case 'auth_challenge':
        return { session: SESSION, challenge: 'e'.repeat(64), server: SERVER };
      case 'login':
        return { pubkey: user, admin: 0, owner: 0, enabled: 1, printers: 'office', daily_jobs: 20 };
      case 'printers_list':
        return {
          printers: ['office'],
          formats: { office: ['application/pdf', 'text/plain'] },
          options: {
            office: {
              ...NO_CAPABILITIES,
              copies: 5,
              media: { supported: ['na_letter_8.5x11in'], default: 'na_letter_8.5x11in' },
              scaling: { supported: ['none'], default: null },
              mediaSizes: [{ x: [7000, 22000], y: [15000, 30000] }],
              sides: { supported: ['one-sided', 'two-sided-long-edge'], default: 'one-sided' },
            },
          },
          max_blob_bytes: 0,
          max_pending_uploads: 2,
        };
      case 'uploads_begin':
        return { positions: [] };
      case 'uploads_put':
        return {};
      case 'jobs_submit': {
        submitted.push(args);
        return {
          id: args.id as string,
          owner: user,
          printer: args.printer as string,
          status: 'accepted',
          created: 1,
          options: JSON.stringify(args.options),
        } satisfies Job;
      }
      case 'logout':
        return {};
    }
    throw Error(`unexpected ${name}`);
  };
  const connector: Connector = async () => {
    const client = {
      callTool: async ({ name, arguments: args }: { name: string; arguments: Record<string, unknown> }) => {
        const result = answer(name, args ?? {});
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      },
      close: async () => {},
    } as unknown as Link['client'];
    return { client, session: SESSION, close: async () => {} };
  };
  return { connector, submitted };
}

function renderPrint(path = '/app', account = PrivateKeyAccount.generateNew()) {
  const nostr = createNostr();
  nostr.accounts.addAccount(account);
  nostr.accounts.setActive(account);
  const storage = new Map<string, string>([
    [SERVERS_KEY, JSON.stringify([{ pubkey: SERVER, relays: ['wss://relay.example.com'], name: 'Home', added: 1 }])],
    [ACTIVE_SERVER_KEY, SERVER],
  ]);
  const fake = fakeServer(account.pubkey);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders
      nostr={nostr}
      connector={fake.connector}
      storage={{
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => void storage.set(k, v),
        removeItem: (k) => void storage.delete(k),
      }}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...fake, router, user: account.pubkey };
}

describe('PrintPage', () => {
  it('stages a picked file and prints it with the batch settings', async () => {
    const { submitted, user } = renderPrint();
    expect(await screen.findByRole('heading', { name: 'Drop files here to print' })).toBeInTheDocument();
    await screen.findByText('Prints PDF or Plain text.');

    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    await userEvent.upload(input, new File(['Hello, printer!\n'], 'hello.txt', { type: 'text/plain' }));
    const tray = await screen.findByRole('region', { name: /The tray/ });
    expect(within(tray).getByText('hello.txt')).toBeInTheDocument();
    expect(within(tray).getByText('Ready to print')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /One more copy/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Print/ }));
    expect(await within(tray).findByText(/Sent to/)).toBeInTheDocument();
    expect(within(tray).getByRole('link', { name: 'View job' })).toHaveAttribute(
      'href',
      expect.stringMatching(new RegExp(`^/app/jobs\\?job=${SERVER}%3A`)),
    );
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toMatchObject({ printer: 'office', options: { copies: 2 } });
    await waitFor(async () => expect((await library.list(user)).map((r) => r.name)).toEqual(['hello.txt']));
  });

  it('turns a quick note into a PDF in the tray', async () => {
    renderPrint();
    await screen.findByText('Prints PDF or Plain text.');
    await userEvent.click(screen.getByRole('button', { name: 'Write a note' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), 'Groceries');
    await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'Milk{Enter}Eggs');
    await userEvent.click(screen.getByRole('button', { name: 'Add to the tray' }));
    const tray = await screen.findByRole('region', { name: /The tray/ });
    expect(await within(tray).findByText('Groceries.pdf')).toBeInTheDocument();
    expect(within(tray).getByText('PDF')).toBeInTheDocument();
    expect(within(tray).getByText('Note')).toBeInTheDocument();
  });

  it('submits the custom card size instead of inheriting the named batch paper', async () => {
    const { submitted } = renderPrint();
    await screen.findByText('Prints PDF or Plain text.');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Paper/ }), 'na_letter_8.5x11in');
    await userEvent.click(screen.getByRole('button', { name: 'Write a note' }));
    const editor = within(screen.getByRole('dialog', { name: 'Quick note' }));
    await userEvent.selectOptions(editor.getByRole('combobox', { name: /Layout/ }), 'card');
    await userEvent.selectOptions(editor.getByRole('combobox', { name: /Paper/ }), 'custom');
    await userEvent.type(editor.getByRole('textbox', { name: 'Note' }), 'Pickup slip');
    await userEvent.click(editor.getByRole('button', { name: 'Add to the tray' }));
    await screen.findByText('Ready to print');
    await userEvent.click(screen.getByRole('button', { name: /^Print/ }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0].options).toEqual({ mediaSize: { x: 7620, y: 21590 }, scaling: 'none' });
  });

  it('refuses to reprint a job another account sent', async () => {
    await library.setSettings({ keepFiles: true });
    const other = '9b6c1f0e-4f8e-4b1e-9d55-1f0b8c3c2a11';
    await library.record(
      {
        server: SERVER,
        user: 'f'.repeat(64),
        job: other,
        name: 'Secret.txt',
        size: 7,
        format: 'text/plain',
        printer: 'office',
        options: {},
        created: 1,
      },
      new TextEncoder().encode('Secret\n'),
    );
    renderPrint(`/app?reprint=${SERVER}:${other}`);
    expect(await screen.findByText(/Another account sent this job/)).toBeInTheDocument();
    expect(screen.queryByText('Secret.txt')).not.toBeInTheDocument();
  });

  it('loads a kept job back into the tray from a reprint link', async () => {
    const account = PrivateKeyAccount.generateNew();
    await library.setSettings({ keepFiles: true });
    await library.record(
      {
        server: SERVER,
        user: account.pubkey,
        job: JOB,
        name: 'Boarding pass.txt',
        size: 9,
        format: 'text/plain',
        printer: 'office',
        options: { sides: 'two-sided-long-edge' },
        created: 1,
      },
      new TextEncoder().encode('Gate 12\n\n'),
    );
    const { router } = renderPrint(`/app?reprint=${SERVER}:${JOB}`, account);
    const tray = await screen.findByRole('region', { name: /The tray/ });
    expect(await within(tray).findByText('Boarding pass.txt')).toBeInTheDocument();
    expect(within(tray).getByText('Reprint')).toBeInTheDocument();
    expect(within(tray).getByText('Own settings')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });
});
