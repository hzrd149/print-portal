import { ClipboardIcon, FilePlus2Icon, NotebookPenIcon, UploadIcon } from 'lucide-react';
import { useRef } from 'react';
import { ACCEPT } from '@print-portal/client/documents';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface IntakeProps {
  onFiles(files: File[]): void;
  onNote(): void;
  /** A smaller strip once the tray has documents. */
  compact?: boolean;
  disabled?: boolean;
}

/** Where documents come in: pick files, drop them, paste them, or write a note. */
export function Intake({ onFiles, onNote, compact, disabled }: IntakeProps) {
  const input = useRef<HTMLInputElement>(null);
  const pick = () => input.current?.click();
  const fileInput = (
    <input
      ref={input}
      type="file"
      multiple
      accept={ACCEPT}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const files = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = '';
        if (files.length) onFiles(files);
      }}
    />
  );

  if (compact)
    return (
      <div className="flex flex-wrap items-center gap-2">
        {fileInput}
        <Button variant="outline" onClick={pick} disabled={disabled}>
          <FilePlus2Icon />
          Add files
        </Button>
        <Button variant="outline" onClick={onNote} disabled={disabled}>
          <NotebookPenIcon />
          Write a note
        </Button>
        <PasteHint className="ml-1 hidden md:inline-flex" />
      </div>
    );

  return (
    <div
      className={cn(
        'relative flex flex-col items-center gap-4 overflow-hidden rounded-3xl border-2 border-dashed border-primary/30 bg-paper/70 px-6 py-10 text-center shadow-paper sm:py-14',
        disabled && 'opacity-60',
      )}
    >
      {fileInput}
      <PaperStack />
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold sm:text-2xl">Drop files here to print</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          PDFs, photos, PostScript or plain text. Add a few at once and send them together.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="lg" onClick={pick} disabled={disabled}>
          <UploadIcon />
          Choose files
        </Button>
        <Button size="lg" variant="outline" onClick={onNote} disabled={disabled}>
          <NotebookPenIcon />
          Write a note
        </Button>
      </div>
      <PasteHint className="hidden sm:inline-flex" />
    </div>
  );
}

function PasteHint({ className }: { className?: string }) {
  const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
  return (
    <span className={cn('items-center gap-1.5 text-xs text-muted-foreground', className)}>
      <ClipboardIcon className="size-3.5" aria-hidden />
      Or paste an image or text with
      <kbd className="rounded border bg-muted px-1 font-mono text-[11px]">{mac ? '⌘' : 'Ctrl'}+V</kbd>
    </span>
  );
}

/** A little stack of CMYK-tinted sheets. */
function PaperStack() {
  return (
    <div className="relative h-20 w-16" aria-hidden>
      <div className="absolute inset-0 translate-x-3 rotate-12 rounded-lg bg-yellow/50" />
      <div className="absolute inset-0 -translate-x-3 -rotate-12 rounded-lg bg-magenta/20" />
      <div className="absolute inset-0 rounded-lg bg-white shadow-paper ring-1 ring-foreground/10 dark:bg-neutral-100">
        <div className="mx-2.5 mt-3 h-1.5 rounded-full bg-cyan/50" />
        <div className="mx-2.5 mt-1.5 h-1 rounded-full bg-neutral-300" />
        <div className="mx-2.5 mt-1 h-1 w-2/3 rounded-full bg-neutral-300" />
        <div className="mx-2.5 mt-1 h-1 rounded-full bg-neutral-300" />
      </div>
    </div>
  );
}
