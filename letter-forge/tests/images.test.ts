import { expect, test } from 'bun:test';
import { imageSize } from '../src/images.ts';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [n >>> 8, n & 255];

test('PNG and GIF sizes come from the header', () => {
  expect(imageSize(bytes([0x89], 'PNG\r\n\x1a\n', be32(13), 'IHDR', be32(40000), be32(30000)))).toEqual({
    width: 40000,
    height: 30000,
  });
  expect(imageSize(bytes('GIF89a', [0x20, 0x03, 0x58, 0x02]))).toEqual({ width: 800, height: 600 });
});

test('WebP sizes (VP8X)', () => {
  const w = 5000 - 1;
  const h = 3000 - 1;
  const b = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], [w & 255, (w >> 8) & 255, w >> 16], [h & 255, (h >> 8) & 255, h >> 16]);
  expect(imageSize(b)).toEqual({ width: 5000, height: 3000 });
});

/** A JPEG with an optional EXIF orientation, then a SOF0 for `width` × `height`. */
function jpeg(width: number, height: number, orientation?: number) {
  const parts: (number[] | string)[] = [[0xff, 0xd8]];
  if (orientation) {
    // TIFF (big-endian): header, IFD at 8 with one entry (0x0112, SHORT, 1, value).
    const tiff = ['MM', [0, 42], be32(8), be16(1), be16(0x0112), be16(3), be32(1), be16(orientation), [0, 0], be32(0)];
    const body = bytes('Exif\0\0', ...tiff);
    parts.push([0xff, 0xe1], be16(body.length + 2), Array.from(body));
  }
  parts.push([0xff, 0xc0], be16(17), [8], be16(height), be16(width), [3], Array(9).fill(0));
  return bytes(...parts);
}

test('JPEG sizes, with the EXIF orientation applied', () => {
  expect(imageSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000 });
  expect(imageSize(jpeg(4000, 3000, 1))).toEqual({ width: 4000, height: 3000 });
  expect(imageSize(jpeg(4000, 3000, 6))).toEqual({ width: 3000, height: 4000 });
});

test('unknown or truncated data has no size', () => {
  expect(imageSize(bytes('hello world, not a picture'))).toBeNull();
  expect(imageSize(bytes([0xff, 0xd8, 0xff]))).toBeNull();
});
