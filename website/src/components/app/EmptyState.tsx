import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { InkDots } from '@/components/brand/Logo';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  /** Buttons or links. */
  action?: ReactNode;
  className?: string;
}

/** A friendly blank page: an icon on a little stack of paper, a title, a line of help and an action. */
export function EmptyState({ icon: Icon, title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <div className="relative mb-5" aria-hidden>
        <div className="absolute inset-0 translate-x-2 translate-y-1.5 rotate-6 rounded-2xl bg-yellow/40" />
        <div className="absolute inset-0 -translate-x-1.5 translate-y-1 -rotate-6 rounded-2xl bg-magenta/15" />
        <div className="paper relative flex size-20 items-center justify-center">
          <Icon className="size-9 text-primary" strokeWidth={1.75} />
        </div>
      </div>
      <h2 className="text-xl font-semibold">{title}</h2>
      {children && <div className="mt-2 max-w-sm text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
      <InkDots className="mt-8 opacity-70" />
    </div>
  );
}
