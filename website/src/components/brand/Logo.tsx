import { cn } from '@/lib/utils';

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

/** The printer mark: a rounded printer with a sheet coming out. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <rect x="10" y="5.5" width="12" height="8" rx="1.5" className="fill-paper" />
      <rect x="6" y="11" width="20" height="10" rx="3.5" className="fill-primary-foreground" opacity="0.95" />
      <circle cx="10" cy="15" r="1.2" className="fill-magenta" />
      <circle cx="13.5" cy="15" r="1.2" className="fill-yellow" />
      <rect x="10" y="18.5" width="12" height="8.5" rx="1.5" className="fill-paper stroke-primary" strokeWidth="1" />
      <path d="M12.5 21.5h7M12.5 24h4.5" className="stroke-primary" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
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
