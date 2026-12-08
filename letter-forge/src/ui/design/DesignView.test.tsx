import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyLetter, LETTER_PAPER, type DesignSurface, type Element, type Letter } from '../../model.ts';
import { EditorProvider, useEditor, type Editor } from '../store.tsx';
import { DesignView } from './DesignView.tsx';

vi.mock('@napplet/sdk', () => ({
  fs: { pickFile: vi.fn(), stat: vi.fn(), read: vi.fn() },
  identity: { getPublicKey: vi.fn() },
  common: { getProfile: vi.fn() },
  resource: { bytes: vi.fn() },
}));
vi.mock('../../storage.ts', () => {
  const data = new Map<string, string>();
  return {
    offloadAsset: vi.fn(async (a: unknown) => a),
    storageAvailable: () => true,
    StorageFullError: class extends Error {},
    sdkStore: {
      getItem: async (k: string) => data.get(k) ?? null,
      setItem: async (k: string, v: string) => void data.set(k, v),
      removeItem: async (k: string) => void data.delete(k),
      keys: async () => [...data.keys()],
    },
  };
});

// The canvas maps pointers through the sheet's on-screen box: 2 px per mm at the origin.
const PX = 2;
beforeAll(() => {
  Object.defineProperty(SVGElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: SVGElement) {
      const width = LETTER_PAPER.width * PX;
      const height = LETTER_PAPER.height * PX;
      return { left: 0, top: 0, x: 0, y: 0, width, height, right: width, bottom: height, toJSON() {} };
    },
  });
});

let editor: Editor;
function Probe() {
  editor = useEditor();
  return null;
}

function setup(letter: Letter, surfaces: DesignSurface[] = ['inside']) {
  const user = userEvent.setup();
  const utils = render(
    <EditorProvider initial={letter}>
      <Probe />
      <DesignView surfaces={surfaces} />
    </EditorProvider>,
  );
  return { user, ...utils };
}

const shape: Element = {
  id: 'box1',
  kind: 'shape',
  x: 60,
  y: 100,
  width: 30,
  height: 20,
  rotation: 0,
  shape: 'rect',
  fill: '#ff0000',
  stroke: null,
  strokeWidth: 0,
};

function letterWith(...elements: Element[]): Letter {
  const l = emptyLetter(LETTER_PAPER, 'trifold-tuck', 0);
  return { ...l, inside: { ...l.inside, elements } };
}

describe('DesignView', () => {
  it('adds an element from the palette and shows it on the sheet and in the layers', async () => {
    const { user, container } = setup(letterWith());
    expect(screen.getByText('Nothing on this side yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Text/ }));
    const [added] = editor.letter.inside.elements;
    expect(added.kind).toBe('text');
    expect(editor.selection).toEqual([added.id]);
    expect(container.querySelector(`[data-hit="${added.id}"]`)).not.toBeNull();
    const layers = screen.getByRole('listbox', { name: /Layers/ });
    expect(within(layers).getByText('Write something lovely')).toBeInTheDocument();
  });

  it('keeps an uploaded SVG in my decorations and puts it on the letter, sanitized', async () => {
    const { user, container } = setup(letterWith());
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>x()</script><circle cx="5" cy="5" r="5" fill="#ff0000"/></svg>';
    await user.upload(screen.getByTestId('pick-svg'), new File([svg], 'dot.svg', { type: 'image/svg+xml' }));
    await screen.findByRole('button', { name: 'Add dot' });
    const [added] = editor.letter.inside.elements;
    expect(added).toMatchObject({ kind: 'art' });
    const id = (added as { art: string }).art.replace('asset:', '');
    expect(editor.letter.assets[id].mime).toBe('image/svg+xml');
    expect(atob(editor.letter.assets[id].data)).not.toContain('script');
    expect(container.querySelector(`[data-hit="${added.id}"]`)).not.toBeNull();
    // A second click on the kept tile adds it again, sharing the one asset.
    await user.click(screen.getByRole('button', { name: 'Add dot' }));
    expect(editor.letter.inside.elements).toHaveLength(2);
    expect(Object.keys(editor.letter.assets)).toHaveLength(1);
  });

  it('designs the envelope folded: an address goes on the front, upright, and Back switches face', async () => {
    const { user, container } = setup(letterWith(), ['front', 'back']);
    expect(editor.side).toBe('front');
    expect(screen.getByRole('button', { name: 'Front' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /^Address/ }));
    expect(editor.letter.front.elements[0]).toMatchObject({ kind: 'address', role: 'recipient', rotation: 0 });
    expect(container.querySelector('svg[data-face="front"]')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(editor.side).toBe('back');
    expect(container.querySelector('svg[data-face="back"]')).not.toBeNull();
    expect(editor.selection).toEqual([]);
  });

  it('drags an element and makes the whole drag one undo step', () => {
    const { container } = setup(letterWith(shape));
    const hit = container.querySelector('[data-hit="box1"]')!;
    const stage = container.querySelector('[data-canvas]')!;
    // Alt skips snapping, so the move is exactly the pointer's.
    fireEvent.pointerDown(hit, { pointerId: 1, button: 0, clientX: 70 * PX, clientY: 110 * PX, altKey: true });
    for (const step of [1, 2, 3, 4, 5])
      fireEvent.pointerMove(stage, { pointerId: 1, clientX: (70 + step * 2) * PX, clientY: (110 + step) * PX, altKey: true });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 80 * PX, clientY: 115 * PX });
    expect(editor.selection).toEqual(['box1']);
    const moved = editor.letter.inside.elements[0];
    expect(moved.x).toBeCloseTo(70);
    expect(moved.y).toBeCloseTo(105);
    act(() => editor.undo());
    expect(editor.letter.inside.elements[0]).toMatchObject({ x: 60, y: 100 });
    expect(editor.canUndo).toBe(false);
  });

  it('snaps a dragged element to the printable edge', () => {
    const { container } = setup(letterWith(shape));
    const hit = container.querySelector('[data-hit="box1"]')!;
    const stage = container.querySelector('[data-canvas]')!;
    fireEvent.pointerDown(hit, { pointerId: 1, button: 0, clientX: 70 * PX, clientY: 110 * PX });
    // Drag the box's left edge to 7 mm: the 6.35 mm assumed margin is the nearest line.
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 17 * PX, clientY: 110 * PX });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(editor.letter.inside.elements[0].x).toBeCloseTo(6.35);
  });

  it('nudges, duplicates and deletes from the keyboard', () => {
    const { container } = setup(letterWith(shape));
    const stage = container.querySelector<HTMLElement>('[data-canvas]')!;
    act(() => editor.select(['box1']));
    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    fireEvent.keyDown(stage, { key: 'ArrowRight', shiftKey: true });
    expect(editor.letter.inside.elements[0].x).toBe(66);
    fireEvent.keyDown(stage, { key: 'd', ctrlKey: true });
    expect(editor.letter.inside.elements).toHaveLength(2);
    expect(editor.selection).toEqual([editor.letter.inside.elements[1].id]);
    fireEvent.keyDown(stage, { key: 'Delete' });
    expect(editor.letter.inside.elements).toHaveLength(1);
    fireEvent.keyDown(stage, { key: 'Escape' });
    expect(editor.selection).toEqual([]);
  });

  it('warns about an element in the no-print zone without moving it', () => {
    const edge = { ...shape, id: 'edge', x: 2 };
    const { container } = setup(letterWith(edge));
    expect(container.querySelector('[data-warning="edge"]')).not.toBeNull();
    expect(screen.getByText('1 element reaches into the no-print zone')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /no-print zone at the left edge/ })).toBeInTheDocument();
    expect(screen.getByText(/margins unknown, assuming 6.35 mm/)).toBeInTheDocument();
    expect(editor.letter.inside.elements[0].x).toBe(2);
    expect(container.querySelectorAll('[data-zone]')).toHaveLength(4);
  });

  it('uses the printer margins as reported for the outside and hedged for the inside', () => {
    const edge = { ...shape, id: 'edge', x: 4 };
    const office = () =>
      act(() =>
        editor.setTarget({
          label: 'Office',
          caps: { margins: { top: 300, bottom: 500, left: 300, right: 1200 } } as never,
        }),
      );
    const { container, unmount } = setup(letterWith(edge));
    office();
    // The inside is the back: it may print either way round, so each pair takes its larger margin.
    expect(container.querySelector('[data-warning="edge"]')).not.toBeNull();
    expect(screen.getByText(/Office: no-print zone top 5, right 12, bottom 5, left 12 mm/)).toBeInTheDocument();
    unmount();
    // The envelope is on the outside, printed first, upright: the margins as the printer reports them.
    const envelope = setup(letterWith(), ['front', 'back']);
    office();
    expect(screen.getByText(/Office: no-print zone top 3, right 12, bottom 5, left 3 mm/)).toBeInTheDocument();
    // The back shows the sheet's edges (the flaps), so it has no-print zones.
    act(() => editor.setSide('back'));
    expect(envelope.container.querySelector('[data-overlay="no-print"] [data-zone]')).not.toBeNull();
  });

  it('marquee-selects and shift-click toggles', () => {
    const other = { ...shape, id: 'box2', x: 120 };
    const { container } = setup(letterWith(shape, other));
    const stage = container.querySelector('[data-canvas]')!;
    fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: 50 * PX, clientY: 90 * PX });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 160 * PX, clientY: 130 * PX });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(editor.selection.sort()).toEqual(['box1', 'box2']);
    fireEvent.pointerDown(container.querySelector('[data-hit="box2"]')!, { pointerId: 2, button: 0, shiftKey: true });
    expect(editor.selection).toEqual(['box1']);
    expect(screen.getByText('Rectangle', { selector: 'h3' })).toBeInTheDocument();
  });

  it('edits properties in the inspector', async () => {
    const { user } = setup(letterWith(shape));
    act(() => editor.select(['box1']));
    const x = screen.getByRole('spinbutton', { name: 'X' });
    await user.clear(x);
    await user.type(x, '12');
    expect(editor.letter.inside.elements[0].x).toBe(12);
    await user.click(screen.getByRole('button', { name: 'Lock' }));
    expect(editor.letter.inside.elements[0].locked).toBe(true);
  });
});
