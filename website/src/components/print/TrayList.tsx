import { BrushCleaningIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { closePdf } from '@/lib/print/pdf';
import { tray } from '@/lib/print/store';
import { problemFor, type PrintSetup } from './hooks';
import { TrayCard } from './TrayCard';
import { useSend } from './useSend';

export interface TrayListProps {
  setup: PrintSetup;
  onPreview(id: string): void;
  onSettings(id: string): void;
}

/** The staged documents, newest last, with their status. */
export function TrayList({ setup, onPreview, onSettings }: TrayListProps) {
  const { send } = useSend(setup);
  const { items } = setup.state;
  const done = items.filter((it) => it.status === 'done').length;
  const removable = items.filter((it) => it.status !== 'queued' && it.status !== 'sending').length;

  return (
    <section aria-labelledby="tray-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tray-heading" className="text-lg font-semibold">
          The tray <span className="text-sm font-normal text-muted-foreground">({items.length})</span>
        </h2>
        <div className="flex gap-1">
          {done > 0 && (
            <Button variant="ghost" size="sm" onClick={() => tray.clearDone()}>
              Clear sent
            </Button>
          )}
          {removable > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                for (const it of items) if (it.status !== 'queued' && it.status !== 'sending') closePdf(it.doc.id);
                tray.clear();
              }}
            >
              <BrushCleaningIcon />
              Clear tray
            </Button>
          )}
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <TrayCard
            key={item.doc.id}
            item={item}
            problem={problemFor(setup, item)}
            onPreview={() => onPreview(item.doc.id)}
            onSettings={() => onSettings(item.doc.id)}
            onRemove={() => {
              closePdf(item.doc.id);
              tray.remove(item.doc.id);
            }}
            onRetry={() => send([item.doc.id])}
            onCancel={() => tray.cancel(item.doc.id)}
          />
        ))}
      </ul>
    </section>
  );
}
