import { FileTextIcon, FileWarningIcon } from 'lucide-react';
import type { StagedDoc } from '@print-portal/client/documents';
import { textExcerpt } from '@/lib/print/format';
import { cn } from '@/lib/utils';
import { BlobImage } from './BlobImage';
import { usePdf } from './hooks';
import { PdfPage } from './PdfPage';

/** A small picture of a staged document's first page. */
export function Thumbnail({ doc, className }: { doc: StagedDoc; className?: string }) {
  const frame = cn(
    'relative aspect-[210/297] w-full overflow-hidden rounded-md bg-white shadow-paper ring-1 ring-foreground/10',
    className,
  );
  if (doc.format.preview === 'pdf') return <PdfThumbnail doc={doc} className={frame} />;
  if (doc.format.preview === 'image') return <ImageThumbnail doc={doc} className={frame} />;
  if (doc.format.mime === 'text/plain')
    return (
      <div className={frame}>
        <pre className="h-full overflow-hidden p-2 font-mono text-[5px] leading-[7px] whitespace-pre-wrap text-neutral-700">
          {textExcerpt(doc, 900)}
        </pre>
      </div>
    );
  return (
    <div className={cn(frame, 'flex flex-col items-center justify-center gap-1 text-neutral-500')}>
      <FileTextIcon className="size-6" aria-hidden />
      <span className="text-[10px] font-medium">{doc.format.label}</span>
    </div>
  );
}

function PdfThumbnail({ doc, className }: { doc: StagedDoc; className: string }) {
  const { pdf, error } = usePdf(doc);
  return (
    <div className={className}>
      {pdf ? (
        <PdfPage pdf={pdf} page={1} width={160} />
      ) : error ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-neutral-500">
          <FileWarningIcon className="size-5" aria-hidden />
          <span className="text-[10px]">No preview</span>
        </div>
      ) : (
        <div className="h-full animate-pulse bg-neutral-100" />
      )}
    </div>
  );
}

function ImageThumbnail({ doc, className }: { doc: StagedDoc; className: string }) {
  return (
    <div className={cn(className, 'flex items-center justify-center p-1.5')}>
      <BlobImage bytes={doc.bytes} type={doc.format.mime} className="max-h-full max-w-full object-contain" />
    </div>
  );
}
