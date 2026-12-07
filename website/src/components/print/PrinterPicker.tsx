import { PrinterIcon } from 'lucide-react';
import { useId } from 'react';
import { describe as describeFormats } from '../../../../napplet/src/formats';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fitNote } from '@/lib/print/format';
import type { TrayItem } from '@/lib/print/tray';

export interface PrinterPickerProps {
  printers: string[];
  printer?: string;
  /** Formats per queue, from `printers_list`. */
  formats: Record<string, string[]>;
  /** Documents waiting to print, to say which queues take them. */
  items: TrayItem[];
  onChange(printer: string): void;
  disabled?: boolean;
}

/** Choose a queue among the ones this account may print on. */
export function PrinterPicker({ printers, printer, formats, items, onChange, disabled }: PrinterPickerProps) {
  const id = useId();
  const waiting = items.filter((it) => it.status !== 'done');
  const itemsList = printers.map((p) => ({ value: p, label: p }));
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Printer</Label>
      <Select
        items={itemsList}
        value={printer ?? null}
        onValueChange={(v) => v && onChange(String(v))}
        disabled={disabled || printers.length < 2}
      >
        <SelectTrigger id={id} className="h-auto min-h-10 w-full py-1.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-cyan/15 text-primary">
            <PrinterIcon className="size-4" aria-hidden />
          </span>
          <SelectValue className="font-medium" />
        </SelectTrigger>
        <SelectContent>
          {printers.map((p) => {
            const note = fitNote(formats[p], waiting);
            return (
              <SelectItem key={p} value={p}>
                <span className="flex flex-col">
                  <span>{p}</span>
                  {note && <span className="text-xs text-muted-foreground">{note}</span>}
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {printer && formats[printer] && (
        <p className="text-xs text-muted-foreground">Prints {describeFormats(formats[printer])}.</p>
      )}
    </div>
  );
}
