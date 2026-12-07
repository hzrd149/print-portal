// The drafts on the desk: a card per letter (thumbnail, title, when it was
// last touched) to open, duplicate or delete, and a new letter with its fold
// template and paper.
import { useEffect, useRef, useState } from 'react';
import { CopyIcon, MailPlusIcon, Trash2Icon } from 'lucide-react';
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
import { FOLDS, layoutFor } from '../folds/index.ts';
import { A4_PAPER, emptyLetter, LETTER_PAPER, type Letter, type Paper } from '../model.ts';
import {
  deleteDraft,
  duplicateDraft,
  listDrafts,
  loadDraft,
  saveDraft,
  StorageFullError,
  StorageUnavailableError,
  type DraftSummary,
} from '../storage.ts';
import { FoldDiagram } from './FoldDiagram';
import { StatusLine } from './StatusLine';
import { TipButton } from './TipButton';

const PAPERS: { paper: Paper; label: string }[] = [
  { paper: LETTER_PAPER, label: 'Letter' },
  { paper: A4_PAPER, label: 'A4' },
];

/** "3 minutes ago", "yesterday", or a date for anything older than a week. */
export function relativeTime(then: number, now = Date.now()): string {
  const s = Math.round((then - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 7 * 86400) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function storageMessage(e: unknown): string {
  if (e instanceof StorageFullError) return 'Storage is full: delete a draft or use smaller pictures.';
  if (e instanceof StorageUnavailableError) return 'This shell offers no storage, so drafts cannot be kept.';
  return e instanceof Error ? e.message : String(e);
}

export function Drafts({ onOpen }: { onOpen: (letter: Letter, notice?: string) => void }) {
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<DraftSummary | null>(null);

  async function act(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(storageMessage(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function reload() {
    setDrafts(await listDrafts());
  }

  useEffect(() => {
    let live = true;
    listDrafts()
      .then((list) => live && setDrafts(list))
      .catch((e: unknown) => {
        if (!live) return;
        setDrafts([]);
        setMessage(storageMessage(e));
      });
    return () => {
      live = false;
    };
  }, []);

  async function open(id: string) {
    let missing: string[] = [];
    let dropped = 0;
    const letter = await loadDraft(id, { onMissing: (ids) => (missing = ids), onDropped: (n) => (dropped = n) });
    const notices = [
      missing.length
        ? `${missing.length === 1 ? 'A picture or font' : `${missing.length} pictures or fonts`} could not be loaded.`
        : '',
      dropped ? `${dropped === 1 ? 'A damaged element was' : `${dropped} damaged elements were`} left out.` : '',
    ].filter(Boolean);
    onOpen(letter, notices.length ? notices.join(' ') : undefined);
  }

  async function create(paper: Paper, fold: string) {
    const letter = emptyLetter(paper, fold);
    setCreating(false);
    let notice: string | undefined;
    try {
      await saveDraft(letter);
    } catch (e) {
      notice = `Not saved yet: ${storageMessage(e)}`;
    }
    onOpen(letter, notice);
  }

  const list = drafts ?? [];
  return (
    <div className="flex h-full flex-col">
      <div className="desk @container min-h-0 flex-1 overflow-auto p-2 max-[239px]:p-1">
        <fieldset disabled={busy} className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setCreating(true)}>
              <MailPlusIcon aria-hidden />
              New letter
            </Button>
            {message && (
              <p role="alert" className="m-0 min-w-0 text-sm text-destructive">
                {message}
              </p>
            )}
          </div>
          {drafts === null ? (
            <p className="m-0 text-muted-foreground">Opening your drafts…</p>
          ) : list.length === 0 ? (
            <div className="grid justify-items-center gap-3 py-[clamp(0.5rem,6cqi,4rem)] text-center">
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="grid aspect-[8.5/11] w-[clamp(7rem,22cqi,11rem)] -rotate-2 cursor-pointer place-items-center rounded-sm bg-paper p-3 shadow-paper ring-1 ring-foreground/8 transition-transform outline-none hover:rotate-0 focus-visible:ring-3 focus-visible:ring-ring/50"
                aria-label="Start a letter"
              >
                <span className="hand text-2xl text-foreground/45">Dear…</span>
              </button>
              <p className="hand m-0 text-2xl text-foreground/70">A fresh sheet is waiting.</p>
              <p className="m-0 max-w-xs text-muted-foreground">Start a letter; it is kept here as you write.</p>
            </div>
          ) : (
            <ul
              aria-label="Drafts"
              className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3 p-0 @4xl:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]"
            >
              {list.map((d) => (
                <li key={d.id} className="group/card relative grid min-w-0 gap-1">
                  <button
                    type="button"
                    className="grid cursor-pointer gap-1.5 rounded-lg p-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    aria-label={`Open ${d.title}`}
                    onClick={() => void act(() => open(d.id))}
                  >
                    <span className="block aspect-[8.5/11] overflow-hidden rounded-sm bg-paper shadow-paper ring-1 ring-foreground/8 transition-transform group-hover/card:-translate-y-0.5 group-hover/card:rotate-[-0.6deg]">
                      {d.thumbnail ? (
                        <img src={d.thumbnail} alt="" className="size-full object-cover" draggable={false} />
                      ) : (
                        <span className="hand grid size-full place-items-center p-2 text-center text-lg text-foreground/40">
                          {d.title}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 px-0.5">
                      <span className="block truncate font-medium">{d.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{relativeTime(d.updated)}</span>
                    </span>
                  </button>
                  <div className="absolute top-2 right-2 flex gap-0.5 rounded-md bg-background/85 opacity-0 shadow-xs transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100">
                    <TipButton
                      variant="ghost"
                      size="icon-xs"
                      tip={`Duplicate ${d.title}`}
                      onClick={() =>
                        void act(async () => {
                          await duplicateDraft(d.id);
                          await reload();
                        })
                      }
                    >
                      <CopyIcon aria-hidden />
                    </TipButton>
                    <TipButton
                      variant="ghost"
                      size="icon-xs"
                      tip={`Delete ${d.title}`}
                      className="text-destructive"
                      onClick={() => setDeleting(d)}
                    >
                      <Trash2Icon aria-hidden />
                    </TipButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      </div>
      <StatusLine
        fields={[
          drafts === null ? 'Loading' : `${list.length} ${list.length === 1 ? 'draft' : 'drafts'}`,
          'Write first, then decorate',
        ]}
      />
      {creating && (
        <NewLetterDialog onCancel={() => setCreating(false)} onCreate={(p, f) => void act(() => create(p, f))} />
      )}
      {deleting && (
        <Dialog open onOpenChange={(open) => !open && setDeleting(null)}>
          <DialogContent className="gap-4 p-4 sm:max-w-sm" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Delete “{deleting.title}”?</DialogTitle>
              <DialogDescription>
                The letter and its design are removed from this device. This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleting(null)}>
                Keep it
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  const id = deleting.id;
                  setDeleting(null);
                  void act(async () => {
                    await deleteDraft(id);
                    await reload();
                  });
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function NewLetterDialog({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (paper: Paper, fold: string) => void;
}) {
  const [paper, setPaper] = useState<Paper>(LETTER_PAPER);
  const [fold, setFold] = useState(FOLDS[0]!.id);
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[calc(100%-1rem)] gap-3 overflow-auto p-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New letter</DialogTitle>
          <DialogDescription>Choose how the sheet folds into its own envelope.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Fold" className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
          {FOLDS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={fold === f.id}
              onClick={() => setFold(f.id)}
              className={cn(
                'grid cursor-pointer grid-cols-[3rem_minmax(0,1fr)] items-start gap-2 rounded-lg border p-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                fold === f.id ? 'border-primary bg-primary/5' : 'hover:bg-muted',
              )}
            >
              <FoldDiagram layout={layoutFor(paper, f.id)} className="w-12" />
              <span className="grid gap-0.5">
                <span className="font-medium">{f.name}</span>
                <span className="text-xs text-muted-foreground">{f.description}</span>
              </span>
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label="Paper" className="flex gap-1">
          {PAPERS.map((p) => (
            <Button
              key={p.paper.id}
              role="radio"
              aria-checked={paper.id === p.paper.id}
              size="sm"
              variant={paper.id === p.paper.id ? 'secondary' : 'ghost'}
              onClick={() => setPaper(p.paper)}
            >
              {p.label}
            </Button>
          ))}
          <span className="self-center pl-1 text-xs text-muted-foreground">
            {paper.width} × {paper.height} mm
          </span>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={() => onCreate(paper, fold)}>Start writing</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
