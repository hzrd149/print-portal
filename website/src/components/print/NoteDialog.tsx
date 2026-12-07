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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { NotePaper } from '@/lib/print/note';

export interface NoteDraft {
  title: string;
  body: string;
}

export interface NoteDialogProps {
  /** The draft to start from (set to open the dialog), or undefined when closed. */
  draft?: NoteDraft;
  /** The paper the chosen printer uses, when known. */
  paper: NotePaper;
  onAdd(note: NoteDraft & { paper: NotePaper }): Promise<void>;
  onClose(): void;
}

/** Type a quick note; it becomes a tidy PDF in the tray. */
export function NoteDialog({ draft, paper, onAdd, onClose }: NoteDialogProps) {
  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {draft && <NoteForm draft={draft} paper={paper} onAdd={onAdd} />}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({
  draft,
  paper: initialPaper,
  onAdd,
}: Omit<NoteDialogProps, 'onClose' | 'draft'> & { draft: NoteDraft }) {
  const id = useId();
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [paper, setPaper] = useState<NotePaper>(initialPaper);
  const [busy, setBusy] = useState(false);
  const empty = !title.trim() && !body.trim();

  const add = async () => {
    if (empty || busy) return;
    setBusy(true);
    try {
      await onAdd({ title, body, paper });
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
        <div className="flex flex-wrap items-center gap-3">
          <span id={`${id}-paper`} className="text-sm font-medium">
            Paper
          </span>
          <ToggleGroup
            aria-labelledby={`${id}-paper`}
            variant="outline"
            size="sm"
            spacing={0}
            value={[paper]}
            onValueChange={(v: unknown[]) => v[0] && setPaper(v[0] as NotePaper)}
          >
            <ToggleGroupItem value="a4">A4</ToggleGroupItem>
            <ToggleGroupItem value="letter">Letter</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <DialogFooter>
        <Button onClick={() => void add()} disabled={empty || busy}>
          {busy && <Loader2Icon className="animate-spin" />}
          Add to the tray
        </Button>
      </DialogFooter>
    </>
  );
}
