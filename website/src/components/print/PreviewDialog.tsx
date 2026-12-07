import { CheckIcon, FileQuestionIcon } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { StagedDoc } from '@print-portal/client/documents';
import type { PrintCapabilities, PrintOptions } from '../../../../napplet/src/print-options';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  clickPage,
  pagesFromRange,
  paperCount,
  printedPages,
  rangeFromPages,
  sheetLayout,
  sheetsOf,
  TOO_MANY_RANGES,
} from '@/lib/print/pages';
import { textExcerpt } from '@/lib/print/format';
import type { TrayItem } from '@/lib/print/tray';
import { cn } from '@/lib/utils';
import { BlobImage } from './BlobImage';
import { usePdf } from './hooks';
import { Pages } from './OptionsForm';
import { PdfPage } from './PdfPage';

export interface PreviewDialogProps {
  item?: TrayItem;
  caps: PrintCapabilities | null;
  /** The settings this document prints with (batch plus its own). */
  options: PrintOptions;
  /** Set or clear this document's page range. */
  onPagesChange(pages: string | undefined): void;
  onClose(): void;
}

/** The full preview: every page, a clickable page range, and the sheets as they would print. */
export function PreviewDialog({ item, caps, options, onPagesChange, onClose }: PreviewDialogProps) {
  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-dvh max-h-none w-full max-w-none flex-col gap-4 rounded-none p-4 sm:h-[90dvh] sm:max-w-5xl sm:rounded-2xl sm:p-6">
        {item && <PreviewBody doc={item.doc} caps={caps} options={options} onPagesChange={onPagesChange} />}
      </DialogContent>
    </Dialog>
  );
}

/** Draws page `n` of a document at about `width` pixels. */
type PageRenderer = (n: number, width: number, fit?: boolean) => ReactNode;

function PreviewBody({
  doc,
  caps,
  options,
  onPagesChange,
}: Omit<PreviewDialogProps, 'item' | 'onClose'> & { doc: StagedDoc }) {
  const { pdf, error } = usePdf(doc);
  const count = doc.format.preview === 'pdf' ? (pdf?.numPages ?? 0) : 1;

  let render: PageRenderer | undefined;
  if (pdf) render = (n, width, fit) => <PdfPage pdf={pdf} page={n} width={width} fit={fit} />;
  else if (doc.format.preview === 'image')
    render = () => (
      <BlobImage bytes={doc.bytes} type={doc.format.mime} className="max-h-full max-w-full object-contain" />
    );
  else if (doc.format.mime === 'text/plain')
    render = () => (
      <pre className="h-full w-full overflow-hidden p-[6%] font-mono text-[6px] leading-[8px] whitespace-pre-wrap text-neutral-800">
        {textExcerpt(doc, 2400)}
      </pre>
    );

  const selectable = !!pdf && !!caps?.pageRanges;
  let selected = new Set<number>();
  let rangeProblem = '';
  try {
    selected = pdf ? pagesFromRange(options.pages, count) : new Set();
  } catch (e) {
    rangeProblem = e instanceof Error ? e.message : String(e);
  }
  // A range that picks no page prints nothing, so it must not look like "all".
  const printed = rangeProblem ? [] : printedPages(selected, count);
  const sheets = paperCount(printed.length, options.numberUp, options.sides, options.copies);
  const loading = doc.format.preview === 'pdf' && !pdf && !error;

  return (
    <>
      <DialogHeader className="pr-10">
        <DialogTitle className="truncate">{doc.name}</DialogTitle>
        <DialogDescription>
          {loading
            ? 'Opening the document…'
            : error
              ? "This PDF couldn't be previewed, but the printer may still print it."
              : rangeProblem
                ? `${count} page${count === 1 ? '' : 's'} · ${rangeProblem}`
                : `${count} page${count === 1 ? '' : 's'}${
                    selected.size ? `, printing ${printed.length}` : ''
                  } · about ${sheets} sheet${sheets === 1 ? '' : 's'} of paper`}
        </DialogDescription>
      </DialogHeader>
      {!render ? (
        <NoPreview doc={doc} loading={loading} />
      ) : (
        <Tabs defaultValue="pages" className="min-h-0 flex-1">
          <TabsList>
            <TabsTrigger value="pages">Pages</TabsTrigger>
            <TabsTrigger value="sheets">As printed</TabsTrigger>
          </TabsList>
          <TabsContent value="pages" className="flex min-h-0 flex-1 flex-col gap-3">
            {selectable && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full max-w-xs">
                  <Pages id={`${doc.id}-pages`} value={options.pages} onChange={onPagesChange} />
                </div>
                <Button variant="outline" size="sm" onClick={() => onPagesChange(undefined)} disabled={!options.pages}>
                  All pages
                </Button>
                <p className="w-full text-xs text-muted-foreground">
                  Click pages to choose which ones print; shift-click to select a run.
                </p>
                {rangeProblem && <p className="w-full text-sm text-destructive">{rangeProblem}</p>}
              </div>
            )}
            <PageGrid
              count={count}
              selected={selected}
              selectable={selectable}
              render={render}
              onSelect={(next) => onPagesChange(rangeFromPages(next, count) || undefined)}
            />
          </TabsContent>
          <TabsContent value="sheets" className="min-h-0 flex-1 overflow-y-auto">
            {rangeProblem && <p className="mb-3 text-sm text-destructive">{rangeProblem}</p>}
            <SheetView pages={printed} options={options} render={render} />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}

function PageGrid({
  count,
  selected,
  selectable,
  render,
  onSelect,
}: {
  count: number;
  selected: Set<number>;
  selectable: boolean;
  render: PageRenderer;
  onSelect(next: Set<number>): void;
}) {
  const [anchor, setAnchor] = useState<number>();
  const [refused, setRefused] = useState(false);
  const pick = (page: number, extend: boolean) => {
    const next = clickPage(selected, page, anchor, extend);
    setRefused(!next);
    if (!next) return;
    onSelect(next);
    setAnchor(page);
  };
  const pages = Array.from({ length: count }, (_, i) => i + 1);
  return (
    <>
      {refused && (
        <p role="status" className="text-sm text-warning-foreground">
          {TOO_MANY_RANGES}
        </p>
      )}
      <ul
        className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] content-start gap-4 overflow-y-auto p-1 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]"
        aria-label="Pages"
      >
        {pages.map((n) => {
          const on = selected.has(n);
          const dim = selected.size > 0 && !on;
          const body = (
            <>
              <div
                className={cn(
                  'overflow-hidden rounded-md bg-white shadow-paper ring-1 ring-foreground/10 transition',
                  on && 'ring-3 ring-primary',
                  dim && 'opacity-40',
                )}
              >
                {render(n, 180)}
              </div>
              <span className="mt-1.5 flex items-center justify-center gap-1 text-xs text-muted-foreground">
                {on && <CheckIcon className="size-3 text-primary" aria-hidden />}
                {n}
              </span>
            </>
          );
          return (
            <li key={n}>
              {selectable ? (
                <button
                  type="button"
                  className="w-full rounded-lg p-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  aria-pressed={on}
                  aria-label={`Page ${n}`}
                  onClick={(e: MouseEvent) => pick(n, e.shiftKey)}
                  onKeyDown={(e: KeyboardEvent) => {
                    if (e.shiftKey && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      pick(n, true);
                    }
                  }}
                >
                  {body}
                </button>
              ) : (
                <div className="p-1">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const MAX_SHEETS = 48;

function SheetView({ pages, options, render }: { pages: number[]; options: PrintOptions; render: PageRenderer }) {
  const id = useId();
  const layout = sheetLayout(options.numberUp, options.orientation, options.media, options.mediaSize);
  const sheets = sheetsOf(pages, options.numberUp);
  const duplex = !!options.sides && options.sides !== 'one-sided';
  const shown = sheets.slice(0, MAX_SHEETS);
  return (
    <div className="flex flex-col gap-3">
      <p id={id} className="text-xs text-muted-foreground">
        A rough simulation of{' '}
        {options.numberUp && options.numberUp > 1 ? `${options.numberUp} pages per sheet` : 'one page per sheet'}
        {duplex ? ', printed on both sides' : ''}. The printer has the final say on margins and scaling.
      </p>
      <ul
        className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] items-end gap-5 p-1 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]"
        aria-describedby={id}
      >
        {shown.map((sheet, i) => (
          <li key={i} className="flex flex-col items-center gap-1.5">
            <div
              className="grid w-full gap-[3%] rounded-sm bg-white p-[4%] shadow-paper ring-1 ring-foreground/10"
              style={{
                aspectRatio: layout.aspect,
                gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
              }}
              aria-label={`Sheet ${i + 1}: page${sheet.length > 1 ? 's' : ''} ${sheet.join(', ')}`}
              role="img"
            >
              {sheet.map((n) => (
                <div key={n} className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden">
                  {render(n, Math.round(220 / layout.cols), true)}
                </div>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">
              {duplex ? `Sheet ${Math.floor(i / 2) + 1}, ${i % 2 ? 'back' : 'front'}` : `Sheet ${i + 1}`}
            </span>
          </li>
        ))}
      </ul>
      {sheets.length > shown.length && (
        <p className="text-center text-xs text-muted-foreground">…and {sheets.length - shown.length} more</p>
      )}
    </div>
  );
}

function NoPreview({ doc, loading }: { doc: StagedDoc; loading: boolean }) {
  if (loading) return <div className="flex-1 animate-pulse rounded-xl bg-muted/60" />;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
      <FileQuestionIcon className="size-10" aria-hidden />
      <p className="max-w-sm text-sm">
        There's no preview for {doc.format.label} files here. The printer gets the file exactly as it is.
      </p>
    </div>
  );
}
