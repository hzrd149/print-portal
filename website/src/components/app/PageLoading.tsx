import { InkDots } from '@/components/brand/Logo';
import { cn } from '@/lib/utils';

/** The fallback while a code-split page loads: a small sheet of paper being printed, line by line. */
export function PageLoading({ label = 'Loading', fullscreen }: { label?: string; fullscreen?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center',
        fullscreen && 'min-h-svh',
      )}
    >
      <div className="paper relative h-20 w-16 overflow-hidden p-3" aria-hidden>
        <div className="flex flex-col gap-1.5">
          {['w-full', 'w-4/5', 'w-full', 'w-3/5'].map((width, i) => (
            <span
              key={i}
              className={cn('h-1.5 rounded-full bg-muted-foreground/25 motion-safe:animate-pulse', width)}
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </div>
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <InkDots />
        {label}…
      </p>
    </div>
  );
}
