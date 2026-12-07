import { describe, expect, test } from 'vitest';
import { parseDroppedSpec } from './Canvas.tsx';

describe('parseDroppedSpec', () => {
  test('accepts the palette’s own specs', () => {
    const specs = [
      { kind: 'text' },
      { kind: 'text', text: 'Ana', style: { font: 'fredoka', size: 14 } },
      { kind: 'address', role: 'recipient' },
      { kind: 'address', role: 'return', lines: ['Me'] },
      { kind: 'stamp' },
      { kind: 'art', art: 'seal-heart' },
      { kind: 'shape', shape: 'heart' },
      { kind: 'pattern', pattern: 'dots', color: '#c9b79c' },
      { kind: 'qr', data: 'https://print-portal.ink/' },
    ];
    for (const spec of specs) expect(parseDroppedSpec(JSON.stringify(spec))).toEqual(spec);
  });

  test('refuses anything carrying an asset, unknown kinds and bad fields', () => {
    const asset = { id: '../../x', mime: 'text/html', data: 'AAAA', width: 1, height: 1 };
    for (const spec of [
      { kind: 'image', asset },
      { kind: 'stamp', asset },
      { kind: 'text', asset },
      { kind: 'script' },
      { kind: 'shape', shape: 'blob' },
      { kind: 'art', art: 'seal', color: 'red' },
      { kind: 'text', style: { font: 'user:../x' } },
      { kind: 'text', style: { size: Infinity } },
      { kind: 'address', role: 'boss' },
      { kind: 'qr', data: 5 },
      [],
      null,
    ])
      expect(parseDroppedSpec(JSON.stringify(spec))).toBeNull();
    expect(parseDroppedSpec('{not json')).toBeNull();
  });

  test('drops unknown fields', () => {
    expect(parseDroppedSpec(JSON.stringify({ kind: 'stamp', label: 'x', extra: 1 }))).toEqual({ kind: 'stamp' });
  });
});
