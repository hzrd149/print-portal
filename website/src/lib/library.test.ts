import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, test } from 'vitest';
import { Library } from './library';

let lib: Library;
const storage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
};
const rec = (job: string, size: number, created: number) => ({
  server: 's',
  user: 'u',
  job,
  name: `${job}.pdf`,
  size,
  format: 'application/pdf',
  printer: 'office',
  options: {},
  created,
});

beforeEach(() => {
  lib = new Library(new IDBFactory(), storage());
});

test('remembers names but keeps bytes only when opted in', async () => {
  await lib.record(rec('a', 3, 1), new Uint8Array([1, 2, 3]));
  expect((await lib.get('s', 'a'))?.kept).toBe(false);
  expect(await lib.file('s', 'a')).toBeUndefined();

  await lib.setSettings({ keepFiles: true });
  await lib.record(rec('b', 3, 2), new Uint8Array([1, 2, 3]));
  expect((await lib.get('s', 'b'))?.kept).toBe(true);
  expect(Array.from((await lib.file('s', 'b'))!)).toEqual([1, 2, 3]);
  expect((await lib.list()).map((r) => r.job)).toEqual(['b', 'a']);
});

test('drops the oldest kept files past the cap and forgets on request', async () => {
  await lib.setSettings({ keepFiles: true, maxBytes: 5 });
  await lib.record(rec('a', 3, 1), new Uint8Array(3));
  await lib.record(rec('b', 3, 2), new Uint8Array(3));
  expect((await lib.get('s', 'a'))?.kept).toBe(false);
  expect((await lib.get('s', 'b'))?.kept).toBe(true);
  expect(await lib.usage()).toEqual({ jobs: 2, files: 1, bytes: 3 });

  await lib.setSettings({ keepFiles: false });
  expect(await lib.usage()).toEqual({ jobs: 2, files: 0, bytes: 0 });
  await lib.forgetAll();
  expect(await lib.list()).toEqual([]);
});

test('stores presets by name', async () => {
  await lib.savePreset({ id: '2', name: 'Duplex', options: { sides: 'two-sided-long-edge' }, created: 1 });
  await lib.savePreset({ id: '1', name: 'B&W', options: { color: 'monochrome' }, created: 2 });
  expect((await lib.presets()).map((p) => p.name)).toEqual(['B&W', 'Duplex']);
  await lib.deletePreset('1');
  expect(await lib.presets()).toHaveLength(1);
});
