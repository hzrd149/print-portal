// QR codes as one path, so the SVG and the PDF draw the same squares. Each
// row's adjacent dark modules merge into one rectangle, which keeps the path
// short and leaves no hairline seams between modules in either renderer.
import qrcode from 'qrcode-generator';

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

/** Quiet zone around the code, in modules. Scanners want some; 2 is enough on paper. */
export const QR_QUIET = 2;

/**
 * The module matrix for `data` (UTF-8, byte mode), `true` for dark. The
 * library's own string conversion keeps only the low byte of each UTF-16
 * unit, so the text is encoded to UTF-8 first and passed one byte per char.
 */
export function qrMatrix(data: string, level: QrLevel = 'M'): boolean[][] {
  const bytes = new TextEncoder().encode(data);
  const qr = qrcode(0, level);
  qr.addData(String.fromCharCode(...bytes), 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

/**
 * The dark modules as path data in module units, offset by the quiet zone:
 * the code spans `size` x `size` units including it.
 */
export function qrPath(
  data: string,
  level: QrLevel = 'M',
  quiet = QR_QUIET,
): { d: string; size: number; modules: number } {
  const m = qrMatrix(data, level);
  const n = m.length;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!m[r]![c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && m[r]![c]) c++;
      d += `M${start + quiet} ${r + quiet}h${c - start}v1h${start - c}Z`;
    }
  }
  return { d, size: n + 2 * quiet, modules: n };
}
