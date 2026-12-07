import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FlowStop {
  icon: LucideIcon;
  label: string;
  note: string;
}

/** A row of stops joined by dashed lines (a column on phones): the path a print job takes. */
export function FlowDiagram({ stops, label, className }: { stops: FlowStop[]; label: string; className?: string }) {
  return (
    <ol
      aria-label={label}
      className={cn(
        'paper mx-auto flex max-w-4xl flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-0 sm:p-6',
        className,
      )}
    >
      {stops.map(({ icon: Icon, label: name, note }, i) => (
        <li key={name} className="flex items-center gap-3 sm:flex-1 sm:flex-col sm:gap-2 sm:text-center">
          <span className="relative flex w-full items-center gap-3 sm:flex-col sm:gap-2">
            <span className="relative z-10 flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground ring-4 ring-paper">
              <Icon className="size-5" aria-hidden />
            </span>
            {i < stops.length - 1 && (
              <span
                aria-hidden
                className="absolute top-6 left-[calc(50%+1.5rem)] hidden h-0 w-[calc(100%-3rem)] border-t-2 border-dashed border-magenta/50 sm:block"
              />
            )}
            <span>
              <span className="block font-heading font-semibold">{name}</span>
              <span className="block text-sm text-muted-foreground">{note}</span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
