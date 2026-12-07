// PDF previews through pdf.js, loaded on first use with its web worker. Open
// documents are cached by staged document id, so a tray thumbnail and the
// full preview share one parse; the oldest are destroyed past a few.
type PdfJs = typeof import('pdfjs-dist');
export type PdfDocument = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;

let loading: Promise<PdfJs> | undefined;

function load() {
  return (loading ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    },
  ));
}

type LoadingTask = ReturnType<PdfJs['getDocument']>;

// Above the tray limit, so only documents long gone from the tray are dropped.
const MAX_OPEN = 40;
const open = new Map<string, Promise<LoadingTask>>();

/** The parsed PDF for staged document `id`; the bytes are copied, since pdf.js takes ownership. */
export function openPdf(id: string, bytes: Uint8Array): Promise<PdfDocument> {
  let task = open.get(id);
  if (task) open.delete(id);
  else
    task = load().then((pdfjs) => pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true, enableXfa: false }));
  open.set(id, task);
  while (open.size > MAX_OPEN) {
    const [oldest, old] = open.entries().next().value!;
    open.delete(oldest);
    void old.then((t) => t.destroy()).catch(() => {});
  }
  const doc = task.then((t) => t.promise);
  doc.catch(() => open.delete(id));
  return doc;
}

/** Forget a document's parsed PDF (when it leaves the tray). */
export function closePdf(id: string) {
  const task = open.get(id);
  if (!task) return;
  open.delete(id);
  void task.then((t) => t.destroy()).catch(() => {});
}

/**
 * Draw page `number` (1-based) into `canvas` at `width` CSS pixels. Aborting
 * cancels the render.
 */
export async function renderPage(
  doc: PdfDocument,
  number: number,
  canvas: HTMLCanvasElement,
  width: number,
  signal: AbortSignal,
) {
  const page = await doc.getPage(number);
  if (signal.aborted) return;
  const base = page.getViewport({ scale: 1 });
  const ratio = globalThis.devicePixelRatio || 1;
  const scale = Math.min((width * ratio) / base.width, 2048 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const task = page.render({ canvas, viewport });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
  } catch (e) {
    if (!signal.aborted) throw e;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
