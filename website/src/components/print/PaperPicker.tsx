import { usePresets } from '@/hooks/useLibrary';
import { useState } from 'react';
import { SLIP, STANDARD_PAPERS, paperError, type Paper } from '../../../../napplet/src/paper';
import { mediaLabel, type PrintCapabilities } from '../../../../napplet/src/print-options';

export function PaperPicker({
  caps,
  paper,
  onChange,
  optional,
}: {
  caps: PrintCapabilities | null;
  paper: Paper;
  onChange(p: Paper): void;
  optional?: string;
}) {
  const [unit, setUnit] = useState('in');
  const saved = usePresets().data?.filter((p) => p.options.mediaSize) ?? [];
  const scale = unit === 'in' ? 2540 : 100;
  const size = paper.mediaSize;
  const named = caps?.media.supported ?? STANDARD_PAPERS;
  const choices = paper.media && !named.includes(paper.media) ? [...named, paper.media] : named;
  const error = caps && paperError(paper, caps);
  return (
    <div className="grid min-w-0 gap-2 text-sm">
      <label>
        Paper
        <select
          className="block w-full rounded border p-1"
          value={size ? 'custom' : (paper.media ?? '')}
          onChange={(e) => {
            const v = e.target.value;
            onChange(v === 'custom' ? { mediaSize: SLIP } : v ? { media: v } : {});
          }}
        >
          {optional && <option value="">{optional}</option>}
          {choices.map((m) => (
            <option key={m} value={m}>
              {mediaLabel(m)}
            </option>
          ))}
          {(!!caps?.mediaSizes?.length || size || !caps) && <option value="custom">Custom dimensions</option>}
        </select>
      </label>
      {size && (
        <>
          <label>
            Units{' '}
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option>in</option>
              <option>mm</option>
            </select>
          </label>
          {(['x', 'y'] as const).map((k) => (
            <label key={k}>
              {k === 'x' ? 'Width' : 'Height'} ({unit}){' '}
              <input
                className="w-24 rounded border p-1"
                type="number"
                step="any"
                min="0"
                value={size[k] ? Number((size[k] / scale).toFixed(6)) : ''}
                onChange={(e) => onChange({ mediaSize: { ...size, [k]: Math.round(Number(e.target.value) * scale) } })}
              />
            </label>
          ))}
          <label>
            Size preset{' '}
            <select
              value=""
              onChange={(e) => {
                const chosen = saved.find((p) => p.id === e.target.value);
                onChange({ mediaSize: chosen?.options.mediaSize ?? SLIP });
              }}
            >
              <option disabled value="">
                Apply preset…
              </option>
              <option value="slip">3 × 8.5 in slip</option>
              {saved.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
