import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { layoutFor } from '../folds/index.ts';
import { emptyLetter, LETTER_PAPER } from '../model.ts';
import { FoldPreview } from './FoldPreview.tsx';

describe('FoldPreview', () => {
  for (const fold of ['trifold-tuck', 'diagonal-lock']) {
    it(`walks through the ${fold} steps`, async () => {
      const user = userEvent.setup();
      const letter = emptyLetter(LETTER_PAPER, fold, 0);
      const layout = layoutFor(letter);
      const { container } = render(<FoldPreview letter={letter} fold={layout} />);
      await user.click(screen.getByRole('button', { name: 'Pause' }));
      const slider = screen.getByRole('slider', { name: 'Fold progress' });
      expect(slider).toHaveAttribute('max', String(layout.steps.length));

      // Every step's instruction is listed, and the next button walks them in order.
      for (const step of layout.steps) expect(screen.getByRole('button', { name: step.instruction })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: layout.steps[0].instruction }));
      expect(screen.getByText(/^Step 1 of/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Next step' }));
      expect(screen.getByText(`Step 2 of ${layout.steps.length}:`)).toBeInTheDocument();
      expect(screen.getByText(layout.steps[1].instruction, { selector: 'p' })).toBeInTheDocument();

      // Faces are drawn: the inside up while flat, the outside's front once folded and turned over.
      const faces = () => Array.from(container.querySelectorAll('[data-face]')).map((g) => g.getAttribute('data-face'));
      await user.click(screen.getByRole('button', { name: layout.steps.at(-1)!.instruction }));
      expect(faces()).toContain('outside');
      expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled();
      const front = layout.panels.find((p) => p.side === 'outside' && p.role === 'front')!;
      expect(container.querySelector(`[data-face="outside"][data-panel="${front.id}"]`)).not.toBeNull();
    });
  }

  it('starts on the flat inside', async () => {
    const user = userEvent.setup();
    const letter = emptyLetter(LETTER_PAPER, 'trifold-tuck', 0);
    const { container } = render(<FoldPreview letter={letter} />);
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    const slider = screen.getByRole('slider', { name: 'Fold progress' });
    // Scrub back to the start.
    fireEvent.change(slider, { target: { value: '0' } });
    expect(screen.getByText(/ready to fold/i)).toBeInTheDocument();
    const faces = Array.from(container.querySelectorAll('[data-face]')).map((g) => g.getAttribute('data-face'));
    expect(new Set(faces)).toEqual(new Set(['inside']));
  });
});
