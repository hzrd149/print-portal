import { useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import type { PickedFile } from '../api.js';
import { openPdf, renderPage, type PdfDocument, type PdfLoad } from '../pdf.js';
import { Button } from '@/components/ui/button';

const reason = (e: unknown) => `Preview unavailable: ${e instanceof Error ? e.message : String(e)}`;
const SHEET = 'block h-auto max-h-[calc(50vh-1rem)] w-auto max-w-full rounded-sm bg-white object-contain shadow-paper';

/** A muted well with the page drawn as a sheet of paper inside it. Remount it (key) for another file. */
export function Preview({ file }: { file: PickedFile }) {
  const well = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [url, setUrl] = useState('');
  const [doc, setDoc] = useState<PdfDocument>();
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState(file.format.preview === 'pdf' ? 'Loading preview…' : '');

  // Track the well's width; it decides the render resolution.
  useEffect(() => {
    const node = well.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    setWidth(node.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Load the picked file: an object URL for images, a pdf.js document for PDFs.
  useEffect(() => {
    const { bytes, format } = file;
    if (format.preview === 'image') {
      const href = URL.createObjectURL(new Blob([bytes], { type: format.mime }));
      setUrl(href);
      return () => URL.revokeObjectURL(href);
    }
    if (format.preview !== 'pdf') return;
    let live = true;
    let loading: PdfLoad | undefined;
    openPdf(bytes)
      .then((task) => {
        loading = task;
        if (!live) return void task.destroy();
        return task.promise.then((loaded) => {
          if (!live) return;
          setDoc(loaded);
          setPages(loaded.numPages);
          setStatus('');
        });
      })
      .catch((e: unknown) => {
        if (live) setStatus(reason(e));
      });
    return () => {
      live = false;
      void loading?.destroy();
    };
  }, [file]);

  // Draw the current page. Renders run one at a time on the shared canvas; a
  // superseded one is cancelled. Width is bucketed so resizing redraws rarely.
  const drawing = useRef<Promise<void>>(Promise.resolve());
  const fit = Math.ceil(width / 160) * 160;
  useEffect(() => {
    const target = canvas.current;
    if (!doc || !target || !fit) return;
    const controller = new AbortController();
    drawing.current = drawing.current
      .then(() => (controller.signal.aborted ? undefined : renderPage(doc, page, target, fit, controller.signal)))
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setStatus(reason(e));
      });
    return () => controller.abort();
  }, [doc, page, fit]);

  return (
    <>
      <div
        ref={well}
        className="grid max-h-[50vh] min-h-16 min-w-0 place-items-center overflow-auto rounded-xl bg-muted p-2 ring-1 ring-foreground/8"
      >
        {file.format.preview === 'image' ? (
          url && <img src={url} alt={`Preview of ${file.name}`} className={SHEET} />
        ) : file.format.preview === 'pdf' ? (
          <>
            <canvas
              ref={canvas}
              hidden={!pages || !!status}
              aria-label={`Page ${page} of ${file.name}`}
              className={SHEET}
            />
            {status && <p className="text-center text-muted-foreground">{status}</p>}
          </>
        ) : (
          <p className="text-center text-muted-foreground">No preview for {file.format.label} files.</p>
        )}
      </div>
      {pages > 0 && (
        <div className="flex items-center justify-center gap-1">
          {pages > 1 && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="Previous page"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeftIcon />
            </Button>
          )}
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            Page {page} of {pages}
          </span>
          {pages > 1 && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="Next page"
              aria-label="Next page"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRightIcon />
            </Button>
          )}
        </div>
      )}
    </>
  );
}
