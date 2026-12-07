import { SendIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { problemFor, type PrintSetup } from './hooks';
import { useSend } from './useSend';

/** The big "Print" button, with a word on what will happen. Sticks above the tab bar on phones. */
export function SendBar({ setup }: { setup: PrintSetup }) {
  const { send, ready } = useSend(setup);
  const { state, printer } = setup;
  const waiting = state.items.filter((it) => it.status === 'staged' || it.status === 'failed');
  const sendableItems = waiting.filter((it) => !problemFor(setup, it));
  const blocked = waiting.length - sendableItems.length;
  const sendable = sendableItems.length;
  const busy = state.items.filter((it) => it.status === 'queued' || it.status === 'sending').length;

  let note: string;
  if (!ready) note = setup.handle.status === 'ready' ? 'Choose a printer first' : 'Waiting for the server…';
  else if (!waiting.length) note = busy ? `Sending ${busy}…` : 'Add documents to print';
  else if (blocked) note = `${blocked} can't print on ${printer} as set up`;
  else note = `${sendable === 1 ? '1 document' : `${sendable} documents`} to ${printer}`;

  return (
    <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 md:static">
      <div className="paper flex items-center gap-3 p-3 shadow-lifted md:shadow-paper">
        <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground" aria-live="polite">
          {note}
        </p>
        <Button
          size="lg"
          disabled={!ready || !sendable}
          onClick={() => send(sendableItems.map((it) => it.doc.id))}
          className="shrink-0 px-4"
        >
          <SendIcon />
          {sendable > 1 ? `Print ${sendable}` : 'Print'}
        </Button>
      </div>
    </div>
  );
}
