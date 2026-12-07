// Hooks shared by the print screen's components.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { StagedDoc } from '@print-portal/client/documents';
import { useServer } from '@/hooks/useServers';
import { usePrinters } from '@/hooks/useTool';
import { openPdf, type PdfDocument } from '@/lib/print/pdf';
import { tray } from '@/lib/print/store';
import { itemProblem, type TrayItem } from '@/lib/print/tray';

/** The batch tray's state. */
export function useTray() {
  return useSyncExternalStore(tray.subscribe, tray.getSnapshot);
}

/** The active server, the chosen queue and what it supports. */
export function usePrintSetup() {
  const handle = useServer();
  const state = useTray();
  const list = usePrinters().data;
  const printers = list?.printers ?? [];
  const printer = state.printer && printers.includes(state.printer) ? state.printer : printers[0];
  return {
    handle,
    state,
    printers,
    printer,
    caps: printer ? (list?.options[printer] ?? null) : null,
    formats: printer ? list?.formats[printer] : undefined,
    /** Accepted formats per queue. */
    allFormats: list?.formats ?? {},
    maxBlobBytes: list?.max_blob_bytes ?? 0,
    maxPending: list?.max_pending_uploads ?? 3,
  };
}

export type PrintSetup = ReturnType<typeof usePrintSetup>;

/** Why `item` cannot print with the chosen printer and settings, or ''. */
export function problemFor(setup: PrintSetup, item: TrayItem) {
  if (!setup.printer) return '';
  return itemProblem(item, setup.state.batch, setup);
}

/** The parsed PDF of a staged document, or the reason it could not be read. */
export function usePdf(doc: StagedDoc | undefined) {
  const [state, setState] = useState<{ id?: string; pdf?: PdfDocument; error?: string }>({});
  const isPdf = doc?.format.preview === 'pdf';
  useEffect(() => {
    if (!doc || !isPdf) return;
    let live = true;
    openPdf(doc.id, doc.bytes).then(
      (pdf) => live && setState({ id: doc.id, pdf }),
      (e: unknown) => live && setState({ id: doc.id, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [doc, isPdf]);
  return state.id === doc?.id ? state : {};
}

/** True once `element` has scrolled near the viewport (and stays true). */
export function useVisible(element: Element | null, margin = '200px') {
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!element || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true);
      },
      { rootMargin: margin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, margin, visible]);
  return visible;
}
