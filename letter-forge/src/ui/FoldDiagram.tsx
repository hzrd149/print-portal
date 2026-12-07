// A small schematic of a fold template on a sheet: the panels of one side
// tinted by what they become, and the creases (valleys dashed, mountains
// dash-dotted). Used to pick a template and to show the sheet in the print flow.
import type { FoldLayout, PanelRole } from '../folds/index.ts';
import type { SideId } from '../model.ts';
import { foldPointOnSide } from '../render/SideSvg.tsx';
import { cn } from '@/lib/utils';

const TINT: Record<PanelRole, string> = {
  letter: 'fill-paper',
  front: 'fill-cyan/20',
  back: 'fill-magenta/15',
  flap: 'fill-yellow/30',
  hidden: 'fill-muted',
};

export function FoldDiagram({
  layout,
  side = 'inside',
  className,
  label,
}: {
  layout: FoldLayout;
  side?: SideId;
  className?: string;
  /** Accessible name; decorative without it. */
  label?: string;
}) {
  const { width, height } = layout.paper;
  const stroke = Math.max(width, height) / 120;
  return (
    <svg
      viewBox={`${-stroke} ${-stroke} ${width + 2 * stroke} ${height + 2 * stroke}`}
      className={cn('block', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect width={width} height={height} className="fill-paper stroke-foreground/30" strokeWidth={stroke} />
      {layout.panels
        .filter((p) => p.side === side)
        .map((p) => (
          <polygon key={p.id} points={p.polygon.map((pt) => `${pt.x},${pt.y}`).join(' ')} className={TINT[p.role]} />
        ))}
      {layout.folds.map((f) => {
        const a = foldPointOnSide(f.a, side, layout);
        const b = foldPointOnSide(f.b, side, layout);
        return (
          <line
            key={f.id}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            className="stroke-foreground/60"
            strokeWidth={stroke}
            strokeDasharray={
              f.kind === 'valley'
                ? `${stroke * 4} ${stroke * 3}`
                : `${stroke * 6} ${stroke * 2} ${stroke} ${stroke * 2}`
            }
          />
        );
      })}
    </svg>
  );
}
