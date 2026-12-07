import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from '@/lib/library';
import { useLibrarySync } from '@/hooks/useLibrary';
import { LocalDataCard } from './LocalDataCard';

const storage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
};
const rec = (job: string, size: number, created: number) => ({
  server: 's',
  user: 'u',
  job,
  name: `${job}.pdf`,
  size,
  format: 'application/pdf',
  printer: 'office',
  options: {},
  created,
});

let lib: Library;

beforeEach(async () => {
  lib = new Library(new IDBFactory(), storage());
  await lib.setSettings({ keepFiles: true });
  await lib.record(rec('a', 2048, 1), new Uint8Array(2048));
  await lib.record(rec('b', 10, 2));
});

function Synced() {
  useLibrarySync(lib);
  return null;
}

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Synced />
      <LocalDataCard library={lib} />
    </QueryClientProvider>,
  );
}

const stat = (label: string) => screen.getByText(label).parentElement!.querySelector('dd')!.textContent;

describe('LocalDataCard', () => {
  it('shows what this browser keeps', async () => {
    renderCard();
    await waitFor(() => expect(stat('Jobs remembered')).toBe('2'));
    expect(stat('Files kept')).toBe('1');
    expect(stat('Space used')).toBe('2.0 KB');
    expect(screen.getByRole('switch', { name: 'Keep files for reprinting' })).toBeChecked();
  });

  it('forgets kept files after a confirm, keeping the names', async () => {
    const user = userEvent.setup();
    renderCard();
    await waitFor(() => expect(stat('Files kept')).toBe('1'));
    await user.click(screen.getByRole('button', { name: 'Forget kept files' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Forget files' }));
    await waitFor(() => expect(stat('Files kept')).toBe('0'));
    expect(stat('Jobs remembered')).toBe('2');
    expect(await lib.file('s', 'a')).toBeUndefined();
  });

  it('forgets everything after a confirm', async () => {
    const user = userEvent.setup();
    renderCard();
    await waitFor(() => expect(stat('Jobs remembered')).toBe('2'));
    await user.click(screen.getByRole('button', { name: 'Forget everything' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Forget everything' }));
    await waitFor(() => expect(stat('Jobs remembered')).toBe('0'));
    expect(await lib.list()).toEqual([]);
  });

  it('asks before turning keeping off, which deletes the files', async () => {
    const user = userEvent.setup();
    renderCard();
    const toggle = screen.getByRole('switch', { name: 'Keep files for reprinting' });
    await waitFor(() => expect(toggle).toBeChecked());
    await user.click(toggle);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stop and delete files' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Keep files for reprinting' })).not.toBeChecked());
    expect(lib.settings().keepFiles).toBe(false);
    expect((await lib.usage()).files).toBe(0);
  });
});
