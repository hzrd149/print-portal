// Renders every app icon from the master marks: website/src/components/brand/icon.svg
// (Print Portal) and letter-forge/assets/icon.svg (Letter Forge).
// Run `bun scripts/icons.ts` after editing either. Needs Inkscape (SVG to PNG) and ImageMagick (alpha removal).
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const master = join(root, 'website/src/components/brand/icon.svg');
const mark = readFileSync(master, 'utf8');
const letterMark = readFileSync(join(root, 'letter-forge/assets/icon.svg'), 'utf8');

// Warm paper, the website's light background (--background).
const PAPER = '#faf5ed';

/** A mark's drawing, without its outer <svg> element, to place on a background. */
function inner(svg: string) {
  return svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}

/** The mark scaled by `scale` and centered on a full-bleed background. */
function onBackground(scale: number, svg = mark) {
  const offset = (512 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${PAPER}"/><g transform="translate(${offset} ${offset}) scale(${scale})">${inner(svg)}</g></svg>`;
}

const work = mkdtempSync(join(tmpdir(), 'icons-'));

function run(cmd: string[]) {
  const result = Bun.spawnSync(cmd, { stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(`${cmd[0]} failed: ${result.stderr.toString()}`);
}

function render(svg: string, size: number, out: string, opaque = false) {
  const source = join(work, 'icon.svg');
  writeFileSync(source, svg);
  const target = join(root, out);
  run(['inkscape', source, '-w', String(size), '-h', String(size), '-o', target]);
  // Opaque icons (the apple-touch icon) must not carry an alpha channel at all.
  if (opaque) run(['magick', target, '-background', PAPER, '-alpha', 'remove', '-alpha', 'off', target]);
  console.log(`${out} (${size} px)`);
}

try {
  // Transparent "any" icons: the mark alone.
  for (const size of [192, 256, 512]) render(mark, size, `website/public/icon-${size}.png`);
  // Maskable: the mark stays inside the central 80% safe circle on a full-bleed background.
  render(onBackground(0.6), 512, 'website/public/icon-maskable-512.png', true);
  render(onBackground(0.8), 180, 'website/public/apple-touch-icon.png', true);
  // Napplet: full-bleed squares, since shells and Zapstore apply their own masks.
  render(onBackground(0.76), 1920, 'napplet/assets/icon-source.png', true);
  render(onBackground(0.76), 512, 'napplet/assets/icon-512.png', true);
  render(onBackground(0.76), 256, 'napplet/assets/icon-256.png', true);
  // Letter Forge, the same full-bleed squares from its own mark.
  render(onBackground(0.8, letterMark), 1920, 'letter-forge/assets/icon-source.png', true);
  render(onBackground(0.8, letterMark), 512, 'letter-forge/assets/icon-512.png', true);
  render(onBackground(0.8, letterMark), 256, 'letter-forge/assets/icon-256.png', true);
  // SVG copies: the website favicon and the gateway operator portal's favicon.
  for (const out of ['website/public/icon.svg', 'gateway/src/icon.svg']) {
    copyFileSync(master, join(root, out));
    console.log(out);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
