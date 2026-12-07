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
  const sum = (run: DayStats[]) => ({
    jobs: run.reduce((n, d) => n + d.jobs, 0),
    copies: run.reduce((n, d) => n + d.copies, 0),
  });
  if (days.length <= 120) {
    // Group from the end so the last bucket is the current week; the first may be shorter.
    const weeks: UsageBucket[] = [];
    for (let end = days.length; end > 0; end -= 7) {
      const run = days.slice(Math.max(0, end - 7), end);
      const start = run[0].day;
      const last = run[run.length - 1].day;
      weeks.unshift({
        start,
        label: short(start),
        title: run.length === 7 ? `Week of ${short(start)}` : `${short(start)} – ${short(last)} (${run.length} days)`,
        ...sum(run),
      });
    }
    return weeks;
  }
  const months = new Map<string, DayStats[]>();
  for (const d of days) {
    const month = d.day.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), d]);
  }
  // A year-long window starts and ends in the same month name, so labels carry the year then.
  const years = new Set([...months.keys()].map((m) => m.slice(0, 4))).size > 1;
  return [...months.values()].map((run) => {
    const start = run[0].day;
    const date = utc(start);
    const name = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    const partial = run.length < length;
    return {
      start,
      label: date.toLocaleDateString(undefined, {
        month: 'short',
        ...(years ? { year: '2-digit' as const } : {}),
        timeZone: 'UTC',
      }),
      title: partial ? `${name}, ${short(start)} – ${short(run[run.length - 1].day)} only` : name,
      ...sum(run),
    };
  });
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
