import { UploadIcon } from 'lucide-react';

/** Shown over the page while files are dragged onto it. */
export function DropOverlay({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm"
      role="status"
    >
      <div className="paper flex flex-col items-center gap-3 border-2 border-dashed border-primary px-10 py-12 text-center">
        <UploadIcon className="size-10 animate-bounce text-primary" aria-hidden />
        <p className="font-heading text-2xl font-semibold">Drop to add to the tray</p>
      </div>
    </div>
  );
}
