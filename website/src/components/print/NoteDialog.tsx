import { Loader2Icon, NotebookPenIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CARD_DEFAULTS, cardToPdf, noteToPdf, type CardStyle } from '@/lib/print/note';
import { initialPaper, layoutPaper, paperError, type Paper } from '../../../../napplet/src/paper';
import type { PrintCapabilities, PrintOptions } from '../../../../napplet/src/print-options';
import { PaperPicker } from './PaperPicker';

export interface NoteDraft {
  title: string;
  body: string;
}

export interface NoteDialogProps {
  /** The draft to start from (set to open the dialog), or undefined when closed. */
  draft?: NoteDraft;
  /** The paper the chosen printer uses, when known. */
  paper: Paper;
  caps: PrintCapabilities | null;
  onAdd(title: string, bytes: Uint8Array<ArrayBuffer>, options: PrintOptions, preview: boolean): Promise<void>;
  onClose(): void;
}

/** Type a quick note; it becomes a tidy PDF in the tray. */
export function NoteDialog({ draft, paper, caps, onAdd, onClose }: NoteDialogProps) {
  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {draft && <NoteForm draft={draft} caps={caps} paper={paper} onAdd={onAdd} />}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({
  draft,
  paper: currentPaper,
  caps,
  onAdd,
}: Omit<NoteDialogProps, 'onClose' | 'draft'> & { draft: NoteDraft }) {
  const id = useId();
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [paper, setPaper] = useState(() => initialPaper(caps, currentPaper));
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState(false);
  const [style, setStyle] = useState<CardStyle>({ ...CARD_DEFAULTS });
  const [fontFile, setFontFile] = useState<File>();
  const [error, setError] = useState('');
  const empty = !title.trim() && !body.trim();

  const add = async (preview = false) => {
    if (empty || busy) return;
    setBusy(true);
    try {
      setError('');
      const note = { title, body, paper: layoutPaper(paper) };
      const problem = caps && paperError(paper, caps);
      if (problem) throw Error(problem);
      const bytes = card
        ? await cardToPdf(note, { ...style, fontFile: fontFile && new Uint8Array(await fontFile.arrayBuffer()) })
        : await noteToPdf(note);
      await onAdd(
        title,
        bytes,
        { ...paper, ...(caps?.scaling.supported.includes('none') ? { scaling: 'none' } : {}) },
        preview,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <NotebookPenIcon className="size-5 text-magenta" aria-hidden />
          Quick note
        </DialogTitle>
        <DialogDescription>Type a note, a list or a few lines to print. It becomes a tidy PDF.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-title`}>Title</Label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={120}
            placeholder="Optional"
            onChange={(e) => setTitle(e.currentTarget.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-body`}>Note</Label>
          <Textarea
            id={`${id}-body`}
            value={body}
            rows={10}
            className="max-h-[45dvh] min-h-40 font-mono text-sm"
            placeholder="Milk, eggs, the crossword…"
            onChange={(e) => setBody(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void add();
              }
            }}
            autoFocus
          />
        </div>
        <label>
          Layout{' '}
          <select value={card ? 'card' : 'note'} onChange={(e) => setCard(e.target.value === 'card')}>
            <option value="note">Quick note (paginated)</option>
            <option value="card">Card / slip (one page)</option>
          </select>
        </label>
        <PaperPicker caps={caps} paper={paper} onChange={setPaper} />
        {card && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Font{' '}
              <select
                value={style.font}
                onChange={(e) => setStyle({ ...style, font: e.target.value as CardStyle['font'] })}
              >
                {['Helvetica', 'Times-Roman', 'Courier'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Use local font instead{' '}
              <input
                className="w-full"
                type="file"
                accept=".ttf,.otf"
                onChange={(e) => setFontFile(e.target.files?.[0])}
              />
            </label>
            {(['size', 'margin'] as const).map((k) => (
              <label key={k}>
                {k === 'size' ? 'Font size' : 'Margins'} (pt){' '}
                <Input
                  type="number"
                  min={k === 'size' ? 1 : 0}
                  value={Number.isFinite(style[k]) ? style[k] : ''}
                  onChange={(e) => setStyle({ ...style, [k]: e.target.valueAsNumber })}
                />
              </label>
            ))}
            <label>
              Horizontal{' '}
              <select
                value={style.horizontal}
                onChange={(e) => setStyle({ ...style, horizontal: e.target.value as CardStyle['horizontal'] })}
              >
                {['left', 'center', 'right'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Vertical{' '}
              <select
                value={style.vertical}
                onChange={(e) => setStyle({ ...style, vertical: e.target.value as CardStyle['vertical'] })}
              >
                {['top', 'middle', 'bottom'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => void add(true)} disabled={empty || busy}>
          Add and preview
        </Button>
        <Button onClick={() => void add()} disabled={empty || busy}>
          {busy && <Loader2Icon className="animate-spin" />}
          Add to the tray
        </Button>
      </DialogFooter>
    </>
  );
}
