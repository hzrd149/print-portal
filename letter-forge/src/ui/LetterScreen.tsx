// The open letter: Write · Design · Fold · Print, a way back to the drafts,
// the title, undo and redo, and the autosave status. Sections sit in a
// sidebar from 768 px wide, else in a tab strip on top (container queries on
// the frame, like the print napplet's Portal).
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CloudUploadIcon,
  MailIcon,
  MailOpenIcon,
  PaletteIcon,
  PencilLineIcon,
  PrinterIcon,
  Redo2Icon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { foldById, layoutFor } from '../folds/index.ts';
import type { MetricsProvider } from '../layout.ts';
import type { DesignSurface, Letter } from '../model.ts';
import { useLetterMetrics } from '../render/SideSvg.tsx';
import {
  autosaver,
  saveDraft,
  StorageFullError,
  StorageUnavailableError,
  type Autosaver,
  type SaveStatus,
} from '../storage.ts';
import { DesignView } from './design/DesignView';
import { storageMessage } from './Drafts';
import { FoldPreview } from './FoldPreview';
import { Input } from './kit';
import { PrintView } from './PrintView';
import { StatusLine } from './StatusLine';
import { useEditor } from './store';
import { letterThumbnail } from './thumbnail';
import { TipButton } from './TipButton';
import { WriteView } from './WriteView';

const INSIDE: DesignSurface[] = ['inside'];
const ENVELOPE: DesignSurface[] = ['front', 'back'];

type Section = 'write' | 'inside' | 'envelope' | 'fold' | 'print';

const SECTIONS: [Section, string, LucideIcon][] = [
  ['write', 'Write', PencilLineIcon],
  ['inside', 'Inside', PaletteIcon],
  ['envelope', 'Envelope', MailIcon],
  ['fold', 'Fold', MailOpenIcon],
  ['print', 'Print', PrinterIcon],
];

/** The save indicator's words. */
export function saveText(status: SaveStatus | 'idle', error?: unknown): string {
  switch (status) {
    case 'idle':
    case 'saved':
      return 'Saved';
    case 'pending':
      return 'Unsaved changes';
    case 'saving':
      return 'Saving…';
    case 'error':
      if (error instanceof StorageFullError) return 'Not saved — storage full';
      if (error instanceof StorageUnavailableError) return 'Not saved — no storage';
      return 'Not saved — will retry';
  }
}

/** Debounced saving with a thumbnail, and its status for the indicator. */
function useAutosave(letter: Letter, metrics: MetricsProvider | null) {
  const [state, setState] = useState<{ status: SaveStatus | 'idle'; error?: unknown }>({ status: 'idle' });
  const saver = useRef<Autosaver | null>(null);
  const latestMetrics = useRef(metrics);
  const first = useRef(true);

  useEffect(() => {
    latestMetrics.current = metrics;
  }, [metrics]);

  useEffect(() => {
    const s = autosaver(
      async (l, { quick }) =>
        // The page is being hidden: write at once, without a thumbnail or waiting for uploads.
        quick
          ? saveDraft(l, undefined, { quick: true })
          : saveDraft(l, await letterThumbnail(l, layoutFor(l), latestMetrics.current)),
      800,
      (status, error) => setState({ status, error }),
    );
    saver.current = s;
    return () => {
      void s.dispose();
    };
  }, []);

  useEffect(() => {
    // The letter as opened is already stored; save only what changes after.
    if (first.current) {
      first.current = false;
      return;
    }
    saver.current?.schedule(letter);
  }, [letter]);

  return { ...state, flush: () => saver.current?.flush() ?? Promise.resolve() };
}

export function LetterScreen({ notice, onClose }: { notice?: string; onClose: () => void }) {
  const editor = useEditor();
  const { letter, update, undo, redo, canUndo, canRedo } = editor;
  const [section, setSection] = useState<Section>('write');
  const [printSeen, setPrintSeen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** Why the last attempt to leave could not save; the user then stays, retries or leaves anyway. */
  const [unsaved, setUnsaved] = useState<{ error: unknown } | null>(null);
  const metrics = useLetterMetrics(letter);
  const save = useAutosave(letter, metrics);
  const fold = layoutFor(letter);

  // Ctrl/Cmd+Z undoes, Shift+Ctrl/Cmd+Z or Ctrl+Y redoes, everywhere but plain text fields (their own undo).
  const history = useRef({ undo, redo });
  useEffect(() => {
    history.current = { undo, redo };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        history.current.undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        history.current.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function open(next: Section, surface?: DesignSurface) {
    // Each design section edits its own surfaces: the inside, or the envelope's front and back.
    if (next === 'inside') editor.setSide('inside');
    else if (next === 'envelope') editor.setSide(surface ?? (editor.side === 'inside' ? 'front' : editor.side));
    setSection(next);
    if (next === 'print') setPrintSeen(true);
  }

  async function back() {
    setLeaving(true);
    setUnsaved(null);
    try {
      await save.flush();
    } catch (error) {
      // Leaving now would lose the latest edits: stay, and let the user choose.
      setLeaving(false);
      setUnsaved({ error });
      return;
    }
    onClose();
  }

  const SaveIcon =
    save.status === 'error' ? CircleAlertIcon : save.status === 'saving' ? CloudUploadIcon : CircleCheckIcon;
  const saveLabel = saveText(save.status, save.error);

  return (
    <div className="flex h-full flex-col">
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col @3xl/frame:flex-row">
          <nav
            aria-label="Sections"
            className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 px-2 pt-2 pb-1 max-[239px]:px-1 max-[239px]:pt-1 @3xl/frame:w-52 @3xl/frame:flex-col @3xl/frame:flex-nowrap @3xl/frame:items-stretch @3xl/frame:gap-2 @3xl/frame:border-r @3xl/frame:border-sidebar-border @3xl/frame:bg-sidebar @3xl/frame:p-2"
          >
            <TipButton
              variant="ghost"
              size="sm"
              tip="Back to your drafts"
              className="@3xl/frame:justify-start"
              disabled={leaving}
              onClick={() => void back()}
            >
              <ArrowLeftIcon aria-hidden />
              <span className="max-[479px]:sr-only @3xl/frame:not-sr-only">Drafts</span>
            </TipButton>
            <Input
              aria-label="Title"
              className="h-8 min-w-0 flex-1 basis-24 border-transparent bg-transparent font-heading font-medium shadow-none hover:border-input focus-visible:border-ring @3xl/frame:flex-none"
              value={letter.title}
              maxLength={120}
              onChange={(e) => {
                const title = e.target.value;
                update((l) => ({ ...l, title }), 'title');
              }}
            />
            <div className="flex shrink-0 items-center gap-0.5 @3xl/frame:order-last @3xl/frame:mt-auto">
              <TipButton variant="ghost" size="icon-sm" tip="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
                <Undo2Icon aria-hidden />
              </TipButton>
              <TipButton variant="ghost" size="icon-sm" tip="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
                <Redo2Icon aria-hidden />
              </TipButton>
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1 pl-1 text-xs whitespace-nowrap text-muted-foreground',
                  save.status === 'error' && 'text-destructive',
                )}
                title={saveLabel}
              >
                <SaveIcon
                  className={cn('size-3.5 shrink-0', save.status === 'saving' && 'animate-pulse')}
                  aria-hidden
                />
                <span className="max-[639px]:sr-only @3xl/frame:not-sr-only">{saveLabel}</span>
              </span>
            </div>
            <ul className="no-scrollbar m-0 flex min-w-0 basis-full list-none items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-[3px] @3xl/frame:flex-col @3xl/frame:items-stretch @3xl/frame:overflow-visible @3xl/frame:bg-transparent @3xl/frame:p-0">
              {SECTIONS.map(([id, name, Icon]) => (
                <li key={id} className="flex-1 @3xl/frame:flex-none">
                  <button
                    type="button"
                    aria-current={section === id ? 'page' : undefined}
                    className="flex h-[26px] w-full cursor-pointer items-center justify-center gap-2 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm max-[239px]:px-1.5 @3xl/frame:h-8 @3xl/frame:justify-start @3xl/frame:px-2 @3xl/frame:text-sidebar-foreground/80 @3xl/frame:hover:bg-sidebar-accent/60 @3xl/frame:hover:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:bg-sidebar-accent @3xl/frame:aria-[current=page]:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:shadow-none"
                    onClick={() => open(id)}
                  >
                    <Icon className="hidden size-4 shrink-0 @3xl/frame:block" aria-hidden />
                    {name}
                  </button>
                </li>
              ))}
            </ul>
            {notice && (
              <p role="status" className="m-0 basis-full text-xs text-warning-foreground dark:text-warning">
                {notice}
              </p>
            )}
          </nav>
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            {section === 'write' && <WriteView />}
            {section === 'inside' && <DesignView surfaces={INSIDE} />}
            {section === 'envelope' && <DesignView surfaces={ENVELOPE} />}
            {section === 'fold' && (
              <div className="desk h-full min-h-0 overflow-auto p-2">
                <FoldPreview letter={letter} fold={fold} />
              </div>
            )}
            {/* Kept mounted once opened, so a print server session survives a trip to Design. */}
            {printSeen && (
              <div className={cn('h-full', section !== 'print' && 'hidden')}>
                <PrintView onDesign={(surface) => open(surface === 'inside' ? 'inside' : 'envelope', surface)} />
              </div>
            )}
          </div>
        </div>
      </div>
      <StatusLine
        fields={[
          saveLabel,
          `${foldById(letter.fold).name}`,
          `${letter.paper.width} × ${letter.paper.height} mm`,
          editor.target ? `For ${editor.target.label}` : 'No printer chosen',
        ]}
      />
      {unsaved && (
        <Dialog open onOpenChange={(open) => !open && setUnsaved(null)}>
          <DialogContent className="gap-4 p-4 sm:max-w-sm" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Your latest changes are not saved</DialogTitle>
              <DialogDescription>
                {storageMessage(unsaved.error)} If you leave now, the changes since the last save are lost.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setUnsaved(null)}>
                Stay
              </Button>
              <Button variant="outline" disabled={leaving} onClick={() => void back()}>
                Try again
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setUnsaved(null);
                  onClose();
                }}
              >
                Leave without saving
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
