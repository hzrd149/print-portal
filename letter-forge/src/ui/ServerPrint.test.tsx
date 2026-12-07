import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrintState } from '@print-portal/client/print';
import type { Job } from '@print-portal/client/protocol';
import { emptyLetter } from '../model.ts';
import type { PrintServerSession } from '../print-target.ts';
import { EditorProvider, useEditor } from './store';

vi.mock('@napplet/sdk', () => ({ identity: { getPublicKey: async () => '' } }));

// One PDF per letter version: any edit changes its bytes.
vi.mock('../pdf.ts', async (importOriginal) => {
  const pdf = async (letter: object) => new TextEncoder().encode(`%PDF-1.7 ${JSON.stringify(letter)}`);
  return { ...(await importOriginal<object>()), letterPdf: pdf, sidePdf: pdf };
});

const sendPdf = vi.fn();
const session: PrintServerSession = {
  address: 'nprofile1test',
  server: {} as never,
  user: 'u',
  account: {} as never,
  client: { job: vi.fn(async () => Promise.reject(Error('Job unavailable'))) } as never,
  printers: { printers: ['office', 'lab'], formats: {}, options: { office: null, lab: null }, maxBlobBytes: 0 },
};

vi.mock('../print-target.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectServer: async () => session,
  refreshPrinters: async () => session,
  loadRecentServers: async () => [],
  saveRecentServers: async () => {},
  sendPdf: (...args: unknown[]) => sendPdf(...args),
  watchLetterJob: async function* () {},
}));

const { ServerPrint } = await import('./ServerPrint');

const job = (id: string, printer = 'office'): Job => ({
  id,
  owner: 'u',
  printer,
  status: 'completed',
  created: 0,
  options: '{}',
});

/** A submit that got no answer: the client saved an unconfirmed attempt, then failed. */
function unanswered(id: string) {
  sendPdf.mockImplementationOnce(async (_s, _pdf, printer: string, options, send) => {
    send.onState({ id, uploaded: true, attempt: { printer, options, at: Date.now() } } satisfies PrintState);
    throw Error('The server did not answer');
  });
}

let editor: ReturnType<typeof useEditor>;
function Grab() {
  editor = useEditor();
  return null;
}

async function setup() {
  const user = userEvent.setup();
  render(
    <EditorProvider initial={emptyLetter()}>
      <Grab />
      <ServerPrint metrics={null} />
    </EditorProvider>,
  );
  await user.type(screen.getByPlaceholderText('nprofile1…'), 'nprofile1test');
  await user.click(screen.getByRole('button', { name: /Connect/ }));
  await screen.findByRole('button', { name: /Print side 1/ });
  return user;
}

const lastState = () => (sendPdf.mock.lastCall?.[4] as { state?: PrintState }).state;

describe('ServerPrint retries', () => {
  beforeEach(() => sendPdf.mockReset());

  it('keeps an unanswered attempt across a refresh, so the retry reuses its id', async () => {
    const user = await setup();
    unanswered('first');
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await screen.findByText('The server did not answer');

    await user.click(screen.getByRole('button', { name: 'Ask the server for its printers again' }));
    sendPdf.mockResolvedValueOnce(job('first'));
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await waitFor(() => expect(sendPdf).toHaveBeenCalledTimes(2));
    expect(lastState()?.id).toBe('first');
  });

  it('warns when the printer changes under an unanswered attempt and still hands it to the client', async () => {
    const user = await setup();
    unanswered('first');
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await screen.findByText('The server did not answer');

    await user.selectOptions(screen.getByRole('combobox'), 'lab');
    expect(screen.getByText(/Side 1 sent to office got no answer, so it may still print/)).toBeInTheDocument();
    sendPdf.mockRejectedValueOnce(Error('The last attempt may still be printing'));
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await waitFor(() => expect(sendPdf).toHaveBeenCalledTimes(2));
    expect(lastState()?.id).toBe('first');

    // Only the person's word drops it.
    await user.click(screen.getByRole('button', { name: /Forget it/ }));
    expect(screen.queryByText(/may still print/)).not.toBeInTheDocument();
    sendPdf.mockResolvedValueOnce(job('second', 'lab'));
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await waitFor(() => expect(sendPdf).toHaveBeenCalledTimes(3));
    expect(lastState()).toBeUndefined();
  });

  it('never sends an edited letter under the old upload', async () => {
    const user = await setup();
    // An upload that finished, but whose submit was refused: nothing can print.
    sendPdf.mockImplementationOnce(async (_s, _pdf, _printer, _options, send) => {
      send.onState({ id: 'first', uploaded: true } satisfies PrintState);
      throw Error('Printer paused');
    });
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await screen.findByText('Printer paused');

    act(() => editor.update((l) => ({ ...l, created: l.created - 1 })));
    sendPdf.mockResolvedValueOnce(job('second'));
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await waitFor(() => expect(sendPdf).toHaveBeenCalledTimes(2));
    expect(lastState()).toBeUndefined();
  });

  it('holds an edited letter while the unanswered old version may still print', async () => {
    const user = await setup();
    unanswered('first');
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await screen.findByText('The server did not answer');

    act(() => editor.update((l) => ({ ...l, created: l.created - 1 })));
    await user.click(screen.getByRole('button', { name: /Print side 1/ }));
    await screen.findByText(/from before your edit, got no answer and may still print/);
    expect(sendPdf).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Check it' })).toBeInTheDocument();
  });
});
