import { describe, expect, test } from 'bun:test';
import { checkOptions, NO_CAPABILITIES, type PrintCapabilities } from '@print-portal/client/print-options';
import { A4_PAPER, LETTER_PAPER } from '../src/model.ts';
import {
  paperOption,
  parseRecent,
  planDuplex,
  planLetterJob,
  queueMargins,
  rememberServer,
  sizeProblem,
} from '../src/print-target.ts';

const choice = <T>(supported: T[], def: T | null = supported[0] ?? null) => ({ supported, default: def });

/** A typical office laser: duplex both edges, page ranges, Letter and A4. */
const duplexQueue: PrintCapabilities = {
  copies: 99,
  media: choice(['na_letter_8.5x11in', 'iso_a4_210x297mm']),
  mediaSizes: [],
  sides: choice(['one-sided', 'two-sided-long-edge', 'two-sided-short-edge']),
  color: choice(['monochrome', 'color']),
  orientation: choice([3, 4]),
  scaling: choice(['auto', 'fit', 'none']),
  numberUp: choice([1, 2, 4]),
  pageRanges: true,
  borderless: false,
  margins: { top: 423, bottom: 423, left: 423, right: 423 },
};

/** A simplex inkjet from an older server: no margins, no page ranges, no scaling control. */
const oldSimplexQueue: PrintCapabilities = {
  ...NO_CAPABILITIES,
  media: choice(['na_letter_8.5x11in', 'na_legal_8.5x14in']),
  sides: choice(['one-sided']),
  borderless: true,
};
delete (oldSimplexQueue as Partial<PrintCapabilities>).margins;
delete (oldSimplexQueue as Partial<PrintCapabilities>).mediaSizes;

describe('planDuplex', () => {
  test('uses the queue duplex on the matching edge', () => {
    expect(planDuplex(duplexQueue, 'long-edge')).toEqual({
      mode: 'duplex',
      sides: 'two-sided-long-edge',
      backRotation: 0,
    });
    expect(planDuplex(duplexQueue, 'short-edge')).toEqual({
      mode: 'duplex',
      sides: 'two-sided-short-edge',
      backRotation: 0,
    });
  });

  test('turns the back page half round on a queue with only the other edge', () => {
    const longOnly = { ...duplexQueue, sides: choice(['one-sided', 'two-sided-long-edge']) };
    expect(planDuplex(longOnly, 'short-edge')).toEqual({
      mode: 'duplex',
      sides: 'two-sided-long-edge',
      backRotation: 180,
    });
  });

  test('falls back to a manual flip without duplex', () => {
    expect(planDuplex(oldSimplexQueue, 'long-edge')).toEqual({ mode: 'manual' });
    expect(planDuplex(null, 'long-edge')).toEqual({ mode: 'manual' });
  });
});

describe('planLetterJob', () => {
  test('duplex: one job, actual size, explicit paper and sides', () => {
    const job = planLetterJob(duplexQueue, 'short-edge', { paper: LETTER_PAPER });
    expect(job.passes).toEqual([
      {
        pages: [1, 2],
        options: { media: 'na_letter_8.5x11in', scaling: 'none', numberUp: 1, sides: 'two-sided-short-edge' },
      },
    ]);
    expect(job.splitPages).toBe(false);
    expect(job.warnings).toEqual([]);
    // Every pass is something the server's own check accepts.
    for (const pass of job.passes) expect(() => checkOptions(pass.options, duplexQueue)).not.toThrow();
  });

  test('manual flip with page ranges: two one-sided passes on the same PDF', () => {
    const queue = { ...duplexQueue, sides: choice(['one-sided']) };
    const job = planLetterJob(queue, 'long-edge', { paper: A4_PAPER, copies: 3, color: 'color' });
    expect(job.plan).toEqual({ mode: 'manual' });
    expect(job.splitPages).toBe(false);
    expect(job.passes.map((p) => [p.pages, p.options.pages, p.options.sides])).toEqual([
      [[1], '1', 'one-sided'],
      [[2], '2', 'one-sided'],
    ]);
    expect(job.passes[0].options).toMatchObject({ media: 'iso_a4_210x297mm', copies: 3, color: 'color' });
    for (const pass of job.passes) expect(() => checkOptions(pass.options, queue)).not.toThrow();
  });

  test('older simplex server: split pages, warn about scaling, borderless only when asked', () => {
    const plain = planLetterJob(oldSimplexQueue, 'long-edge', { paper: LETTER_PAPER });
    expect(plain.splitPages).toBe(true);
    expect(plain.passes.map((p) => p.options)).toEqual([
      { media: 'na_letter_8.5x11in', sides: 'one-sided' },
      { media: 'na_letter_8.5x11in', sides: 'one-sided' },
    ]);
    expect(plain.warnings.join(' ')).toContain('actual size');
    const edge = planLetterJob(oldSimplexQueue, 'long-edge', { paper: LETTER_PAPER, borderless: true });
    expect(edge.passes[0].options.borderless).toBe(true);
    for (const pass of edge.passes) expect(() => checkOptions(pass.options, oldSimplexQueue)).not.toThrow();
  });

  test('borderless is refused with a warning when the queue cannot', () => {
    const job = planLetterJob(duplexQueue, 'long-edge', { paper: LETTER_PAPER, borderless: true });
    expect(job.passes[0].options.borderless).toBeUndefined();
    expect(job.warnings.join(' ')).toContain('borderless');
  });

  test('unknown capabilities: manual flip, nothing the queue might refuse', () => {
    const job = planLetterJob(null, 'short-edge', { paper: LETTER_PAPER, copies: 4, color: 'color' });
    expect(job.plan).toEqual({ mode: 'manual' });
    expect(job.splitPages).toBe(true);
    expect(job.passes.map((p) => p.options)).toEqual([{}, {}]);
    expect(job.warnings.length).toBeGreaterThan(0);
  });

  test('copies are capped by the queue and the protocol', () => {
    expect(planLetterJob(duplexQueue, 'long-edge', { paper: LETTER_PAPER, copies: 50 }).passes[0].options.copies).toBe(
      10,
    );
    const few = { ...duplexQueue, copies: 2 };
    expect(planLetterJob(few, 'long-edge', { paper: LETTER_PAPER, copies: 5 }).passes[0].options.copies).toBe(2);
  });
});

describe('paperOption', () => {
  test('matches the keyword, else a same-sized keyword, else custom dimensions', () => {
    expect(paperOption(duplexQueue, LETTER_PAPER)).toEqual({ media: 'na_letter_8.5x11in' });
    expect(paperOption(duplexQueue, { id: 'custom', width: 210, height: 297 })).toEqual({ media: 'iso_a4_210x297mm' });
    const ranged = {
      ...duplexQueue,
      media: choice<string>([]),
      mediaSizes: [{ x: [7600, 21600], y: [12700, 35600] }],
    } as PrintCapabilities;
    expect(paperOption(ranged, A4_PAPER)).toEqual({ mediaSize: { x: 21000, y: 29700 } });
    expect(paperOption(oldSimplexQueue, A4_PAPER)).toBeNull();
    const job = planLetterJob(oldSimplexQueue, 'long-edge', { paper: A4_PAPER });
    expect(job.warnings.join(' ')).toContain('paper size');
  });
});

describe('queueMargins', () => {
  test('converts to millimetres and reports unknown edges as null', () => {
    expect(queueMargins(duplexQueue)).toEqual({ top: 4.23, bottom: 4.23, left: 4.23, right: 4.23 });
    expect(queueMargins(oldSimplexQueue)).toEqual({ top: null, bottom: null, left: null, right: null });
    expect(queueMargins({ ...duplexQueue, margins: { top: 0, bottom: 1270, left: null, right: 300 } })).toEqual({
      top: 0,
      bottom: 12.7,
      left: null,
      right: 3,
    });
    expect(queueMargins(null).top).toBeNull();
  });
});

describe('sizeProblem', () => {
  test('small letters always go; large ones need an upload and a blob limit', () => {
    expect(sizeProblem(1000, 0, false)).toBe('');
    expect(sizeProblem(3 * 1048576, 50 * 1048576, false)).toContain('this shell');
    expect(sizeProblem(3 * 1048576, 0, true)).toContain('this print server');
    expect(sizeProblem(3 * 1048576, 50 * 1048576, true)).toBe('');
  });
});

describe('recent servers', () => {
  const hex = 'a'.repeat(64);
  const other = 'b'.repeat(64);

  test('remember moves a server to the front and keeps its printer', () => {
    let list = rememberServer([], hex, 1, 'office');
    list = rememberServer(list, other, 2);
    list = rememberServer(list, hex, 3);
    expect(list.map((r) => [r.pubkey, r.printer, r.used])).toEqual([
      [hex, 'office', 3],
      [other, undefined, 2],
    ]);
    expect(list[0].address.startsWith('nprofile1')).toBe(true);
  });

  test('parse drops damaged rows and duplicates', () => {
    const stored = JSON.stringify([
      { address: hex, used: 1, printer: 'p' },
      { address: hex, used: 2 },
      { address: 'nope', used: 3 },
      null,
      { address: other },
    ]);
    expect(parseRecent(stored).map((r) => r.pubkey)).toEqual([hex]);
    expect(parseRecent('{')).toEqual([]);
    expect(parseRecent(null)).toEqual([]);
  });
});
