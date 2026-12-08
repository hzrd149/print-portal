import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutFor } from '../folds/index.ts';
import { emptyLetter, LETTER_PAPER } from '../model.ts';
import { FoldPreview } from './FoldPreview.tsx';

// Reduced motion: steps land at once instead of animating.
beforeEach(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener() {}, removeEventListener() {} }) as never,
  );
});
afterEach(() => vi.restoreAllMocks());

const faces = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-face]')).map((el) => ({
    side: el.dataset.face,
    panel: el.dataset.panel,
    transform: el.style.transform,
  }));

describe('FoldPreview', () => {
  for (const fold of ['trifold-tuck', 'diagonal-lock']) {
    it(`steps through the ${fold} with Back and Next`, async () => {
      const user = userEvent.setup();
      const letter = emptyLetter(LETTER_PAPER, fold, 0);
      const layout = layoutFor(letter);
      const n = layout.steps.length;
      const { container } = render(<FoldPreview letter={letter} fold={layout} />);

      expect(screen.getByText(/ready to fold/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Previous step' })).toBeDisabled();
      // Every panel has both faces as 3D planes.
      expect(faces(container)).toHaveLength(layout.panels.length);
      expect(faces(container).every((f) => f.transform.startsWith('matrix3d('))).toBe(true);

      await user.click(screen.getByRole('button', { name: 'Next step' }));
      expect(screen.getByText(`Step 1 of ${n}:`)).toBeInTheDocument();
      expect(screen.getByText(layout.steps[0].instruction, { selector: 'p' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Next step' }));
      expect(screen.getByText(`Step 2 of ${n}:`)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Previous step' }));
      expect(screen.getByText(`Step 1 of ${n}:`)).toBeInTheDocument();

      // The listed steps jump straight there; the last one ends with Start over.
      for (const step of layout.steps) expect(screen.getByRole('button', { name: step.instruction })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: layout.steps.at(-1)!.instruction }));
      expect(screen.getByText(`Step ${n} of ${n}:`)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Next step' })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Start over' }));
      expect(screen.getByText(/ready to fold/i)).toBeInTheDocument();
    });
  }

  it('turns round by dragging, the arrow keys and the buttons', async () => {
    const user = userEvent.setup();
    const letter = emptyLetter(LETTER_PAPER, 'trifold-tuck', 0);
    const { container } = render(<FoldPreview letter={letter} />);
    const stage = screen.getByRole('img', { name: /3D/ });
    const scene = () => (stage.firstElementChild as HTMLElement).style.transform;
    const start = scene();
    expect(start).toBe('rotateX(32deg) rotateY(-16deg)');

    fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 200, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(scene()).toBe('rotateX(32deg) rotateY(29deg)');

    stage.focus();
    await user.keyboard('{ArrowDown}');
    expect(scene()).toBe('rotateX(17deg) rotateY(29deg)');
    await user.click(screen.getByRole('button', { name: 'Turn the paper over' }));
    expect(scene()).toBe('rotateX(17deg) rotateY(209deg)');
    await user.click(screen.getByRole('button', { name: 'Reset the view' }));
    expect(scene()).toBe(start);
    expect(container.querySelector('[data-fold-preview]')).not.toBeNull();
  });
});
