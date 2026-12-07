import { useEffect, useRef, useState } from 'react';
import { renderPage, type PdfDocument } from '@/lib/print/pdf';
import { cn } from '@/lib/utils';
import { useVisible } from './hooks';

export interface PdfPageProps {
  pdf: PdfDocument;
  /** 1-based page number. */
  page: number;
  /** Render width in CSS pixels (the canvas scales to its box). */
  width: number;
  /** Fill the parent box and fit the page inside it (for sheet cells). */
  fit?: boolean;
  className?: string;
}

/** One PDF page drawn on a canvas once it scrolls into view. */
export function PdfPage({ pdf, page, width, fit, className }: PdfPageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const visible = useVisible(box);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const target = canvas.current;
    if (!visible || !target) return;
    const controller = new AbortController();
    renderPage(pdf, page, target, width, controller.signal).then(
      () => !controller.signal.aborted && setDrawn(true),
      (e: unknown) => console.warn(`Could not draw page ${page}`, e),
    );
    return () => controller.abort();
  }, [pdf, page, width, visible]);

  if (fit)
    return (
      <div ref={setBox} className={cn('relative size-full', className)}>
        <canvas ref={canvas} className="absolute inset-0 size-full object-contain" aria-hidden />
        {!drawn && <div className="absolute inset-0 animate-pulse bg-muted/60" />}
      </div>
    );
  return (
    <div
      ref={setBox}
      className={cn('relative bg-white', className)}
      style={drawn ? undefined : { aspectRatio: '210 / 297' }}
    >
      <canvas ref={canvas} className={cn('block h-auto w-full', !drawn && 'hidden')} aria-hidden />
      {!drawn && <div className="absolute inset-0 animate-pulse bg-muted/60" />}
    </div>
  );
}
