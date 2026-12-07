import type { ReactNode } from 'react';
import { InkDots } from '@/components/brand/Logo';
import { cn } from '@/lib/utils';

/** A landing section: an anchor target with room for the sticky header. */
export function Section({
  id,
  title,
  eyebrow,
  lede,
  children,
  className,
}: {
  id: string;
  title: string;
  eyebrow: string;
  lede?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('scroll-mt-20 px-4 py-16 md:py-24', className)}>
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <p className="inline-flex items-center gap-2 text-sm font-semibold tracking-wide text-primary uppercase">
            <InkDots />
            {eyebrow}
          </p>
          <h2 id={`${id}-title`} className="mt-3 text-3xl font-semibold text-balance md:text-4xl">
            {title}
          </h2>
          {lede && <p className="mt-4 text-lg text-pretty text-muted-foreground">{lede}</p>}
        </div>
        <div className="mt-12">{children}</div>
      </div>
    </section>
  );
}
