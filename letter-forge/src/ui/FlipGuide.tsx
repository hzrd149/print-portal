// The manual duplex step: how to turn the printed sheet over so side 2 lands
// on its back the right way round, from the fold template's `flip` edge.
//
// Either way the sheet goes back with side 2's top where side 1's top was, so
// side 2's top leads into the printer as side 1's did and side 2 prints
// upright (unless the person ticks "turn side 2 half round" because their
// printer feeds it back the other way). `resolveMargins` in margins.ts relies
// on this, and hedges the back's margins for both cases.
import type { FoldLayout } from '../folds/index.ts';

export function flipInstruction(flip: FoldLayout['flip']): string {
  return flip === 'long-edge'
    ? 'Turn the sheet over on its long side, like a page in a book: the top stays at the top.'
    : 'Turn the sheet over top to bottom, like a notepad page: the top edge becomes the bottom.';
}

export function FlipGuide({ layout }: { layout: FoldLayout }) {
  const long = layout.flip === 'long-edge';
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
      <svg viewBox="0 0 120 80" className="w-28 shrink-0" aria-hidden>
        {/* Side 1, printed, and the sheet turned over the axis to show the blank back. */}
        <rect
          x="6"
          y="10"
          width="40"
          height="56"
          rx="1.5"
          className="fill-paper stroke-foreground/50"
          strokeWidth="1"
        />
        <text x="26" y="20" textAnchor="middle" className="fill-muted-foreground text-[7px]">
          TOP
        </text>
        <path d="M14 34h24M14 40h20M14 46h22" className="stroke-foreground/35" strokeWidth="1.5" />
        <rect
          x="74"
          y="10"
          width="40"
          height="56"
          rx="1.5"
          className="fill-paper stroke-foreground/50"
          strokeWidth="1"
        />
        <text
          x="94"
          y={long ? 20 : 62}
          textAnchor="middle"
          className="fill-muted-foreground text-[7px]"
          transform={long ? undefined : 'rotate(180 94 60)'}
        >
          TOP
        </text>
        {long ? (
          <line x1="94" y1="4" x2="94" y2="72" className="stroke-primary" strokeDasharray="3 2" strokeWidth="1" />
        ) : (
          <line x1="68" y1="38" x2="120" y2="38" className="stroke-primary" strokeDasharray="3 2" strokeWidth="1" />
        )}
        <path d="M48 30q12-14 24 0" fill="none" className="stroke-primary" strokeWidth="1.5" />
        <path d="M68 25l4 5-6 1" fill="none" className="stroke-primary" strokeWidth="1.5" />
      </svg>
      <div className="grid gap-1 text-sm">
        <p className="m-0 font-medium">Side 1 is printing. Now turn the sheet over.</p>
        <p className="m-0 text-muted-foreground">{flipInstruction(layout.flip)}</p>
        <p className="m-0 text-xs text-muted-foreground">
          Put it back in the tray blank side where your printer prints (the tray's paper icon shows which way up).
        </p>
      </div>
    </div>
  );
}
