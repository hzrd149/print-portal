// The core entry and the napplet adapters must not pull in the relay, Blossom
// or nostr-tools code, so a napplet bundle stays small and a JSR user of the
// core gets no npm dependencies.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const src = resolve(import.meta.dir, '../src');
const FORBIDDEN = /^(@contextvm\/|blossom-client-sdk|nostr-tools)/;

/** Every module specifier `entry` reaches through relative imports, with the files that import them. */
function reach(entry: string) {
  const seen = new Set<string>();
  const bare: string[] = [];
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    for (const [, spec] of code.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec));
      else bare.push(`${spec} (${file.slice(src.length + 1)})`);
    }
  };
  visit(resolve(src, entry));
  return { files: [...seen].map((f) => f.slice(src.length + 1)).sort(), bare };
}

test('the core entry imports nothing outside the package', () => {
  const { files, bare } = reach('index.ts');
  expect(files).toContain('print.ts');
  expect(bare).toEqual([]);
});

test('the napplet adapters import nothing outside the package', () => {
  expect(reach('napplet.ts').bare).toEqual([]);
});

test('the scan sees bare imports', () => {
  expect(reach('nostr.ts').bare.some((s) => FORBIDDEN.test(s))).toBe(true);
  expect(reach('blossom.ts').bare.some((s) => s.startsWith('blossom-client-sdk'))).toBe(true);
});
