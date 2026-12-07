// The README's TypeScript examples are type-checked as tests/readme/example-N.ts
// (`bun run type-check`); this keeps those files equal to the README. Lines
// ending in `// context` only declare what an example assumes.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('./readme/', import.meta.url);
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const blocks = [...readme.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);

test('every README example has a type-checked copy', () => {
  const files = readdirSync(dir).filter((f) => /^example-\d+\.ts$/.test(f));
  expect(files.length).toBe(blocks.length);
  blocks.forEach((block, i) => {
    const copy = readFileSync(new URL(`example-${i + 1}.ts`, dir), 'utf8')
      .split('\n')
      .filter((line) => !line.endsWith('// context'))
      .join('\n');
    expect(copy).toBe(block);
  });
});
