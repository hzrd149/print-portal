import { BookmarkIcon, BookmarkPlusIcon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { describeOptions, type PrintOptions } from '../../../../napplet/src/print-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { usePresets } from '@/hooks/useLibrary';
import { library, type Preset } from '@/lib/library';
import { setOption } from '@/lib/print/options';

export interface PresetMenuProps {
  /** The batch settings, saved as a preset. */
  current: PrintOptions;
  onApply(preset: Preset): void;
  disabled?: boolean;
}

/** Saved option presets: apply one, save the current settings, or delete one. */
export function PresetMenu({ current, onApply, disabled }: PresetMenuProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const { data: presets = [] } = usePresets();

  const save = async () => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    const existing = presets.find((p) => p.name.toLowerCase() === clean.toLowerCase());
    try {
      await library.savePreset({
        id: existing?.id ?? crypto.randomUUID(),
        name: clean,
        options: setOption(current, 'pages', undefined),
        created: Date.now(),
      });
      setName('');
      toast.success(existing ? `Updated “${clean}”` : `Saved “${clean}”`);
    } catch {
      toast.error("Couldn't save the preset in this browser");
    }
  };

  const remove = async (preset: Preset) => {
    await library.deletePreset(preset.id).catch(() => toast.error("Couldn't delete the preset"));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" size="sm" disabled={disabled} />}>
        <BookmarkIcon />
        Presets
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3">
        <div className="flex flex-col gap-1">
          <p className="font-heading text-base font-semibold">Presets</p>
          <p className="text-xs text-muted-foreground">Saved settings, kept in this browser.</p>
        </div>
        {presets.length ? (
          <ul className="-mx-1 flex max-h-60 flex-col gap-0.5 overflow-y-auto" aria-label="Saved presets">
            {presets.map((preset) => (
              <li key={preset.id} className="flex items-center gap-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => {
                    onApply(preset);
                    setOpen(false);
                  }}
                >
                  <span className="truncate font-medium">{preset.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {describeOptions(preset.options) || 'Printer defaults'}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete preset ${preset.name}`}
                  onClick={() => void remove(preset)}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            No presets yet. Set things up the way you like, then save them here.
          </p>
        )}
        <Separator />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>Save the current settings</Label>
          <div className="flex gap-1.5">
            <Input
              id={id}
              value={name}
              maxLength={60}
              placeholder="e.g. Duplex, black and white"
              onChange={(e) => setName(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void save();
                }
              }}
            />
            <Button onClick={() => void save()} disabled={!name.trim()} aria-label="Save preset">
              <BookmarkPlusIcon />
            </Button>
          </div>
          {describeOptions(current) && <p className="text-xs text-muted-foreground">{describeOptions(current)}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
