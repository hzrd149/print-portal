import { useState } from 'react';
import { usePaperPresets } from '../paper-presets';
import { SLIP, paperError, type Paper } from '../paper.js';
import { mediaLabel, type PrintCapabilities } from '@print-portal/client/print-options';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from './kit';

/**
 * Paper for a job or a note: a named size, or custom dimensions with units
 * and named presets. Renders its fields straight into the parent's
 * `.paper-fields` grid.
 */
export function PaperPicker({
  caps,
  paper,
  onChange,
  optional = false,
}: {
  caps: PrintCapabilities;
  paper: Paper;
  onChange: (p: Paper) => void;
  optional?: boolean;
}) {
  const presets = usePaperPresets();
  const [name, setName] = useState('');
  const [saveError, setSaveError] = useState('');
  const [unit, setUnit] = useState('in');
  const scale = unit === 'in' ? 2540 : 100;
  const error = paperError(paper, caps);
  async function save() {
    if (!name.trim() || !paper.mediaSize || error || !presets.ready) return;
    try {
      await presets.save(name.trim(), paper.mediaSize);
      setName('');
      setSaveError('');
    } catch {
      setSaveError('Could not save this size.');
    }
  }
  const size = paper.mediaSize;
  return (
    <>
      <label>
        Paper{' '}
        <NativeSelect
          value={size ? 'custom' : (paper.media ?? '')}
          onChange={(e) => {
            const v = e.currentTarget.value;
            onChange(v === 'custom' ? { mediaSize: SLIP } : v ? { media: v } : {});
          }}
        >
          {optional && <option value="">Printer default</option>}
          {paper.media && !caps.media.supported.includes(paper.media) && (
            <option value={paper.media}>{mediaLabel(paper.media)}</option>
          )}
          {caps.media.supported.map((m) => (
            <option key={m} value={m}>
              {mediaLabel(m)}
            </option>
          ))}
          {!!(caps.mediaSizes?.length || size) && <option value="custom">Custom dimensions</option>}
        </NativeSelect>
      </label>
      {size && (
        <>
          <label>
            Units{' '}
            <NativeSelect value={unit} onChange={(e) => setUnit(e.currentTarget.value)}>
              <option>in</option>
              <option>mm</option>
            </NativeSelect>
          </label>
          {(['x', 'y'] as const).map((k) => (
            <label key={k}>
              {k === 'x' ? 'Width' : 'Height'} ({unit})
              <Input
                type="number"
                step="any"
                min="0"
                value={Number((size[k] / scale).toFixed(6)) || ''}
                onChange={(e) =>
                  onChange({ mediaSize: { ...size, [k]: Math.round(Number(e.currentTarget.value) * scale) } })
                }
              />
            </label>
          ))}
          <label>
            Size preset{' '}
            <NativeSelect
              value=""
              onChange={(e) => {
                const idx = Number(e.currentTarget.value);
                onChange({ mediaSize: idx < 0 ? SLIP : presets.list[idx].size });
              }}
            >
              <option disabled value="">
                Apply preset…
              </option>
              <option value="-1">3 × 8.5 in slip</option>
              {presets.list.map((preset, i) => (
                <option key={preset.name} value={i}>
                  {preset.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label>
            Preset name <Input maxLength={60} value={name} onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <Button
            variant="outline"
            className="self-end"
            disabled={!name.trim() || !!error || !presets.ready}
            onClick={() => void save()}
          >
            Save size
          </Button>
          {saveError && (
            <p role="alert" className="span text-xs text-destructive">
              {saveError}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="span text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
