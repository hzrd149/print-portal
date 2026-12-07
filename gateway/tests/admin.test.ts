import { expect, mock, test } from 'bun:test';
import { createAdminHandler, type AdminCore } from '../src/admin';

const origin = 'http://127.0.0.1:8632';
const host = new URL(origin).host;
const setupCode = 'test-terminal-code';

function fixture() {
  const core = {
    snapshot: mock(() => ({
      npub: 'npub-public',
      secret: 'existing-signing-key',
      dataDir: '/gateway/data',
      sharing: { address: '', addresses: [], origin: '' },
      servers: [
        { name: '<office>', pubkey: 'keyA', error: 'Relay <offline>' },
        { name: 'Home', pubkey: 'keyB', error: 'Unexpected bunker://signed-link' },
      ],
      printers: ['a', 'b'].map((id, i) => ({
        id,
        server: i ? 'keyB' : 'keyA',
        queue: 'paper',
        name: 'A "queue"',
        uri: `ipp://localhost/printers/${id}`,
        enabled: !i,
        ready: false,
      })),
      jobs: [
        { id: 3, printer: 'a', status: 'pending' },
        { id: 4, printer: 'b', status: 'failed', reason: 'Printer <unreachable>' },
        { id: 5, printer: 'b', status: 'rejected', reason: 'Invalid nsec1example' },
        { id: 6, printer: 'b', status: 'cancelled', reason: `Invalid ${'ac'.repeat(32)}` },
        { id: 7, printer: 'b', status: 'completed' },
      ],
    })),
    addServer: mock(() => {}),
    renameServer: mock((_server: string, _name: string) => {}),
    removeServer: mock((_server: string) => true),
    setSharing: mock((_address: string) => undefined),
    publicCertificate: mock(() => undefined),
    configurePrinter: mock(() => {}),
    refresh: mock(() => {}),
    cancelJob: mock(() => {}),
    startIdentityPairing: mock(() => ({ uri: 'nostrconnect://test', id: 'pair-id' })),
    finishIdentityPairing: mock(async (_id: string) => true),
    cancelIdentityPairing: mock(() => {}),
    replaceIdentity: mock((secret?: string) => {
      if (secret) throw new Error(secret);
    }),
  } satisfies AdminCore;
  const handle = createAdminHandler(core, origin, setupCode);
  const get = (cookie = '') => handle(new Request(origin, { headers: { host, cookie } }));
  function post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    return handle(
      new Request(origin + path, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { host, origin, ...headers },
      }),
    );
  }
  async function login() {
    const signedIn = await post('/login', { code: setupCode });
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get('set-cookie')).toBeNull();
    expect(signedIn.headers.get('location')).toBeNull();
    expect(signedIn.headers.get('cache-control')).toBe('no-store');
    const html = await signedIn.text();
    const csrf = html.match(/name="csrf" value="([^"]+)"/)![1]!;
    const session = html.match(/name="session" value="([^"]+)"/)![1]!;
    return { session, csrf, html };
  }
  return { core, post, get, login, handle };
}

test('login serves the local theme and fonts before authentication without enabling scripts', async () => {
  const { get, handle, core } = fixture();
  const login = await get();
  expect(await login.text()).toContain('rel="stylesheet" href="/styles"');
  expect(login.headers.get('content-security-policy')).toContain(
    "default-src 'none'; style-src 'self'; font-src 'self'",
  );
  const asset = (path: string) => handle(new Request(origin + path, { headers: { host } }));
  const css = await asset('/styles');
  expect(css.headers.get('content-type')).toContain('text/css');
  const sheet = await css.text();
  expect(sheet).toContain('--paper:');
  expect(sheet).toContain('prefers-color-scheme: dark');
  expect(sheet).not.toContain('@apply');
  for (const name of ['inter', 'fredoka']) {
    const path = `/fonts/${name}`;
    expect(sheet).toContain(path);
    const font = await asset(path);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(new TextDecoder().decode((await font.bytes()).subarray(0, 4))).toBe('wOF2');
  }
  expect((await asset('/fonts/unknown')).status).toBe(404);
  const icon = await asset('/icon');
  expect(icon.headers.get('content-type')).toBe('image/svg+xml');
  expect(await icon.text()).toContain('<svg');
  expect(core.snapshot).not.toHaveBeenCalled();
});

test('only the terminal code opens a session; concurrent redemption succeeds once', async () => {
  const { get, core, post } = fixture();
  expect(await (await get()).text()).toContain('Terminal setup code');
  expect(core.snapshot).not.toHaveBeenCalled();
  expect((await post('/refresh', { id: 'keyB' })).status).toBe(401);
  expect((await post('/login', { code: 'wrong' })).status).toBe(403);
  const pasted = ` \t${setupCode}\r\n`;
  const attempts = await Promise.all([post('/login', { code: pasted }), post('/login', { code: pasted })]);
  expect(attempts.map((res) => res.status).sort()).toEqual([200, 403]);
});

test('rejects foreign hosts, origins and mutations without the session CSRF token', async () => {
  const { core, login, post, handle } = fixture();
  expect((await handle(new Request(origin, { headers: { host: 'other.test' } }))).status).toBe(403);
  expect((await post('/login', { code: setupCode }, { origin: 'null' })).status).toBe(403);
  const { csrf, session } = await login();
  expect((await post('/refresh', { csrf, session, id: 'keyA' }, { origin: 'http://127.0.0.1:8000' })).status).toBe(403);
  expect((await post('/refresh', { id: 'keyA', session })).status).toBe(403);
  expect(core.refresh).not.toHaveBeenCalled();
  const logout = await post('/logout', { csrf, session });
  expect(logout.status).toBe(303);
  expect(logout.headers.get('location')).toBe('/');
  expect(logout.headers.get('set-cookie')).toBeNull();
  expect((await post('/refresh', { csrf, session, id: 'keyA' })).status).toBe(401);
});

test('credentials travel only in same-origin form bodies, never in cookies or links', async () => {
  const { login, post, get } = fixture();
  const { session, csrf, html } = await login();
  expect(session).not.toBe(csrf);
  for (const [, target] of html.matchAll(/(?:href|action)="([^"]+)"/g)) {
    expect(target).toMatch(/^(?:#[a-z]+|(?:\/[a-z]+)+)$/);
  }
  for (const [tag] of html.matchAll(/<form\b[^>]*>/g)) expect(tag).toContain('method="post"');
  const cookie = `session=${session}; csrf=${csrf}`;
  expect(await (await get(cookie)).text()).not.toContain(session);
  expect((await post(`/dashboard?session=${session}&csrf=${csrf}`, {}, { cookie })).status).toBe(401);
  const refreshed = await post('/dashboard', { csrf, session });
  expect(refreshed.status).toBe(200);
  expect(refreshed.headers.get('location')).toBeNull();
  expect(refreshed.headers.get('set-cookie')).toBeNull();
  expect(await refreshed.text()).toContain('Refresh dashboard');
});

test('dashboard escapes names, distinguishes queue mappings and submits management actions', async () => {
  const { core, login, post } = fixture();
  const { html, csrf, session } = await login();
  expect(html).toContain('&lt;office&gt;');
  expect(html).toContain('A &quot;queue&quot;');
  expect(html).not.toContain('existing-signing-key');
  for (const text of [
    'npub-public',
    '/gateway/data',
    '/printers/a',
    '/printers/b',
    'Exposed',
    'Unexposed',
    'Unavailable',
    'Job 3',
  ]) {
    expect(html).toContain(text);
  }
  const send = (path: string, fields: Record<string, string>) => post(path, { csrf, session, ...fields });
  expect((await send('/server', { address: 'new-server', name: 'Lab' })).status).toBe(200);
  expect(core.addServer).toHaveBeenCalledWith('new-server', 'Lab');
  expect((await send('/refresh', { id: 'keyB' })).status).toBe(200);
  expect(core.refresh).toHaveBeenCalledWith('keyB');
  expect((await send('/printer', { id: 'b', name: 'My printer', enabled: 'yes' })).status).toBe(200);
  expect(core.configurePrinter).toHaveBeenCalledWith('b', true, 'My printer');
  expect((await send('/printer', { id: 'a', name: 'Office' })).status).toBe(200);
  expect(core.configurePrinter).toHaveBeenCalledWith('a', false, 'Office');
  expect((await send('/cancel', { id: '1.5' })).status).toBe(400);
  expect((await send('/cancel', { id: '3' })).status).toBe(200);
  expect(core.cancelJob).toHaveBeenCalledWith(3);
  const failed = await send('/identity', { secret: 'new-secret' });
  expect(core.replaceIdentity).toHaveBeenCalledWith('new-secret');
  expect(failed.status).toBe(409);
  expect(await failed.text()).not.toContain('new-secret');
});

test('removing a server asks for confirmation and explains outstanding jobs', async () => {
  const { core, login, post } = fixture();
  const { session, csrf } = await login();
  const fields = { session, csrf, id: 'keyA' };
  const confirmation = await post('/confirmremove', fields);
  expect(await confirmation.text()).toContain('Remove &lt;office&gt;?');
  expect(core.removeServer).not.toHaveBeenCalled();
  core.removeServer.mockReturnValueOnce(false);
  expect((await post('/remove', fields)).status).toBe(409);
  expect((await post('/remove', fields)).status).toBe(200);
  expect(core.removeServer).toHaveBeenCalledWith('keyA');
});

test('shows safe diagnostics and only offers cancellation for nonterminal jobs', async () => {
  const { html } = await fixture().login();
  expect(html).toContain('Server error: Relay &lt;offline&gt;');
  expect(html).toContain('Reason: Printer &lt;unreachable&gt;');
  expect(html).not.toContain('signed-link');
  expect(html).not.toContain('nsec1example');
  expect(html).not.toContain('ac'.repeat(32));
  expect(html.match(/action="\/cancel"/g)).toHaveLength(1);
  expect(html).toMatch(/action="\/cancel"[^<]*(?:<input[^>]*>)*<input type="hidden" name="id" value="3">/);
});

test('generating requires confirmation and pairing keeps reusable credentials out of the response', async () => {
  const { core, login, post } = fixture();
  const { session, csrf } = await login();
  const fields = { session, csrf };
  expect((await post('/identity/generate', fields)).status).toBe(400);
  expect(core.replaceIdentity).not.toHaveBeenCalled();
  expect((await post('/identity/generate', { ...fields, confirm: 'yes' })).status).toBe(200);
  expect(core.replaceIdentity).toHaveBeenCalledTimes(1);
  expect((await post('/identity/pair', {})).status).toBe(401);
  expect(core.startIdentityPairing).not.toHaveBeenCalled();
  const pair = await post('/identity/pair', fields);
  expect(pair.headers.get('cache-control')).toBe('no-store');
  expect(await pair.text()).toContain('nostrconnect://test');
  core.finishIdentityPairing.mockResolvedValueOnce(false);
  expect(await (await post('/identity/finish', { ...fields, id: 'pair-id' })).text()).toContain('Waiting for signer');
  expect((await post('/identity/finish', { ...fields, id: 'pair-id' })).status).toBe(200);
  expect(core.finishIdentityPairing).toHaveBeenCalledWith('pair-id');
});
