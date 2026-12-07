import { compile } from '@tailwindcss/node';

const fonts = new Map([
  ['/fonts/inter', import.meta.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')],
  ['/fonts/fredoka', import.meta.resolve('@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2')],
]);
let stylesheet: Promise<string> | undefined;

export async function adminAsset(path: string) {
  if (path === '/styles') {
    stylesheet ??= Bun.file(new URL('./admin.css', import.meta.url))
      .text()
      .then((source) => compile(source, { base: import.meta.dir, onDependency() {} }))
      .then((css) => css.build([]));
    return new Response(await stylesheet, { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
  }
  // The Print Portal mark, copied from the website's master by scripts/icons.ts.
  if (path === '/icon') {
    return new Response(Bun.file(new URL('./icon.svg', import.meta.url)), {
      headers: { 'Content-Type': 'image/svg+xml' },
    });
  }
  const font = fonts.get(path);
  if (font) return new Response(Bun.file(new URL(font)), { headers: { 'Content-Type': 'font/woff2' } });
}
