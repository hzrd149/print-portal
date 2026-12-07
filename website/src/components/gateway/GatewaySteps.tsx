import type { ReactNode } from 'react';
import { CodeBlock } from '@/components/landing/CodeBlock';
import { cn } from '@/lib/utils';
import { bodyParts, GATEWAY_STEPS, type GatewayStepId } from './steps';

/** A step body with operator-portal labels in bold and commands in code. */
export function StepText({ body }: { body: string }) {
  return (
    <>
      {bodyParts(body).map(({ text, kind }, i) =>
        kind === 'label' ? (
          <strong key={i} className="font-semibold text-foreground">
            {text}
          </strong>
        ) : kind === 'code' ? (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[13px] text-foreground">
            {text}
          </code>
        ) : (
          text
        ),
      )}
    </>
  );
}

/** The numbered gateway setup, with extra content (a server address, say) after any step. */
export function GatewaySteps({
  extra,
  className,
  heading: Heading = 'h3',
}: {
  extra?: Partial<Record<GatewayStepId, ReactNode>>;
  className?: string;
  heading?: 'h3' | 'h4';
}) {
  return (
    <ol aria-label="Gateway setup" className={cn('flex min-w-0 flex-col gap-5', className)}>
      {GATEWAY_STEPS.map((step, i) => (
        <li key={step.id} className="flex min-w-0 gap-3 sm:gap-4">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-heading text-sm font-semibold text-primary-foreground"
          >
            {i + 1}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
            <Heading className="font-heading text-base font-semibold">{step.title}</Heading>
            <p className="text-sm leading-relaxed text-muted-foreground">
              <StepText body={step.body} />
            </p>
            {extra?.[step.id]}
            {step.code && <CodeBlock label={step.code.label} code={step.code.code} />}
          </div>
        </li>
      ))}
    </ol>
  );
}
