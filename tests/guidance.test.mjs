import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { test } from 'bun:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const textExtensions = new Set(['.css', '.html', '.json', '.md', '.mjs', '.ts', '.tsx']);
const skippedDirectories = new Set(['.git', 'dist', 'node_modules', '.data']);

async function collectTextFiles(directory = root) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && skippedDirectories.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await collectTextFiles(path)));
    else if (entry.isFile() && textExtensions.has(extname(entry.name))) files.push(path);
  }
  return files;
}

const files = await collectTextFiles();
/** Every napplet workspace: each one follows the same NIP-5D rules. */
const napplets = ['napplet', 'letter-forge'];
const inNapplet = (path) => napplets.some((dir) => path.startsWith(`${dir}/src/`));
const sources = new Map(
  await Promise.all(files.map(async (path) => [relative(root, path), await readFile(path, 'utf8')])),
);

test('rejects retired app-owned bootstrap and probing APIs', () => {
  const joined = (...parts) => parts.join('');
  const shimSpecifier = ['@napplet', 'shim'].join('/');
  const patterns = [
    new RegExp(`import\\s+(?:[^'\"]+\\s+from\\s+)?['\"]${shimSpecifier}['\"]`),
    new RegExp(`shell(?:\\.|\\?\\.)${joined('rea', 'dy')}\\s*\\(`),
    new RegExp(`shell(?:\\.|\\?\\.)${joined('in', 'it')}\\s*\\(`),
    new RegExp(`shell(?:\\.|\\?\\.)${joined('supp', 'orts')}\\s*\\(`),
    new RegExp(`window(?:\\.|\\?\\.)napplet(?:\\.|\\?\\.)${joined('sh', 'ell')}`),
    new RegExp(`window\\s*\\[\\s*['\"]napplet['\"]\\s*\\]\\s*(?:\\.|\\?\\.)${joined('sh', 'ell')}`),
    new RegExp(`window\\s*\\[\\s*['\"]napplet['\"]\\s*\\]\\s*\\[\\s*['\"]${joined('sh', 'ell')}['\"]\\s*\\]`),
    new RegExp(`${joined('discover', 'Services')}\\s*\\(`),
    new RegExp(`${joined('has', 'Service')}(?:Version)?\\s*\\(`),
  ];
  const retiredExamples = [
    `import { install } from '${shimSpecifier}';`,
    `shell?.${joined('rea', 'dy')}()`,
    `shell.${joined('in', 'it')}()`,
    `shell.${joined('supp', 'orts')}('storage')`,
    `window?.napplet?.${joined('sh', 'ell')}`,
    `window['napplet']?.${joined('sh', 'ell')}`,
    `window['napplet']['${joined('sh', 'ell')}']`,
    `${joined('discover', 'Services')}()`,
    `${joined('has', 'Service', 'Version')}('relay', '1')`,
  ];

  for (const [index, example] of retiredExamples.entries()) {
    assert.match(example, patterns[index]);
  }

  for (const [path, source] of sources) {
    for (const pattern of patterns) assert.doesNotMatch(source, pattern, path);
  }
});

test('keeps normal Nostr examples OUTBOX-first', () => {
  const patterns = ['query', 'subscribe', 'publish'].map(
    (operation) => new RegExp(['relay', operation].join('\\.') + '\\s*\\('),
  );
  for (const dir of napplets) {
    const main = sources.get(`${dir}/src/main.tsx`);
    for (const pattern of patterns) assert.doesNotMatch(main, pattern, dir);
  }

  const joined = (...parts) => parts.join('');
  const directCallPatterns = [
    new RegExp(`window(?:\\.|\\?\\.)napplet(?:\\.|\\?\\.)[A-Za-z_$][\\w$]*(?:\\.|\\?\\.)[A-Za-z_$][\\w$]*\\s*\\(`),
    new RegExp(
      `window\\s*\\[\\s*['\"]napplet['\"]\\s*\\]\\s*\\[\\s*['\"][^'\"]+['\"]\\s*\\]\\s*(?:\\.|\\?\\.)[A-Za-z_$][\\w$]*\\s*\\(`,
    ),
  ];
  const directCallExamples = [
    `window?.napplet?.storage.${joined('get', 'Item')}('key')`,
    `window['napplet']['outbox'].${joined('qu', 'ery')}([])`,
  ];
  for (const [index, example] of directCallExamples.entries()) {
    assert.match(example, directCallPatterns[index]);
  }
  for (const [path, source] of sources) {
    if (!inNapplet(path)) continue;
    for (const pattern of directCallPatterns) assert.doesNotMatch(source, pattern, path);
  }

  const designPatterns = sources.get('docs/design-patterns.md');
  assert.match(designPatterns, /OUTBOX-first/i);
  assert.match(designPatterns, /relay-local escape hatch/i);
});

test('ships no forked skill body, points agents at skills.sh, and keeps manifest config on documented surface', () => {
  const skillBodies = [...sources.keys()].filter((path) => /(?:^|\/)SKILL\.md$/.test(path));
  assert.deepEqual(skillBodies, []);
  for (const path of ['README.md', ...napplets.map((dir) => `${dir}/AGENTS.md`)]) {
    assert.match(sources.get(path), /bunx --bun skills add napplet\/napplet/, path);
  }
  const retiredInstallers = new RegExp(
    [['@napplet', 'skills'].join('/'), ['napplet skills', 'install'].join(' '), ['.codex', 'skills'].join('/')]
      .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
  );
  for (const [path, source] of sources) {
    assert.doesNotMatch(source, retiredInstallers, path);
  }

  for (const dir of napplets) {
    assert.match(sources.get(`${dir}/vite.config.ts`), /artifactMode:\s*'single-file'/, dir);
  }
  const viteConfig = sources.get('napplet/vite.config.ts');
  // `requires` is allowed once a product has a core task that cannot run
  // without a domain, but it must stay a list of bare domain names.
  const requires = viteConfig.match(/\brequires\s*:\s*\[([^\]]*)\]/);
  if (requires) {
    const entries = requires[1]
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    assert.ok(entries.length > 0, 'requires must not be an empty list; omit it instead');
    for (const entry of entries) {
      assert.match(entry, /^['"][a-z][a-z0-9-]*['"]$/, `requires entry ${entry} must be a bare domain name`);
    }
  }
  assert.doesNotMatch(viteConfig, /\bconfigSchema\b/);
  assert.equal(sources.has('napplet/config.schema.json'), false);
  const retiredSingleFilePlugin = new RegExp(['vite-plugin', 'singlefile'].join('-'));
  for (const source of sources.values()) assert.doesNotMatch(source, retiredSingleFilePlugin);
});

test('keeps deferred domains out of active package surfaces', () => {
  const joined = (...parts) => parts.join('');
  const domains = [joined('con', 'nect'), joined('cl', 'ass')];

  for (const domain of domains) {
    const patterns = [
      new RegExp(`@napplet/nap/${domain}\\b`),
      new RegExp(`window(?:\\.|\\?\\.)napplet(?:\\.|\\?\\.)${domain}\\b`),
      new RegExp(`window\\s*\\[\\s*['\"]napplet['\"]\\s*\\]\\s*\\[\\s*['\"]${domain}['\"]\\s*\\]`),
      new RegExp(`import\\s*\\{[^}]*\\b${domain}\\b[^}]*\\}\\s*from\\s*['\"]@napplet/sdk['\"]`),
      new RegExp(`\\b${domain.toUpperCase()}_DOMAIN\\b`),
      new RegExp(`\\b${domain}\\s*(?:\\.|\\?\\.)[A-Za-z]\\w*\\s*\\(`),
      new RegExp(`\\brequires\\s*:\\s*\\[[^\\]]*['\"]${domain}['\"]`),
    ];
    const examples = [
      `@napplet/nap/${domain}`,
      `window?.napplet?.${domain}`,
      `window['napplet']['${domain}']`,
      `import { ${domain} } from '@napplet/sdk'`,
      `${domain.toUpperCase()}_DOMAIN`,
      `${domain}.request()`,
      `requires: ['${domain}']`,
    ];

    for (const [index, example] of examples.entries()) {
      assert.match(example, patterns[index]);
    }
    for (const [path, source] of sources) {
      for (const pattern of patterns) assert.doesNotMatch(source, pattern, path);
    }
  }

  for (const label of [joined('NAP-', 'CON', 'NECT'), joined('NAP-', 'CLASS')]) {
    for (const [path, source] of sources) {
      if (source.includes(label)) assert.match(source, /deferred|retired/i, path);
    }
  }
});

test('treats injected optional-domain absence as a normal state', async () => {
  // Bun runs the TypeScript helper directly (TypeScript 7 has no JS transpile API).
  const { hasDomain, hasMethod } = await import(join(root, 'napplet/src/domain-availability.ts'));

  assert.equal(hasDomain(undefined, 'outbox'), false);
  assert.equal(hasDomain({}, 'outbox'), false);
  assert.equal(hasDomain({ outbox: null }, 'outbox'), false);
  assert.equal(hasDomain({ outbox: {} }, 'outbox'), true);
  assert.equal(hasDomain(Object.create({ outbox: {} }), 'outbox'), true);
  // A capability newer than its domain (NAP-CVM `authorize`) is a method check on the same namespace.
  assert.equal(hasMethod(undefined, 'cvm', 'authorize'), false);
  assert.equal(hasMethod({ cvm: {} }, 'cvm', 'authorize'), false);
  assert.equal(hasMethod({ cvm: { authorize: true } }, 'cvm', 'authorize'), false);
  assert.equal(hasMethod({ cvm: { authorize() {} } }, 'cvm', 'authorize'), true);

  // Product code may replace every demo control; it must keep gating optional
  // domains through the injected-namespace check instead of a probe API.
  for (const dir of napplets) {
    const main = sources.get(`${dir}/src/main.tsx`);
    assert.match(main, /from '\.\/domain-availability\.(?:js|ts)'/, dir);
    assert.match(main, /runtimeHasDomain\(/, dir);
  }
});

test('keeps the applet layout contract: no title header, frame-filling root', () => {
  for (const dir of napplets) {
    const html = sources.get(`${dir}/index.html`);
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim();
    assert.ok(title, `${dir}/index.html keeps a <title> for metadata`);
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The runtime shows the napplet's name; do not repeat it as a heading.
    assert.doesNotMatch(html, new RegExp(`<h[1-6][^>]*>\\s*${escaped}\\s*<`));
    assert.doesNotMatch(html, /class="[^"]*\b(?:masthead|eyebrow|hero)\b/);

    const css = sources.get(`${dir}/src/styles.css`);
    assert.doesNotMatch(css, /\bbody\s*\{[^}]*min-width/);
    assert.match(css, /html,\s*body,\s*#app\s*\{[^}]*height:\s*100%/);

    // The napplet's own components: no title heading and no <form> (the sandbox
    // lacks allow-forms, so a submit handler would never run).
    const components = [...sources].filter(([path]) => path.startsWith(`${dir}/src/`) && path.endsWith('.tsx'));
    assert.ok(components.length > 0, `found the ${dir} components`);
    for (const [path, source] of components) {
      assert.doesNotMatch(source, new RegExp(`<h[1-6][^>]*>\\s*${escaped}\\s*<`), path);
      assert.doesNotMatch(source, /<form[\s>]/, path);
    }
  }
});

test('keeps napplet code off ambient browser authority', () => {
  for (const [path, source] of sources) {
    if (!inNapplet(path)) continue;
    assert.doesNotMatch(source, /\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource)\b|\b(?:local|session)Storage\b/, path);
  }
});

test('keeps the "build your own client" guide in step with the tools, the spec and the shared constants', async () => {
  const guide = sources.get('website/src/build/context.md');
  const prompts = sources.get('website/src/build/prompts.ts');
  const spec = sources.get('specs/cvm-print-portal.md');

  // Every tool in the client's table, which must be every tool the spec documents.
  const toolsBlock = sources.get('client/src/tools.ts').match(/export interface Tools \{([\s\S]*?)\n\}/)[1];
  const tools = new Set([...toolsBlock.matchAll(/^ {2}([a-z_]+): \{/gm)].map((m) => m[1]));
  assert.ok(tools.size >= 20, 'parsed the Tools table');
  const specTools = new Set(
    [...spec.matchAll(/^#### (.*)$/gm)].flatMap((m) => [...m[1].matchAll(/`([a-z_]+)`/g)].map((n) => n[1])),
  );
  assert.deepEqual([...tools].sort(), [...specTools].sort(), 'client/src/tools.ts and the spec list the same tools');

  // The guide and the prompts name only real tools, and the guide mentions every one.
  const toolLike = /\b(?:auth|printers|uploads|jobs|admin)_[a-z_]+\b/g;
  for (const [path, text] of [
    ['website/src/build/context.md', guide],
    ['website/src/build/prompts.ts', prompts],
  ]) {
    for (const [name] of text.matchAll(toolLike)) assert.ok(tools.has(name), `${path} names an unknown tool: ${name}`);
  }
  for (const name of tools) {
    assert.ok(new RegExp(`[\`']${name}[\`'\\s]`).test(guide), `context.md does not mention ${name}`);
  }

  // The constants it quotes match client/src/protocol.ts.
  const protocol = await import('../client/src/protocol.ts');
  const quoted = (name) => Number(guide.match(new RegExp(`\\| \`${name}\` +\\| \`(\\d+)\``))?.[1]);
  assert.equal(quoted('PROOF_KIND'), protocol.PROOF_KIND);
  assert.equal(quoted('AUTHORIZATION_KIND'), protocol.AUTHORIZATION_KIND);
  assert.equal(quoted('CHUNK_BYTES'), protocol.CHUNK_BYTES);
  assert.equal(quoted('MAX_BYTES'), protocol.MAX_BYTES);
  const pending = guide.match(/\| `max_pending_uploads` +\|[^\n]*assume `(\d+)`/)?.[1];
  assert.equal(Number(pending), protocol.DEFAULT_MAX_PENDING_UPLOADS);
  for (const text of [guide, prompts]) {
    // The login proof's or the CEP-75 authorization's kind (kind-10063 is the user's Blossom server list).
    for (const [, a, b] of text.matchAll(/\bkind(?::\s*|\s+`?)(\d{5})|\bkind-(\d{5}) proof/g)) {
      assert.ok([protocol.PROOF_KIND, protocol.AUTHORIZATION_KIND].includes(Number(a ?? b)), `unknown kind ${a ?? b}`);
    }
    for (const [, a, b] of text.matchAll(/\b(\d+)-byte chunk|pos \+= (\d+)/g)) {
      assert.equal(Number(a ?? b), protocol.CHUNK_BYTES);
    }
  }
  const { DEFAULT_RELAYS } = await import('../client/src/address.ts');
  assert.ok(
    guide.includes(`[${DEFAULT_RELAYS.map((r) => `'${r}'`).join(', ')}]`),
    'context.md quotes the default relays',
  );

  // Package ranges match the client package.
  const clientDeps = JSON.parse(sources.get('client/package.json')).dependencies;
  for (const [, name, range] of guide.matchAll(/(@?[a-z0-9-]+(?:\/[a-z0-9-]+)?)@(\^[\d.]+)/g)) {
    if (clientDeps[name]) assert.equal(range, clientDeps[name], `${name} range in context.md`);
  }
  // Aliased packages (`@contextvm/sdk@npm:@hzrd149/contextvm-sdk@<version>`) carry the whole spec.
  for (const text of [guide, prompts]) {
    for (const [, name, spec] of text.matchAll(
      /(@?[a-z0-9-]+(?:\/[a-z0-9-]+)?)@(npm:@?[a-z0-9-]+(?:\/[a-z0-9-]+)?@[\w.^~-]+)/g,
    )) {
      assert.equal(spec, clientDeps[name], `${name} alias in the guide or prompts`);
    }
  }

  // Every error the guide lists comes from the server or the shared modules.
  const code = [...sources]
    .filter(([path]) => /^(server|napplet|client)\/src\/.*\.ts$/.test(path))
    .map(([, source]) => source)
    .join('\n');
  const errors = guide.match(/## 6\. Errors[\s\S]*?\n## /)?.[0];
  assert.ok(errors, 'context.md has an errors section');
  for (const [, message] of errors.matchAll(/`([^`]+)`/g)) {
    if (tools.has(message)) continue;
    for (const piece of message.split(/\bN\b|…|<[a-z]+>/)) {
      if (piece.trim().length > 3) assert.ok(code.includes(piece.trim()), `error text not in the code: ${message}`);
    }
  }
});

test('publishes the client package to JSR in lockstep with the server', async () => {
  const jsr = JSON.parse(sources.get('client/jsr.json'));
  const pkg = JSON.parse(sources.get('client/package.json'));
  const server = JSON.parse(sources.get('server/package.json'));
  assert.equal(jsr.name, '@print-portal/client');
  assert.equal(jsr.name, pkg.name, 'client/jsr.json and client/package.json share the name');
  assert.equal(jsr.version, server.version, 'client/jsr.json version equals server/package.json');
  assert.equal(pkg.version, server.version, 'client/package.json version equals server/package.json');
  assert.ok(jsr.exports['.'], 'client/jsr.json exports the core');
  for (const [name, path] of Object.entries(jsr.exports)) {
    assert.ok(!name.includes('*'), `JSR has no wildcard exports: ${name}`);
    const file = join('client', path);
    assert.ok(sources.has(file), `client/jsr.json export ${name} points at a missing file: ${path}`);
    // The workspace resolves the same subpath to the same file.
    if (pkg.exports[name]) assert.equal(pkg.exports[name], path, `client/package.json export ${name}`);
  }
  // Documented imports must resolve from JSR; the workspace may also use deep `./*` paths.
  for (const doc of ['client/README.md', 'website/src/build/context.md', 'README.md', 'specs/cvm-print-portal.md']) {
    for (const [, sub] of (sources.get(doc) ?? '').matchAll(/@print-portal\/client(\/[a-z][\w-]*)?/g)) {
      const name = sub ? `.${sub}` : '.';
      assert.ok(
        jsr.exports[name],
        `${doc} imports @print-portal/client${sub ?? ''}, which client/jsr.json does not export`,
      );
    }
  }
  const nostr = sources.get('client/src/nostr.ts');
  const clientVersion = nostr.match(/clientVersion \?\? '([^']+)'/)?.[1];
  assert.equal(clientVersion, jsr.version, 'client/src/nostr.ts default clientVersion equals client/jsr.json version');
});

test('keeps the website gateway setup in step with the gateway code', async () => {
  const steps = await import('../website/src/components/gateway/steps.ts');
  const config = sources.get('gateway/src/config.ts');
  const portal = ['gateway/src/admin.ts', 'gateway/src/cli.ts'].map((path) => sources.get(path)).join('\n');

  // `bun gateway` is the root script that starts the CLI.
  assert.equal(JSON.parse(sources.get('package.json')).scripts.gateway, 'bun gateway/src/cli.ts');
  assert.match(steps.GATEWAY_RUN, /^bun install --frozen-lockfile$/m);
  assert.match(steps.GATEWAY_RUN, /^bun gateway$/m);

  // The ports are the CLI defaults, and every flag the steps name exists.
  for (const [flag, port] of [
    ['ipp-port', steps.GATEWAY_IPP_PORT],
    ['admin-port', steps.GATEWAY_ADMIN_PORT],
  ]) {
    assert.ok(config.includes(`'${flag}': { type: 'string', default: '${port}' }`), `--${flag} defaults to ${port}`);
  }
  const text = steps.GATEWAY_STEPS.map((step) => step.body).join('\n');
  for (const [, flag] of text.matchAll(/bun gateway --([a-z-]+)/g)) {
    assert.ok(config.includes(`${flag}: {`) || config.includes(`'${flag}': {`), `--${flag} in gateway/src/config.ts`);
  }

  // The operator portal labels the steps quote exist, and the steps quote only those.
  for (const label of steps.GATEWAY_UI_LABELS) assert.ok(portal.includes(label), `${label} in the operator portal`);
  for (const [, label] of text.matchAll(/\*\*([^*]+)\*\*/g)) {
    assert.ok(steps.GATEWAY_UI_LABELS.includes(label), `${label} is listed in GATEWAY_UI_LABELS`);
  }

  // The CUPS commands are the ones the gateway README documents (with its queue name).
  const readme = sources.get('gateway/README.md');
  const commands = steps.GATEWAY_ADD_PRINTER.split('\n').filter((line) => /^lp(admin)? /.test(line));
  assert.ok(commands.length >= 2, 'the printer snippet runs lpadmin and lp');
  for (const line of commands) {
    const command = line.replace(/\s+#.*$/, '').replace(steps.LOCAL_QUEUE, 'portal-smoke');
    assert.ok(readme.includes(command), `gateway/README.md documents: ${command}`);
  }
});

test('keeps blossom-client-sdk and the ContextVM SDK out of the napplet build', async () => {
  // Markers that survive minification: strings from blossom-client-sdk (`X-SHA-256`,
  // `Missing auth handler`) and class names the ContextVM SDK keeps.
  const markers = ['X-SHA-256', 'Missing auth handler', 'NostrClientTransport', 'ApplesauceRelayPool'];
  const read = (path) => readFile(join(root, path), 'utf8').catch(() => undefined);
  const napplet = await read('napplet/dist/index.html');
  // `bun run verify` runs this before the builds; skip until there is a build to check.
  if (napplet === undefined) return;
  for (const marker of markers) assert.ok(!napplet.includes(marker), `napplet/dist/index.html contains ${marker}`);
  // The website bundles both libraries, so its build shows the markers still name them.
  const assets = await readdir(join(root, 'website/dist/assets')).catch(() => []);
  const scripts = await Promise.all(
    assets.filter((f) => f.endsWith('.js')).map((f) => read(`website/dist/assets/${f}`)),
  );
  if (!scripts.length) return;
  const website = scripts.join('\n');
  for (const marker of markers) assert.ok(website.includes(marker), `the website build no longer contains ${marker}`);
});
