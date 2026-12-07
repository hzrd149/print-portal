import { expect, test } from 'bun:test';
import { jobOptionRows, jobOptions, jobOptionsText } from '../src/jobs.ts';

const job = (options: string) => ({ options });

test('stored settings read as text and as rows', () => {
  const stored = job(
    JSON.stringify({ copies: 2, sides: 'two-sided-long-edge', color: 'monochrome', orientation: 4, numberUp: 2 }),
  );
  expect(jobOptionsText(stored)).toBe('2 copies · two-sided · black and white · 2 per sheet');
  expect(jobOptionRows(stored).map(([label]) => label)).toEqual([
    'Copies',
    'Sides',
    'Color',
    'Orientation',
    'Per sheet',
  ]);
  expect(jobOptionRows(stored)[4]).toEqual(['Per sheet', '2 pages']);
});

test('unreadable or odd settings fall back to nothing or to the raw value', () => {
  expect(jobOptions(job('not json'))).toEqual({});
  expect(jobOptions(job('[1,2]'))).toEqual({});
  expect(jobOptionRows(job(''))).toEqual([]);
  expect(jobOptionsText(job('null'))).toBe('');
  expect(jobOptionRows(job(JSON.stringify({ sides: 'sideways', copies: 'many', borderless: true })))).toEqual([
    ['Sides', 'sideways'],
    ['Borderless', 'Yes'],
  ]);
});
