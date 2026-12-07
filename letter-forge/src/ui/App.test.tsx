import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

// This load offers NAP-STORAGE only (no cvm, so no print server).
vi.hoisted(() => {
  (window as Window & { napplet?: unknown }).napplet = { storage: {} };
});

const data = new Map<string, string>();
const setItem = vi.fn(async (key: string, value: string) => void data.set(key, value));
vi.mock('@napplet/sdk', () => ({
  storage: {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => setItem(key, value),
    removeItem: async (key: string) => void data.delete(key),
    keys: async () => [...data.keys()],
  },
  identity: { getPublicKey: async () => '' },
}));
vi.mock('./thumbnail', () => ({ letterThumbnail: async () => undefined }));
vi.mock('../render/SideSvg.tsx', async (importOriginal) => {
  const { fakeMetrics } = await import('../test/fake-metrics');
  const metrics = fakeMetrics();
  return { ...(await importOriginal<object>()), useLetterMetrics: () => metrics };
});
vi.mock('./design/DesignView', () => ({ DesignView: () => <div>Design canvas</div> }));
vi.mock('./FoldPreview', () => ({ FoldPreview: () => <div>Fold preview</div> }));

const { App } = await import('./App');

describe('App', () => {
  it('starts a letter from the empty desk and autosaves what is written', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('A fresh sheet is waiting.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New letter' }));
    await user.click(await screen.findByRole('radio', { name: /A4/ }));
    await user.click(screen.getByRole('button', { name: 'Start writing' }));

    const editor = await screen.findByRole('textbox', { name: 'Letter' });
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write' })).toHaveAttribute('aria-current', 'page');

    setItem.mockClear();
    editor.innerHTML = '<p>Dear friend,</p><div>It has been <b>too</b> long.</div>';
    fireEvent.input(editor);

    await waitFor(
      () => {
        const saved = setItem.mock.calls.find(([key]) => key.startsWith('draft:'));
        expect(saved).toBeTruthy();
        const record = JSON.parse(saved![1]) as {
          letter: { body: { runs: { text: string; bold?: boolean }[] }[]; paper: { id: string } };
        };
        expect(record.letter.paper.id).toBe('iso_a4_210x297mm');
        expect(record.letter.body).toHaveLength(2);
        expect(record.letter.body[1]!.runs).toEqual([
          { text: 'It has been ' },
          { text: 'too', bold: true },
          { text: ' long.' },
        ]);
      },
      { timeout: 3000 },
    );
    expect(await screen.findAllByText('Saved')).not.toHaveLength(0);

    // Back on the desk, the draft is listed.
    await user.click(screen.getByRole('button', { name: 'Back to your drafts' }));
    expect(await screen.findByRole('button', { name: 'Open Untitled letter' })).toBeInTheDocument();
  });

  it('keeps the user on the letter when leaving cannot save, until they choose to leave without saving', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'New letter' }));
    await user.click(screen.getByRole('button', { name: 'Start writing' }));
    const editor = await screen.findByRole('textbox', { name: 'Letter' });

    setItem.mockImplementation(async () => {
      throw Error('quota exceeded');
    });
    try {
      editor.innerHTML = '<p>Unsaved words</p>';
      fireEvent.input(editor);
      await user.click(screen.getByRole('button', { name: 'Back to your drafts' }));
      expect(await screen.findByRole('heading', { name: 'Your latest changes are not saved' })).toBeInTheDocument();
      expect(screen.getByText(/Storage is full/)).toBeInTheDocument();
      // Still on the letter (behind the modal dialog).
      expect(screen.getByRole('textbox', { name: 'Letter', hidden: true })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Stay' }));
      expect(screen.queryByRole('heading', { name: 'Your latest changes are not saved' })).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'Letter' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Back to your drafts' }));
      await user.click(await screen.findByRole('button', { name: 'Leave without saving' }));
      expect(await screen.findByRole('button', { name: 'New letter' })).toBeInTheDocument();
    } finally {
      setItem.mockImplementation(async (key: string, value: string) => void data.set(key, value));
    }
  });
});
