import { EyeIcon, RotateCcwIcon } from 'lucide-react';
import type { PrintCapabilities, PrintOptions } from '../../../../napplet/src/print-options';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { TrayItem } from '@/lib/print/tray';
import { OptionsForm } from './OptionsForm';

export interface DocSettingsDialogProps {
  item?: TrayItem;
  caps: PrintCapabilities | null;
  batch: PrintOptions;
  onChange(overrides: PrintOptions): void;
  onPreview(): void;
  onClose(): void;
}

/** Settings for one document, on top of the batch settings. */
export function DocSettingsDialog({ item, caps, batch, onChange, onPreview, onClose }: DocSettingsDialogProps) {
  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {item && (
          <>
            <DialogHeader>
              <DialogTitle className="pr-8 break-all">{item.doc.name}</DialogTitle>
              <DialogDescription>
                Settings for this document only. Anything left on “Same as batch” follows the batch settings.
              </DialogDescription>
            </DialogHeader>
            {caps ? (
              <OptionsForm caps={caps} value={item.overrides} inherit={batch} onChange={onChange} />
            ) : (
              <p className="text-sm text-muted-foreground">
                The printer didn't describe its settings just now, so this document prints with its defaults.
              </p>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              <Button variant="ghost" onClick={() => onChange({})} disabled={!Object.keys(item.overrides).length}>
                <RotateCcwIcon />
                Use batch settings
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={onPreview}>
                  <EyeIcon />
                  Preview
                </Button>
                <Button onClick={onClose}>Done</Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
