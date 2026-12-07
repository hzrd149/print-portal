import { cn } from '@/lib/utils';
import './landing.css';

// Real paper and real ink in both themes: the illustration is an object on the page.
const SHEET = 'fill-[oklch(0.99_0.006_85)]';
const INK = 'fill-[oklch(0.3_0.02_55)]';
const SLOT = 'fill-[oklch(0.24_0.02_55)]';

/**
 * The hero illustration: a friendly cyan printer feeding out a page with a
 * CMYK picture on it, a lock on its control panel and registration marks
 * floating around it. Decorative, so hidden from assistive technology.
 */
export function HeroPrinter({ className }: { className?: string }) {
  return (
    <div className={cn('relative', className)} aria-hidden>
      {/* Soft ink blooms behind the printer. */}
      <div className="absolute top-[8%] left-[6%] size-40 rounded-full bg-cyan/25 blur-3xl" />
      <div className="absolute top-[30%] right-[2%] size-36 rounded-full bg-magenta/20 blur-3xl" />
      <div className="absolute bottom-[6%] left-[24%] size-36 rounded-full bg-yellow/30 blur-3xl" />

      <RegistrationMark className="landing-float absolute top-[4%] right-[10%] size-9 text-foreground/35" />
      <RegistrationMark className="landing-float-slow absolute bottom-[14%] left-[2%] size-7 text-foreground/30" />
      <span className="landing-float-slow absolute top-[42%] left-[0%] size-3 rounded-full bg-magenta/70" />
      <span className="landing-float absolute top-[18%] left-[18%] size-2.5 rounded-full bg-yellow" />
      <span className="landing-float absolute right-[4%] bottom-[30%] size-3.5 rounded-full bg-cyan/80" />

      <svg viewBox="0 0 400 440" className="relative w-full drop-shadow-[0_24px_30px_var(--shadow-color)]">
        <defs>
          <clipPath id="landing-out-tray">
            <rect x="0" y="222" width="400" height="218" />
          </clipPath>
        </defs>

        {/* Paper waiting in the input tray. */}
        <g transform="rotate(-5 200 90)">
          <rect x="116" y="26" width="168" height="112" rx="8" className={SHEET} />
          <rect x="116" y="26" width="168" height="112" rx="8" className="fill-none stroke-foreground/10" />
        </g>
        <g transform="rotate(4 200 90)">
          <rect x="120" y="38" width="160" height="100" rx="8" className={SHEET} />
          <rect x="120" y="38" width="160" height="100" rx="8" className="fill-none stroke-foreground/10" />
          <rect x="138" y="56" width="54" height="7" rx="3.5" className="fill-magenta/50" />
          <rect x="138" y="70" width="96" height="5" rx="2.5" className={cn(INK, 'opacity-15')} />
        </g>

        {/* Body. */}
        <rect x="34" y="96" width="332" height="158" rx="42" className="fill-primary" />
        <rect x="64" y="110" width="200" height="9" rx="4.5" className="fill-white/25" />
        <rect x="34" y="200" width="332" height="54" rx="27" className="fill-black/10" />

        {/* A sticker: the lock that keeps it private. */}
        <g transform="translate(86 154)">
          <circle r="22" className="fill-yellow" />
          <rect x="-9" y="-3" width="18" height="14" rx="3" className={INK} />
          <path
            d="M-5.5 -3v-4a5.5 5.5 0 0 1 11 0v4"
            fill="none"
            strokeWidth="3"
            className="stroke-[oklch(0.3_0.02_55)]"
          />
        </g>

        {/* Control panel with CMY status lights. */}
        <rect x="228" y="134" width="108" height="40" rx="14" className={SLOT} />
        <circle cx="250" cy="154" r="6" className="landing-light fill-cyan" />
        <circle cx="270" cy="154" r="6" className="fill-magenta" />
        <circle cx="290" cy="154" r="6" className="fill-yellow" />
        <rect x="306" y="148" width="18" height="12" rx="3" className="fill-white/30" />

        {/* Output slot and feet. */}
        <rect x="74" y="212" width="252" height="18" rx="9" className={SLOT} />
        <rect x="62" y="250" width="44" height="12" rx="5" className={cn(SLOT, 'opacity-60')} />
        <rect x="294" y="250" width="44" height="12" rx="5" className={cn(SLOT, 'opacity-60')} />

        {/* The page coming out. */}
        <g clipPath="url(#landing-out-tray)">
          <g className="landing-sheet">
            <rect x="100" y="222" width="200" height="206" rx="7" className={SHEET} />
            <rect x="100" y="222" width="200" height="206" rx="7" className="fill-none stroke-foreground/12" />
            <g className="landing-ink">
              <rect x="120" y="244" width="96" height="11" rx="5.5" className={cn(INK, 'opacity-80')} />
              <rect x="120" y="264" width="160" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="120" y="275" width="132" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />

              {/* A little CMY picture. */}
              <rect x="120" y="292" width="76" height="62" rx="8" className="fill-[oklch(0.95_0.02_215)]" />
              <circle cx="146" cy="316" r="15" className="fill-cyan opacity-80" />
              <circle cx="166" cy="316" r="15" className="fill-magenta opacity-70" />
              <circle cx="156" cy="333" r="15" className="fill-yellow opacity-80" />

              <rect x="208" y="296" width="72" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="208" y="308" width="60" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="208" y="320" width="72" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="208" y="332" width="48" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="120" y="370" width="160" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />
              <rect x="120" y="381" width="112" height="5" rx="2.5" className={cn(INK, 'opacity-20')} />

              {/* Registration dots in the corner. */}
              <circle cx="252" cy="408" r="3.5" className="fill-cyan" />
              <circle cx="262" cy="408" r="3.5" className="fill-magenta" />
              <circle cx="272" cy="408" r="3.5" className="fill-yellow" />
              <circle cx="282" cy="408" r="3.5" className={INK} />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

/** A printer's registration mark: a crosshair in a circle. */
export function RegistrationMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 1v22M1 12h22" />
    </svg>
  );
}
