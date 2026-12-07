import { useState } from 'react';
import { CopyIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from './kit';

export interface ShareField {
  id: string;
  label: string;
  value: string;
}

/**
 * Share the connected server: the NAP-INTENT convention URI and a public
 * Kehto Paja link that opens this napplet on it. Each field is read-only
 * text the user can select; Copy tries the clipboard and otherwise selects
 * the text for a manual copy.
 */
export function ShareDialog({
  fields,
  onClose,
  title = 'Share print server',
  note = 'Anyone with the link can open the napplet on this server; only allowlisted accounts can print.',
}: {
  fields: ShareField[];
  onClose: () => void;
  title?: string;
  note?: string;
}) {
  const [status, setStatus] = useState('');
  function select(id: string) {
    const area = document.getElementById(id) as HTMLTextAreaElement | null;
    area?.focus();
    area?.select();
  }
  async function copy(field: ShareField) {
    select(field.id);
    try {
      await navigator.clipboard.writeText(field.value);
      setStatus(`Copied the ${field.label.toLowerCase()}.`);
    } catch {
      setStatus('The host blocked the clipboard. The text is selected; press Ctrl+C to copy it.');
    }
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="gap-4 p-4 sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {fields.map((field) => (
          <div key={field.id} className="grid min-w-0 gap-1.5">
            <Label htmlFor={field.id}>{field.label}</Label>
            <Textarea
              id={field.id}
              readOnly
              rows={3}
              value={field.value}
              className="field-sizing-fixed min-h-0 resize-none font-mono text-xs break-all md:text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div>
              <Button variant="outline" onClick={() => void copy(field)}>
                <CopyIcon aria-hidden />
                Copy
              </Button>
            </div>
          </div>
        ))}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {status || note}
        </p>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} className="min-w-20">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
