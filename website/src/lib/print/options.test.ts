import { describe, expect, it } from 'vitest';
import { NO_CAPABILITIES, type PrintCapabilities } from '../../../../napplet/src/print-options';
import { diffOptions, fitOptions, mergeOptions, notePaper, setOption } from './options';

const caps: PrintCapabilities = {
  ...NO_CAPABILITIES,
  copies: 5,
  media: { supported: ['iso_a4_210x297mm', 'na_letter_8.5x11in'], default: 'iso_a4_210x297mm' },
  sides: { supported: ['one-sided', 'two-sided-long-edge'], default: 'one-sided' },
  color: { supported: ['monochrome'], default: 'monochrome' },
  numberUp: { supported: [1, 2, 4], default: 1 },
  pageRanges: true,
};

describe('presets and per-document options', () => {
  it('applies a preset, preserving the requested paper and fitting other settings', () => {
    const preset = {
      copies: 8,
      media: 'na_legal_8.5x14in',
      sides: 'two-sided-long-edge',
      color: 'color',
      numberUp: 4,
      pages: '1-2',
      borderless: true,
    };
    expect(fitOptions(preset, caps)).toEqual({
      media: preset.media,
      copies: 5,
      sides: 'two-sided-long-edge',
      numberUp: 4,
      pages: '1-2',
    });
    expect(fitOptions(preset, null)).toEqual({});
    expect(fitOptions({ pages: '3' }, { ...caps, pageRanges: false })).toEqual({});
  });

  it('keeps borderless only with a known paper size', () => {
    expect(fitOptions({ borderless: true }, { ...caps, borderless: true })).toEqual({ borderless: true });
    expect(
      fitOptions({ borderless: true }, { ...caps, borderless: true, media: { supported: [], default: null } }),
    ).toEqual({});
  });

  it('layers per-document overrides on the batch', () => {
    const batch = { copies: 2, sides: 'one-sided' };
    expect(mergeOptions(batch, { sides: 'two-sided-long-edge', pages: '1' })).toEqual({
      copies: 2,
      sides: 'two-sided-long-edge',
      pages: '1',
    });
    expect(diffOptions(batch, { copies: 2, sides: 'two-sided-long-edge' })).toEqual({ sides: 'two-sided-long-edge' });
    expect(setOption(batch, 'copies', undefined)).toEqual({ sides: 'one-sided' });
  });

  it('picks the note paper from the media', () => {
    expect(notePaper('na_letter_8.5x11in')).toBe('letter');
    expect(notePaper('iso_a4_210x297mm')).toBe('a4');
  });
});
