import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { emptyLetter, richText } from '../model.ts';
import { EditorProvider } from './store';

vi.mock('@napplet/sdk', () => ({}));
vi.mock('../render/SideSvg.tsx', async (importOriginal) => {
  const { fakeMetrics } = await import('../test/fake-metrics');
  const metrics = fakeMetrics();
  return { ...(await importOriginal<object>()), useLetterMetrics: () => metrics };
});

const { WriteView, overflowText } = await import('./WriteView');

function letterWith(words: number) {
  const letter = emptyLetter();
  letter.body = richText(Array.from({ length: words }, (_, i) => `word${i}`).join(' '));
  return letter;
}

describe('WriteView', () => {
  it('warns, with a word count, when the letter does not fit the fold', () => {
    render(
      <EditorProvider initial={letterWith(4000)}>
        <WriteView />
      </EditorProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/About \d+ words don't fit/);
    expect(screen.getByRole('textbox', { name: 'Letter' })).toHaveTextContent('word0 word1');
  });

  it('says nothing when everything fits', () => {
    render(
      <EditorProvider initial={letterWith(20)}>
        <WriteView />
      </EditorProvider>,
    );
    expect(screen.queryByText(/don't fit/)).not.toBeInTheDocument();
    expect(overflowText(letterWith(1).body, null)).toBe('');
  });
});
