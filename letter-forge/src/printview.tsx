// The browser print path: both sides as SVG pages at the paper's true size in
// a print-only container, `@page` sized to the paper with no margin, then
// `window.print()`. The napplet's sandbox may lack `allow-modals`, in which
// case browsers ignore `print()` silently; that is detected (no `beforeprint`
// event) and reported so the UI can offer Download PDF instead.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Letter, SideId } from './model.ts';
import type { FoldLayout } from './folds/types.ts';
import { installFontFaces, letterFaces, loadLetterMetrics } from './fonts.ts';
import type { MetricsProvider } from './layout.ts';
import { num } from './art.ts';
import { PAGE_ORDER } from './pdf.ts';
import { SideSvg } from './render/SideSvg.tsx';

export type PrintViewResult =
  | { ok: true }
  /** `blocked`: the sandbox or browser ignored `print()`; `error`: it threw or the page could not be built. */
  | { ok: false; reason: 'blocked' | 'error'; message: string };

export interface PrintViewOptions {
  /** Sides to print, in order; both (outside, then inside, as in the PDF) by default. */
  sides?: readonly SideId[];
  metrics?: MetricsProvider;
  /** How long to wait for a `beforeprint` from browsers whose `print()` returns before the dialog opens. */
  detectMs?: number;
}

const ATTR = 'data-letter-print';

function pageCss(width: number, height: number): string {
  const w = `${num(width)}mm`;
  const h = `${num(height)}mm`;
  return `
@page { size: ${w} ${h}; margin: 0; }
[${ATTR}] { display: none; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
  body > *:not([${ATTR}]) { display: none !important; }
  [${ATTR}] { display: block !important; position: static !important; }
  [${ATTR}] > .page { width: ${w}; height: ${h}; overflow: hidden; break-after: page; page-break-after: always; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  [${ATTR}] > .page:last-child { break-after: auto; page-break-after: auto; }
  [${ATTR}] svg { display: block; width: ${w}; height: ${h}; }
}`;
}

/** Wait until every `<image>` in the container has decoded, so the snapshot taken by `print()` has them. */
async function imagesReady(container: HTMLElement): Promise<void> {
  const images = [...container.querySelectorAll('image')];
  await Promise.all(
    images.map(async (el) => {
      const href = el.getAttribute('href');
      if (!href) return;
      const img = new Image();
      img.src = href;
      await img.decode().catch(() => undefined);
    }),
  );
}

/** Print the letter with the browser's print dialog. Resolves once the dialog is dealt with (or known to be blocked). */
export async function printLetter(
  letter: Letter,
  fold: FoldLayout,
  options: PrintViewOptions = {},
): Promise<PrintViewResult> {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    return { ok: false, reason: 'blocked', message: 'This browser cannot print from here.' };
  }
  const container = document.createElement('div');
  container.setAttribute(ATTR, '');
  const style = document.createElement('style');
  style.textContent = pageCss(letter.paper.width, letter.paper.height);
  const root = createRoot(container);
  const cleanup = () => {
    root.unmount();
    container.remove();
    style.remove();
  };
  try {
    const metrics = options.metrics ?? (await loadLetterMetrics(letter));
    await installFontFaces(letterFaces(letter), letter.assets);
    document.head.append(style);
    document.body.append(container);
    flushSync(() =>
      root.render(
        (options.sides ?? PAGE_ORDER).map((side) => (
          <div className="page" key={side}>
            <SideSvg letter={letter} side={side} fold={fold} metrics={metrics} physicalSize />
          </div>
        )),
      ),
    );
    await Promise.all([document.fonts.ready, imagesReady(container)]);
  } catch (e) {
    cleanup();
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }

  return new Promise<PrintViewResult>((resolve) => {
    let started = false;
    let finished = false;
    const finish = (result: PrintViewResult) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
      clearTimeout(guard);
      cleanup();
      resolve(result);
    };
    const onBefore = () => {
      started = true;
    };
    const onAfter = () => finish({ ok: true });
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    // Keep the pages until the dialog closes (some browsers print
    // asynchronously from the live document), but never forever.
    const guard = setTimeout(() => finish({ ok: true }), 10 * 60_000);
    try {
      window.print();
    } catch (e) {
      finish({ ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    // Chrome blocks in print() and has fired both events by now. A sandboxed
    // frame without allow-modals returns at once with neither, as does a
    // browser that opens the dialog later; wait a moment for the latter.
    if (started) return;
    setTimeout(() => {
      if (!started)
        finish({
          ok: false,
          reason: 'blocked',
          message: 'Printing is blocked here. Download the PDF and print it instead.',
        });
    }, options.detectMs ?? 1500);
  });
}
