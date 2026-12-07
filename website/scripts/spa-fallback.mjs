// Writes dist/404.html, the single-page-app fallback: static hosts (GitHub
// Pages, nsite gateways) serve it for any path they have no file for, such as
// a deep link to /app/jobs, and the router then renders that route.
//
// When the site lives under a subpath (WEB_BASE, e.g. /napplet-print-portal/web/)
// the host's 404 page also answers for paths outside the site, so the copy
// sends those visitors to the site's start page instead of a blank screen.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const raw = process.env.WEB_BASE || '/';
const base = raw.endsWith('/') ? raw : `${raw}/`;

let html = await readFile(`${dist}index.html`, 'utf8');
if (base !== '/') {
  const guard =
    `<script>(function(){var b=${JSON.stringify(base)},p=location.pathname;` +
    `if(p.indexOf(b)!==0&&p+'/'!==b)location.replace(b)})()</script>`;
  html = html.replace('<head>', `<head>\n    ${guard}`);
}
await writeFile(`${dist}404.html`, html);
console.log(`Wrote dist/404.html (base ${base})`);
