import { describe, expect, test } from 'bun:test';
import {
  apply,
  ART,
  artFit,
  boxMatrix,
  mul,
  parsePath,
  PATTERNS,
  patternPaths,
  perforatedPath,
  rotate,
  shapePath,
  type Seg,
} from '../src/art.ts';

function bounds(segs: Seg[]) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of segs) {
    if (s.c === 'Z') continue;
    xs.push(s.x);
    ys.push(s.y);
    if (s.c === 'C') (xs.push(s.x1, s.x2), ys.push(s.y1, s.y2));
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe('path parsing', () => {
  test('normalizes relative, shorthand, quadratic and arc commands', () => {
    const segs = parsePath('m10 10 h5 v5 l-5 0 z M0 0 Q10 0 10 10 T20 20 C1 2 3 4 5 6 S7 8 9 10 A5 5 0 0 1 19 10');
    expect(segs.every((s) => 'MLCZ'.includes(s.c))).toBe(true);
    expect(segs.slice(0, 5)).toEqual([
      { c: 'M', x: 10, y: 10 },
      { c: 'L', x: 15, y: 10 },
      { c: 'L', x: 15, y: 15 },
      { c: 'L', x: 10, y: 15 },
      { c: 'Z' },
    ]);
    const last = segs[segs.length - 1]!;
    expect(last).toMatchObject({ c: 'C', x: 19, y: 10 });
  });

  test('a half-circle arc stays on its circle', () => {
    const segs = parsePath('M0 0A10 10 0 0 1 20 0');
    for (const s of segs) if (s.c === 'C') expect(Math.hypot(s.x - 10, s.y)).toBeCloseTo(10, 6);
    // Sweep 1 with y down goes through the top (negative y).
    expect(bounds(segs).minY).toBeLessThan(-9);
  });

  test('rejects bad path data', () => {
    expect(() => parsePath('M0 0 L1')).toThrow();
    expect(() => parsePath('L0 0')).toThrow();
    expect(() => parsePath('M0 0 X1 1')).toThrow();
    expect(() => parsePath('M0 0 A1 1 0 2 0 1 1')).toThrow();
  });
});

describe('art', () => {
  test('has at least ten pieces with unique ids', () => {
    expect(ART.length).toBeGreaterThanOrEqual(10);
    expect(new Set(ART.map((a) => a.id)).size).toBe(ART.length);
    for (const id of [
      'wax-seal',
      'heart',
      'flower-sprig',
      'star-burst',
      'leaf',
      'feather',
      'corner-flourish',
      'divider-swirl',
      'ribbon',
      'airmail-stripes',
    ]) {
      expect(ART.some((a) => a.id === id)).toBe(true);
    }
  });

  for (const art of ART) {
    test(`${art.id}: every part is valid path data inside its box`, () => {
      expect(art.parts.length).toBeGreaterThan(0);
      for (const part of art.parts) {
        const segs = parsePath(part.d);
        expect(segs[0]!.c).toBe('M');
        const b = bounds(segs);
        const slack = (part.stroke ?? 0) + 2;
        expect(b.minX).toBeGreaterThanOrEqual(-slack);
        expect(b.minY).toBeGreaterThanOrEqual(-slack);
        expect(b.maxX).toBeLessThanOrEqual(art.width + slack);
        expect(b.maxY).toBeLessThanOrEqual(art.height + slack);
      }
    });
  }

  test('fits art inside a box, centred with its aspect kept', () => {
    const m = artFit({ width: 200, height: 40 }, 50, 50);
    expect(m).toEqual([0.25, 0, 0, 0.25, 0, 20]);
  });
});

describe('patterns', () => {
  test('cover textures and borders', () => {
    for (const id of ['dots', 'stripes', 'airmail-border', 'scallop-border', 'grid', 'diamonds', 'floral']) {
      expect(PATTERNS.some((p) => p.id === id)).toBe(true);
    }
  });

  for (const pattern of PATTERNS) {
    test(`${pattern.id}: tiles parse and the expansion stays near the box`, () => {
      for (const part of pattern.parts) parsePath(part.d);
      const { parts, clip } = patternPaths(pattern, 60, 40, 7);
      parsePath(clip.d);
      expect(clip.evenOdd).toBe(pattern.kind === 'frame');
      for (const part of parts) {
        const b = bounds(parsePath(part.d));
        expect(b.minX).toBeGreaterThan(-2);
        expect(b.minY).toBeGreaterThan(-2);
        expect(b.maxX).toBeLessThan(60 + 7 + 2);
        expect(b.maxY).toBeLessThan(40 + 7 + 2);
      }
    });
  }

  test('edge tiles keep their outer side on the box edge', () => {
    const scallop = PATTERNS.find((p) => p.id === 'scallop-border')!;
    const { parts } = patternPaths(scallop, 60, 40, 6);
    const b = bounds(parsePath(parts[0]!.d));
    expect(b.minX).toBeCloseTo(0, 6);
    expect(b.minY).toBeCloseTo(0, 6);
    expect(b.maxX).toBeCloseTo(60, 6);
    expect(b.maxY).toBeCloseTo(40, 6);
  });

  test('a tiny scale is capped', () => {
    const dots = PATTERNS.find((p) => p.id === 'dots')!;
    const { parts } = patternPaths(dots, 200, 280, 0.1);
    expect(parts[0]!.d.split('M').length - 1).toBeLessThanOrEqual(4000 + 200);
  });
});

describe('shapes and geometry', () => {
  for (const shape of ['rect', 'ellipse', 'line', 'heart', 'star'] as const) {
    test(`${shape} fills its box`, () => {
      const b = bounds(parsePath(shapePath(shape, 40, 20, 3)));
      expect(b.minX).toBeCloseTo(0, 1);
      expect(b.maxX).toBeCloseTo(40, 1);
      if (shape !== 'line') {
        expect(b.minY).toBeCloseTo(0, 1);
        expect(b.maxY).toBeCloseTo(20, 1);
      }
    });
  }

  test('perforated stamp outline parses and stays inside', () => {
    const b = bounds(parsePath(perforatedPath(20, 24, 0.8)));
    expect(b.minX).toBeCloseTo(0);
    expect(b.maxY).toBeCloseTo(24);
  });

  test('box matrices rotate about the box centre', () => {
    const m = boxMatrix({ x: 10, y: 20, width: 40, height: 20, rotation: 90 });
    const [cx, cy] = apply(m, 20, 10);
    expect(cx).toBeCloseTo(30);
    expect(cy).toBeCloseTo(30);
    // The local top-left corner swings to the right of the centre (clockwise, y down).
    const [x, y] = apply(m, 0, 0);
    expect(x).toBeCloseTo(40);
    expect(y).toBeCloseTo(10);
    expect(mul(rotate(90), rotate(-90)).map((n) => Math.round(n * 1e9) / 1e9 + 0)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});
