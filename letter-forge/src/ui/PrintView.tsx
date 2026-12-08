// Three ways out: a Print Portal server (when the shell can reach one), the
// browser's print dialog, and Download PDF. Above them, the parts of the
// design that reach into the printer's no-print strips.
import { useRef, useState, type ReactNode } from 'react';
import { DownloadIcon, PrinterIcon, ServerIcon, TriangleAlertIcon } from 'lucide-react';
import { errorText } from '@print-portal/client/jobs';
import { Button } from '@/components/ui/button';
import { layoutFor } from '../folds/index.ts';
import { DEFAULT_MARGIN, noPrintZones, resolveMargins, type Edge } from '../margins.ts';
import { plainText, type DesignSurface, type Element, type SideId } from '../model.ts';
import { DESIGN_SURFACES, intrudesSurface, surfaceFor, SURFACE_NAMES } from '../surface.ts';
import { letterPdf } from '../pdf.ts';
import { printLetter } from '../printview.tsx';
import { downloadPdf, serverPrintingAvailable } from '../print-target.ts';
import { SideSvg, useLetterMetrics } from '../render/SideSvg.tsx';
import { ServerPrint } from './ServerPrint';
import { useEditor } from './store';

/** A short name for an element in a list. */
export function elementName(e: Element): string {
  switch (e.kind) {
    case 'text': {
      const words = plainText(e.text).trim().split(/\s+/).slice(0, 4).join(' ');
      return words ? `Text “${words}”` : 'Text box';
    }
    case 'address':
      return e.role === 'recipient' ? 'Recipient address' : 'Return address';
    case 'image':
      return 'Picture';
    case 'stamp':
      return 'Stamp';
    case 'art':
      return `Decoration (${e.art})`;
    case 'shape':
      return `Shape (${e.shape})`;
    case 'pattern':
      return 'Pattern';
    case 'qr':
      return 'QR code';
  }
}

const SIDE_NAMES: Record<SideId, string> = { outside: 'Envelope side', inside: 'Letter side' };

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="grid content-start gap-2 rounded-lg bg-card p-3 shadow-paper ring-1 ring-foreground/8 max-[239px]:p-2"
    >
      <h2 className="m-0 flex items-center gap-2 font-heading text-base font-medium [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function PrintView({ onDesign }: { onDesign: (surface: DesignSurface) => void }) {
  const { letter, target, select, setSide } = useEditor();
  const fold = layoutFor(letter);
  const metrics = useLetterMetrics(letter);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const server = serverPrintingAvailable();

  async function act(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage({ text: errorText(e), error: true });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const caps = target?.caps ?? null;
  const intruding = DESIGN_SURFACES.flatMap((side) => {
    const surface = surfaceFor(fold, side, caps?.margins);
    return letter[side].elements
      .map((element) => ({ side, element, edges: intrudesSurface(element, surface) }))
      .filter((row) => row.edges.length);
  });
  const known = resolveMargins(caps?.margins, 'inside').known;

  return (
    <div className="desk h-full min-h-0 overflow-auto p-2 max-[239px]:p-1">
      <div className="grid gap-2 @container/print">
        {intruding.length > 0 ? (
          <div role="status" className="grid gap-1 rounded-lg bg-warning/15 p-2.5 text-sm">
            <p className="m-0 flex items-center gap-2 font-medium">
              <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
              {intruding.length === 1 ? 'One thing reaches' : `${intruding.length} things reach`} into the edge the
              printer cannot reach{target ? ` (${target.label})` : ''}:
            </p>
            <ul className="m-0 grid list-none gap-0.5 p-0">
              {intruding.map(({ side, element, edges }) => (
                <li key={element.id}>
                  <button
                    type="button"
                    className="cursor-pointer text-left underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground"
                    onClick={() => {
                      setSide(side);
                      select([element.id]);
                      onDesign(side);
                    }}
                  >
                    {elementName(element)}
                  </button>{' '}
                  <span className="text-muted-foreground">
                    — {SURFACE_NAMES[side]}, {edges.map((e: Edge) => e).join(', ')} edge
                  </span>
                </li>
              ))}
            </ul>
            {!known && (
              <p className="m-0 text-xs text-muted-foreground">
                {target ? 'Unknown margins' : 'No printer chosen'} — assuming {DEFAULT_MARGIN} mm.
              </p>
            )}
          </div>
        ) : (
          <p className="m-0 px-1 text-xs text-muted-foreground">
            Nothing reaches into the printer's edges
            {known ? '' : ` (assuming ${DEFAULT_MARGIN} mm margins${target ? '; this printer does not say' : ''})`}.
          </p>
        )}

        <div className="grid gap-2 @2xl/print:grid-cols-2 @6xl/print:grid-cols-3">
          {server && (
            <Section icon={<ServerIcon aria-hidden />} title="Print server">
              <ServerPrint metrics={metrics} />
            </Section>
          )}
          <Section icon={<PrinterIcon aria-hidden />} title="This device's printer">
            <p className="m-0 text-xs text-muted-foreground">
              Opens the browser's print dialog. Choose actual size (100%), no margins, and two-sided printing flipped on
              the {fold.flip === 'long-edge' ? 'long' : 'short'} edge.
            </p>
            <div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await printLetter(letter, fold, { metrics: metrics ?? undefined });
                    if (!result.ok)
                      setMessage({
                        text:
                          result.reason === 'blocked'
                            ? 'This shell does not let the letter open the print dialog. Download the PDF and print that instead.'
                            : `Could not print: ${result.message}`,
                        error: true,
                      });
                  })
                }
              >
                <PrinterIcon aria-hidden />
                Print…
              </Button>
            </div>
          </Section>
          <Section icon={<DownloadIcon aria-hidden />} title="Download PDF">
            <p className="m-0 text-xs text-muted-foreground">
              Two pages at true size: the envelope side, then the letter side.
            </p>
            <div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const bytes = await letterPdf(letter, fold, { metrics: metrics ?? undefined });
                    const result = await downloadPdf(new Uint8Array(bytes), letter.title.trim() || 'Letter');
                    if (result === 'saved') setMessage({ text: 'Saved.' });
                    else if (result === 'downloaded')
                      setMessage({ text: 'The PDF is downloading. If nothing appears, this shell blocks downloads.' });
                  })
                }
              >
                <DownloadIcon aria-hidden />
                Download PDF
              </Button>
            </div>
          </Section>
        </div>
        {busy && <p className="m-0 px-1 text-sm text-muted-foreground">Preparing the letter…</p>}
        {message && (
          <p
            role={message.error ? 'alert' : 'status'}
            className={message.error ? 'm-0 px-1 text-sm text-destructive' : 'm-0 px-1 text-sm'}
          >
            {message.text}
          </p>
        )}
        {/* Wide frames: both pages as they will print, with the strips the printer cannot reach. */}
        <div className="hidden grid-cols-[repeat(2,minmax(0,15rem))] gap-4 p-1 @3xl/print:grid @6xl/print:grid-cols-[repeat(2,minmax(0,20rem))]">
          {(['outside', 'inside'] as SideId[]).map((side, i) => (
            <figure key={side} className="m-0 grid content-start gap-1.5">
              <SideSvg
                letter={letter}
                side={side}
                fold={fold}
                metrics={metrics}
                showFolds
                highlight={intruding.filter((row) => row.side === side).map((row) => row.element.id)}
                title={`Page ${i + 1}: ${SIDE_NAMES[side]}`}
                className="h-auto w-full rounded-sm shadow-paper"
              >
                {noPrintZones(letter.paper, resolveMargins(caps?.margins, side)).map((z) => (
                  <rect
                    key={z.edge}
                    x={z.x}
                    y={z.y}
                    width={z.width}
                    height={z.height}
                    className="fill-destructive/12"
                  />
                ))}
              </SideSvg>
              <figcaption className="text-xs text-muted-foreground">
                Page {i + 1}: {SIDE_NAMES[side]}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}
