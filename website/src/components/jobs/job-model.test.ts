import { describe, expect, it } from 'vitest';
import type { JobRecord } from '@/lib/library';
import type { Job } from '../../../../napplet/src/protocol';
import {
  filterJobs,
  jobRef,
  jobTimeline,
  JobTracker,
  mergeJobs,
  parseJobRef,
  readFilters,
  statusGroup,
  writeFilters,
} from './job-model';
import { breakdown, bucketDays } from './usage';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const job = (id: string, created: number, extra: Partial<Job> = {}): Job => ({
  id,
  owner: 'u',
  printer: 'office',
  status: 'completed',
  created,
  options: '{}',
  ...extra,
});
const record = (server: string, id: string, name: string): JobRecord => ({
  server,
  user: 'u',
  job: id,
  name,
  size: 1234,
  format: 'application/pdf',
  printer: 'office',
  options: {},
  created: 0,
  kept: false,
});

describe('mergeJobs', () => {
  it('merges servers newest first, names jobs from the library and falls back to the id', () => {
    const rows = mergeJobs(
      [
        { server: A, serverName: 'Home', jobs: [job('11111111-2222', 30), job('33333333-4444', 10)] },
        { server: B, serverName: 'Office', jobs: [job('55555555-6666', 20, { options: '{"copies":2}' })] },
      ],
      [record(A, '33333333-4444', 'taxes.pdf'), record(B, '33333333-4444', 'wrong server.pdf')],
    );
    expect(rows.map((r) => [r.serverName, r.name])).toEqual([
      ['Home', 'Job 11111111'],
      ['Office', 'Job 55555555'],
      ['Home', 'taxes.pdf'],
    ]);
    expect(rows[1].optionsText).toBe('2 copies');
    expect(rows[2].record?.size).toBe(1234);
    expect(rows[2].key).toBe(jobRef(A, '33333333-4444'));
  });

  it('drops duplicates when pages overlap', () => {
    const rows = mergeJobs([
      { server: A, serverName: 'Home', jobs: [job('x', 2, { status: 'printing' })] },
      { server: A, serverName: 'Home', jobs: [job('x', 2, { status: 'completed' })] },
    ]);
    expect(rows).toHaveLength(1);
  });
});

describe('filters', () => {
  const rows = mergeJobs(
    [
      {
        server: A,
        serverName: 'Home',
        jobs: [
          job('j1', new Date(2026, 11, 1, 9).getTime(), { status: 'printing' }),
          job('j2', new Date(2026, 11, 2, 23).getTime(), { status: 'failed', printer: 'lab' }),
        ],
      },
      {
        server: B,
        serverName: 'Office',
        jobs: [job('j3', new Date(2026, 11, 3, 0, 30).getTime(), { status: 'cancelled' })],
      },
    ],
    [record(A, 'j1', 'Holiday Card.pdf')],
  );
  const ids = (f: Partial<ReturnType<typeof readFilters>>) => filterJobs(rows, { q: '', ...f }).map((r) => r.job.id);

  it('searches filenames, printers and ids, case-insensitively', () => {
    expect(ids({ q: 'holiday' })).toEqual(['j1']);
    expect(ids({ q: 'LAB' })).toEqual(['j2']);
    expect(ids({ q: 'j3' })).toEqual(['j3']);
  });

  it('filters by status group, printer, server and an inclusive date range', () => {
    expect(ids({ status: 'active' })).toEqual(['j1']);
    expect(ids({ status: 'failed' })).toEqual(['j2']);
    expect(ids({ status: 'cancelled' })).toEqual(['j3']);
    expect(ids({ printer: 'office' })).toEqual(['j3', 'j1']);
    expect(ids({ server: B })).toEqual(['j3']);
    expect(ids({ from: '2026-12-02', to: '2026-12-02' })).toEqual(['j2']);
    expect(ids({ from: '2026-12-02' })).toEqual(['j3', 'j2']);
  });

  it('round-trips through search params and keeps unrelated ones', () => {
    const params = writeFilters(new URLSearchParams('job=x'), { q: 'tax', status: 'done', from: '2026-01-02' });
    expect(params.get('job')).toBe('x');
    expect(readFilters(params)).toEqual({
      q: 'tax',
      status: 'done',
      from: '2026-01-02',
      printer: undefined,
      server: undefined,
      to: undefined,
    });
    const cleared = writeFilters(params, { q: '', status: undefined });
    expect(cleared.toString()).toBe('job=x&from=2026-01-02');
    expect(readFilters(new URLSearchParams('status=bogus&from=yesterday')).status).toBeUndefined();
  });

  it('groups statuses', () => {
    expect(['unknown', 'queued', 'held', 'cancellation requested'].map(statusGroup)).toEqual(Array(4).fill('active'));
    expect(statusGroup('rejected')).toBe('failed');
  });

  it('parses job refs', () => {
    expect(parseJobRef(`${A}:some-id`)).toEqual({ server: A, id: 'some-id' });
    expect(parseJobRef('nope')).toBeUndefined();
  });
});

describe('jobTimeline', () => {
  const states = (status: string) => jobTimeline({ status, created: 1 }).map((s) => `${s.label}:${s.state}`);

  it('walks from upload to printed', () => {
    expect(states('queued')).toEqual(['Uploaded:done', 'Queued:current', 'Printing:upcoming', 'Printed:upcoming']);
    expect(states('printing')).toEqual(['Uploaded:done', 'Queued:done', 'Printing:current', 'Printed:upcoming']);
    expect(states('completed')).toEqual(['Uploaded:done', 'Queued:done', 'Printing:done', 'Printed:done']);
  });

  it('ends in failed, cancelled or rejected', () => {
    expect(states('failed').at(-1)).toBe('Failed:error');
    expect(states('cancelled').at(-1)).toBe('Cancelled:skipped');
    expect(states('rejected')).toEqual(['Uploaded:done', 'Queued:error', 'Printing:skipped', 'Rejected:error']);
    expect(states('cancellation requested').at(-1)).toBe('Cancelling:current');
  });

  it('explains waits and keeps the upload time', () => {
    const steps = jobTimeline({ status: 'unknown', created: 42 });
    expect(steps[0].at).toBe(42);
    expect(steps[1].note).toMatch(/confirm/);
  });
});

describe('JobTracker', () => {
  it('reports a job once, only after seeing it unfinished', () => {
    const t = new JobTracker();
    expect(t.observe(A, job('old', 1, { status: 'completed' }))).toBeUndefined();
    expect(t.observe(A, job('new', 1, { status: 'queued' }))).toBeUndefined();
    expect(t.active()).toEqual([jobRef(A, 'new')]);
    expect(t.observe(A, job('new', 1, { status: 'printing' }))).toBeUndefined();
    expect(t.observe(A, job('new', 1, { status: 'completed' }))?.job.id).toBe('new');
    expect(t.observe(A, job('new', 1, { status: 'completed' }))).toBeUndefined();
    expect(t.active()).toEqual([]);
  });
});

describe('usage helpers', () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      day: new Date(Date.UTC(2026, 0, 1) + i * 86400_000).toISOString().slice(0, 10),
      jobs: 1,
      copies: 2,
    }));

  it('buckets days, weeks and months', () => {
    expect(bucketDays(days(7))).toHaveLength(7);
    const weeks = bucketDays(days(90));
    expect(weeks).toHaveLength(13);
    expect(weeks.at(-1)).toMatchObject({ jobs: 7, copies: 14 });
    expect(weeks[0].jobs).toBe(6);
    expect(weeks.at(-1)?.title).toMatch(/^Week of /);
    // The first run is 6 days, and says so.
    expect(weeks[0].title).not.toMatch(/Week of/);
    expect(weeks[0].title).toMatch(/\(6 days\)/);
    const months = bucketDays(days(365));
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ start: '2026-01-01', jobs: 31 });
    expect(months[0].title).not.toMatch(/only/);
  });

  it('labels a year that spans 13 months with the year, and partial months as such', () => {
    // 2025-12-08 to 2026-12-07: December twice.
    const year = Array.from({ length: 365 }, (_, i) => ({
      day: new Date(Date.UTC(2025, 11, 8) + i * 86400_000).toISOString().slice(0, 10),
      jobs: 1,
      copies: 1,
    }));
    const months = bucketDays(year);
    expect(months).toHaveLength(13);
    expect(new Set(months.map((m) => m.label)).size).toBe(13);
    expect(months[0]).toMatchObject({ start: '2025-12-08', jobs: 24 });
    expect(months[0].title).toMatch(/only$/);
    expect(months.at(-1)?.title).toMatch(/only$/);
    expect(months[1].title).not.toMatch(/only/);
  });

  it('sorts breakdowns and drops zeros', () => {
    expect(breakdown({ a: 1, b: 3, c: 0 })).toEqual([
      { key: 'b', count: 3, share: 0.75 },
      { key: 'a', count: 1, share: 0.25 },
    ]);
  });
});
