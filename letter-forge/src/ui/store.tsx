// The open letter and the editor state every view shares: the letter with
// undo and redo, the selected elements, the side being designed, and the
// printer the letter is laid out for (its margins draw the no-print zone).
import type { PrintCapabilities } from '@print-portal/client/print-options';
import { createContext, use, useState, type ReactNode } from 'react';
import type { DesignSurface, Letter } from '../model.ts';

const HISTORY = 100;

interface History {
  past: Letter[];
  present: Letter;
  future: Letter[];
  /** Edits with the same key in a row merge into one undo step (typing, dragging). */
  key: string | null;
}

/** The printer the letter is meant for, or null for the browser or an unknown printer. */
export interface Target {
  /** A display name: the queue, or "Browser". */
  label: string;
  caps: PrintCapabilities | null;
}

export interface Editor {
  letter: Letter;
  /**
   * Change the letter. Each call is an undo step, unless `merge` names the same
   * gesture as the previous call (e.g. `drag:<id>`, `body`), which replaces it.
   */
  update(change: (letter: Letter) => Letter, merge?: string): void;
  /**
   * Apply a change that is not an edit (a background upload's asset reference)
   * to every state in the history, so undo neither shows nor loses it.
   */
  patchAll(change: (letter: Letter) => Letter): void;
  /** Swap in another letter (opening a draft) and clear the history. */
  open(letter: Letter): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  selection: string[];
  select(ids: string[]): void;
  /** The surface being designed: the inside, or the envelope's front or back. */
  side: DesignSurface;
  setSide(side: DesignSurface): void;
  target: Target | null;
  setTarget(target: Target | null): void;
}

const EditorContext = createContext<Editor | null>(null);

export function EditorProvider({ initial, children }: { initial: Letter; children: ReactNode }) {
  const [history, setHistory] = useState<History>({ past: [], present: initial, future: [], key: null });
  const [selection, select] = useState<string[]>([]);
  const [side, setSide] = useState<DesignSurface>('inside');
  const [target, setTarget] = useState<Target | null>(null);

  const editor: Editor = {
    letter: history.present,
    update(change, merge) {
      setHistory((h) => {
        const next = { ...change(h.present), updated: Date.now() };
        const merging = merge !== undefined && merge === h.key;
        const past = merging ? h.past : [...h.past, h.present].slice(-HISTORY);
        return { past, present: next, future: [], key: merge ?? null };
      });
    },
    patchAll(change) {
      setHistory((h) => ({
        ...h,
        past: h.past.map(change),
        present: { ...change(h.present), updated: Date.now() },
        future: h.future.map(change),
      }));
    },
    open(letter) {
      setHistory({ past: [], present: letter, future: [], key: null });
      select([]);
    },
    undo() {
      setHistory((h) =>
        h.past.length
          ? { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future], key: null }
          : h,
      );
    },
    redo() {
      setHistory((h) =>
        h.future.length
          ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), key: null }
          : h,
      );
    },
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    selection,
    select,
    side,
    setSide,
    target,
    setTarget,
  };
  return <EditorContext value={editor}>{children}</EditorContext>;
}

export function useEditor(): Editor {
  const editor = use(EditorContext);
  if (!editor) throw Error('useEditor needs an EditorProvider');
  return editor;
}
