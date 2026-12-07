// Pure helpers for the usage page: chart buckets and breakdown rows from `jobs_stats`.
import type { DayStats } from '../../../../napplet/src/protocol';

export const USAGE_WINDOWS = [7, 30, 90, 365] as const;
export type UsageWindow = (typeof USAGE_WINDOWS)[number];

export const readWindow = (value: string | null): UsageWindow => USAGE_WINDOWS.find((w) => String(w) === value) ?? 30;

export interface UsageBucket {
  /** The first UTC day in the bucket, `YYYY-MM-DD`. */
  start: string;
  label: string;
  /** The tooltip title, such as "Dec 3" or "Week of Dec 1". */
  title: string;
  jobs: number;
  copies: number;
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const short = (day: string) =>
  utc(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Days for short windows, weeks (7-day runs ending today) for 90 days, and
 * calendar months for a year, so the chart keeps readable bars.
 */
export function bucketDays(days: DayStats[]): UsageBucket[] {
  if (days.length <= 31)
    return days.map((d) => ({
      start: d.day,
      label:
        days.length <= 7
          ? utc(d.day).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
          : short(d.day),
      title: utc(d.day).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      jobs: d.jobs,
      copies: d.copies,
    }));
  const buckets = new Map<string, UsageBucket>();
  if (days.length <= 120) {
    // Group from the end so the last bucket is the current week.
    for (let end = days.length; end > 0; end -= 7) {
      const run = days.slice(Math.max(0, end - 7), end);
      const start = run[0].day;
      buckets.set(start, {
        start,
        label: short(start),
        title: `Week of ${short(start)}`,
        jobs: run.reduce((n, d) => n + d.jobs, 0),
        copies: run.reduce((n, d) => n + d.copies, 0),
      });
    }
    return [...buckets.values()].reverse();
  }
  for (const d of days) {
    const month = d.day.slice(0, 7);
    const b =
      buckets.get(month) ??
      buckets
        .set(month, {
          start: d.day,
          label: utc(d.day).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }),
          title: utc(d.day).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }),
          jobs: 0,
          copies: 0,
        })
        .get(month)!;
    b.jobs += d.jobs;
    b.copies += d.copies;
  }
  return [...buckets.values()];
}

/** A count map as rows, largest first. */
export function breakdown(counts: Record<string, number>): { key: string; count: number; share: number }[] {
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  return Object.entries(counts)
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ key, count, share: total ? count / total : 0 }));
}

/** When the daily quota resets: the next UTC midnight. */
export function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}
