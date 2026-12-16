import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrintCapabilities } from '@print-portal/client/print-options';

const USER = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const SERVER = 'fa984bd7dbb282f07e16e7ae87b26a2a7b9b90b7246a44771f0cf5ae58018f52';

// The runtime-injected domains this load offers (no fs, so Browse uses a plain input).
vi.hoisted(() => {
  (window as Window & { napplet?: unknown }).napplet = { identity: {}, outbox: {}, cvm: {}, storage: {} };
});

const caps: PrintCapabilities = {
  copies: 10,
  media: { supported: ['na_letter_8.5x11in', 'iso_a4_210x297mm'], default: 'na_letter_8.5x11in' },
  mediaSizes: [],
  sides: { supported: ['one-sided', 'two-sided-long-edge'], default: 'one-sided' },
  color: { supported: ['color', 'monochrome'], default: 'color' },
  orientation: { supported: [3, 4], default: null },
  scaling: { supported: ['auto', 'fit', 'none'], default: 'auto' },
  numberUp: { supported: [1, 2], default: 1 },
  pageRanges: true,
  borderless: false,
};

const tools: Record<string, (args: Record<string, unknown>) => unknown> = {
  auth_challenge: () => ({ session: 's', challenge: 'c', server: SERVER }),
  login: () => ({ pubkey: USER, admin: 0, owner: 0, enabled: 1, printers: 'office,lab', daily_jobs: 10 }),
  printers_list: () => ({
    printers: ['lab', 'office'],
    formats: { office: ['application/pdf', 'text/plain'] },
    options: { office: caps, lab: null },
    max_blob_bytes: 0,
  }),
  jobs_list: () => ({
    jobs: [
      { id: 'j1', owner: USER, printer: 'office', status: 'completed', created: Date.now(), options: '{"copies":2}' },
    ],
  }),
  logout: () => ({}),
};
const stubs = { ...tools };
/** A tool that answers with an error (`isError`) instead of a result. */
class ToolError extends Error {}
const callTool = vi.fn(async (_server: unknown, name: string, args: Record<string, unknown>) => {
  await new Promise((r) => setTimeout(r, 5));
  const tool = tools[name];
  if (!tool) return { isError: true, content: [{ type: 'text', text: `Not stubbed: ${name}` }] };
  try {
    return { structuredContent: tool(args) };
  } catch (e) {
    if (e instanceof ToolError) return { isError: true, content: [{ type: 'text', text: e.message }] };
    throw e;
  }
});
const calls = (name: string) => callTool.mock.calls.filter(([, tool]) => tool === name).map(([, , args]) => args);

afterEach(() => {
  for (const name of Object.keys(tools)) if (!(name in stubs)) delete tools[name];
  Object.assign(tools, stubs);
  callTool.mockClear();
});

vi.mock('@napplet/sdk', () => ({
  identity: { getPublicKey: async () => USER, onChanged: () => ({ close() {} }) },
  outbox: { publish: async (event: object) => ({ event: { ...event, pubkey: USER, id: '0', sig: '0' } }) },
  cvm: { callTool: (...args: [unknown, string, Record<string, unknown>]) => callTool(...args) },
  storage: {
    getItem: async (key: string) =>
      key.startsWith('recent-servers:')
        ? JSON.stringify([{ address: SERVER, used: Date.now(), printer: 'office' }])
        : null,
    setItem: async () => {},
  },
  intent: { onDelivery: () => ({ close() {} }) },
  common: { getProfile: async () => ({ ok: false }) },
}));

const { Portal } = await import('./Portal');

async function signIn() {
  const user = userEvent.setup();
  render(<Portal user={USER} />);
  await user.click(await screen.findByRole('button', { name: /Server fa984bd7/ }));
  await screen.findByRole('navigation', { name: 'Sections' }, { timeout: 3000 });
  return user;
}

const TEXT = 'Hello, printer.\n';
const job = (id: string) => ({ id, owner: USER, printer: 'office', status: 'pending', created: Date.now() });

const paneButton = (name: string) =>
  within(screen.getByRole('group', { name: 'Print a document' })).getByRole('button', { name });

/** Sign in and pick a small text file through the plain file input (this shell has no fs). */
async function pickText() {
  const user = await signIn();
  await waitFor(() => expect(screen.getByLabelText('Sides')).toHaveValue('one-sided'));
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File([TEXT], 'hello.txt', { type: 'text/plain' });
  // The test DOM's File may have no arrayBuffer().
  file.arrayBuffer ??= async () => new TextEncoder().encode(TEXT).buffer;
  await user.upload(input, file);
  await screen.findByText(/hello\.txt/);
  return user;
}

describe('Portal', () => {
  it('lists remembered servers before signing in', async () => {
    render(<Portal user={USER} />);
    expect(await screen.findByText('Your print servers')).toBeInTheDocument();
    expect(screen.getByText(/Last printed on office/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forget server fa984bd7…018f52' })).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
  });

  it("applies a remembered printer's defaults once printers_list arrives", async () => {
    await signIn();
    // `lab` comes first in the list, but `office` was the last printer used here.
    expect(screen.getByLabelText('Printer')).toHaveValue('office');
    await waitFor(() => expect(screen.getByLabelText('Sides')).toHaveValue('one-sided'));
    expect(screen.getByLabelText('Color')).toHaveValue('color');
    expect(screen.getByLabelText('Scaling')).toHaveValue('auto');
    expect(screen.getByLabelText(/^Paper/)).toHaveValue('na_letter_8.5x11in');
    expect(screen.getByText('Signed in')).toBeInTheDocument();
  });

  it('marks the open section and lists jobs with the shared status badge', async () => {
    const user = await signIn();
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(nav).getByRole('button', { name: 'Print' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('button', { name: 'Accounts' })).not.toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'My jobs' }));
    expect(within(nav).getByRole('button', { name: 'My jobs' })).toHaveAttribute('aria-current', 'page');
    const jobs = screen.getByRole('listbox', { name: 'Print jobs' });
    const row = within(jobs).getByRole('option');
    expect(within(row).getByText('Printed')).toBeInTheDocument();
    expect(within(row).getByText(/2 copies/)).toBeInTheDocument();
    row.focus();
    await user.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('switches to the queue defaults when the printer changes', async () => {
    const user = await signIn();
    await waitFor(() => expect(screen.getByLabelText('Sides')).toHaveValue('one-sided'));
    await user.selectOptions(screen.getByLabelText('Printer'), 'lab');
    // lab has no capabilities: no settings rows.
    expect(screen.queryByLabelText('Sides')).not.toBeInTheDocument();
  });

  it('prints a small file in chunks through the library', async () => {
    tools.uploads_begin = () => ({ positions: [] });
    tools.uploads_put = () => ({});
    tools.jobs_submit = (args) => job(args.id as string);
    const user = await pickText();
    await user.click(paneButton('Print'));
    expect(await screen.findByText('Job pending')).toBeInTheDocument();
    const [begin] = calls('uploads_begin');
    expect(begin).toMatchObject({ size: TEXT.length });
    expect(calls('uploads_put')).toEqual([{ id: begin!.id, pos: 0, data: btoa(TEXT) }]);
    expect(calls('jobs_submit')).toEqual([
      { id: begin!.id, printer: 'office', options: expect.objectContaining({ sides: 'one-sided' }) },
    ]);
    expect(screen.getByText('No file selected')).toBeInTheDocument();
  });

  it('asks whether a lost submit landed before retrying, and never submits twice', async () => {
    tools.uploads_begin = () => ({ positions: [] });
    tools.uploads_put = () => ({});
    tools.jobs_submit = () => {
      throw Error('Request timed out');
    };
    const user = await pickText();
    await user.click(paneButton('Print'));
    expect(await screen.findByText(/No answer from the print server/)).toBeInTheDocument();
    const id = calls('jobs_submit')[0]!.id as string;
    // The submit did land: the retry finds the job instead of uploading or submitting again.
    tools.jobs_get = (args) => job(args.id as string);
    await user.click(paneButton('Retry'));
    expect(await screen.findByText('Job pending')).toBeInTheDocument();
    expect(calls('jobs_get')).toEqual([{ id }]);
    expect(calls('jobs_submit')).toHaveLength(1);
    expect(calls('uploads_begin')).toHaveLength(1);
  });

  it('refuses other settings while a lost submit may still land', async () => {
    tools.uploads_begin = () => ({ positions: [] });
    tools.uploads_put = () => ({});
    tools.jobs_submit = () => {
      throw Error('Request timed out');
    };
    tools.jobs_get = () => {
      throw new ToolError('Job unavailable');
    };
    const user = await pickText();
    await user.click(paneButton('Print'));
    expect(await screen.findByText(/No answer from the print server/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Sides'), 'two-sided-long-edge');
    await user.click(paneButton('Retry'));
    expect(await screen.findByText(/The last attempt may still be printing/)).toBeInTheDocument();
    expect(calls('jobs_submit')).toHaveLength(1);
    expect(calls('uploads_begin')).toHaveLength(1);
  });

  it('signs in again when the server forgot the session', async () => {
    let expired = true;
    tools.uploads_begin = () => {
      if (expired) {
        expired = false;
        throw new ToolError('Sign in again');
      }
      return { positions: [] };
    };
    tools.uploads_put = () => ({});
    tools.jobs_submit = (args) => job(args.id as string);
    const user = await pickText();
    await user.click(paneButton('Print'));
    expect(await screen.findByText('Job pending')).toBeInTheDocument();
    expect(calls('login')).toHaveLength(2);
    expect(calls('uploads_begin')).toHaveLength(2);
  });
});
