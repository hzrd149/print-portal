// What a queue can do, as friendly chips: file types, paper, duplex, color and
// the rest of its CUPS capabilities, with the queue's defaults marked.
import type { ReactNode } from 'react';
import { CheckIcon, XIcon } from 'lucide-react';
import { formatOf } from '../../../../napplet/src/formats';
import {
  COLOR_LABELS,
  MAX_COPIES,
  ORIENTATION_LABELS,
  SCALING_LABELS,
  SIDES_LABELS,
  mediaLabel,
  type Choice,
  type PrintCapabilities,
} from '../../../../napplet/src/print-options';
import { cn } from '@/lib/utils';

const short = (label: string) => label.replace(/ \(.*\)$/, '');

function Chip({ children, isDefault }: { children: ReactNode; isDefault?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
        isDefault ? 'bg-primary/12 font-medium text-primary ring-1 ring-primary/30' : 'bg-muted text-foreground',
      )}
      title={isDefault ? 'Queue default' : undefined}
    >
      {children}
      {isDefault && <span className="sr-only"> (default)</span>}
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[7rem_1fr] sm:items-baseline">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap gap-1">{children}</dd>
    </div>
  );
}

function ChoiceRow<T>({ label, choice, name }: { label: string; choice: Choice<T>; name(value: T): string }) {
  if (!choice.supported.length) return null;
  return (
    <Row label={label}>
      {choice.supported.map((value) => (
        <Chip key={String(value)} isDefault={value === choice.default}>
          {name(value)}
        </Chip>
      ))}
    </Row>
  );
}

function Flag({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', on ? 'text-foreground' : 'text-muted-foreground')}>
      {on ? <CheckIcon className="size-3.5 text-success" aria-hidden /> : <XIcon className="size-3.5" aria-hidden />}
      {children}
      <span className="sr-only">{on ? ': yes' : ': no'}</span>
    </span>
  );
}

export function Capabilities({ formats, caps }: { formats?: string[]; caps?: PrintCapabilities | null }) {
  return (
    <dl className="flex flex-col gap-2.5">
      <Row label="File types">
        {(formats?.length ? formats : ['application/pdf']).map((mime) => (
          <Chip key={mime}>{formatOf(mime)?.label ?? mime}</Chip>
        ))}
      </Row>
      {caps === null && (
        <p className="text-xs text-muted-foreground">
          CUPS could not describe this queue right now; it prints with its defaults.
        </p>
      )}
      {caps && (
        <>
          <ChoiceRow label="Paper" choice={caps.media} name={(m) => short(mediaLabel(m))} />
          <ChoiceRow label="Sides" choice={caps.sides} name={(s) => short(SIDES_LABELS[s] ?? s)} />
          <ChoiceRow label="Color" choice={caps.color} name={(c) => COLOR_LABELS[c] ?? c} />
          <ChoiceRow label="Orientation" choice={caps.orientation} name={(o) => ORIENTATION_LABELS[o] ?? String(o)} />
          <ChoiceRow label="Scaling" choice={caps.scaling} name={(s) => SCALING_LABELS[s] ?? s} />
          <ChoiceRow label="Per sheet" choice={caps.numberUp} name={(n) => `${n} up`} />
          <Row label="Extras">
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <Flag on={Math.min(caps.copies, MAX_COPIES) > 1}>Up to {Math.min(caps.copies, MAX_COPIES)} copies</Flag>
              <Flag on={caps.pageRanges}>Page ranges</Flag>
              <Flag on={caps.borderless}>Borderless</Flag>
            </span>
          </Row>
        </>
      )}
    </dl>
  );
}
