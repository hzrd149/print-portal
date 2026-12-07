import { cn } from '@/lib/utils';
import markUrl from './icon.svg';

/** Four CMYK registration dots, the brand's small flourish. */
export function InkDots({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-hidden>
      <span className="size-1.5 rounded-full bg-cyan" />
      <span className="size-1.5 rounded-full bg-magenta" />
      <span className="size-1.5 rounded-full bg-yellow" />
      <span className="size-1.5 rounded-full bg-key" />
    </span>
  );
}

/**
 * The printer mark: the landing hero's cyan printer, simplified. icon.svg is the
 * master for every app icon (scripts/icons.ts renders the PNGs from it).
 */
export function LogoMark({ className }: { className?: string }) {
  return <img src={markUrl} alt="" width={32} height={32} draggable={false} className={cn('size-8', className)} />;
}

/** Mark plus wordmark. */
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      {!compact && <span className="font-heading text-lg leading-none font-semibold tracking-tight">Print Portal</span>}
    </span>
  );
}
