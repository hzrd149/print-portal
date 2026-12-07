import { TERMINAL_JOB_STATUSES } from '../../napplet/src/protocol.ts';
import { adminAsset } from './admin-assets.ts';

export interface AdminSnapshot {
  npub: string;
  dataDir: string;
  sharing: { address: string; addresses: string[]; origin: string; error?: string };
  servers: readonly { pubkey: string; name: string; error?: string | null; refreshing?: boolean }[];
  printers: readonly {
    id: string;
    server: string;
    queue: string;
    name: string;
    enabled: boolean;
    ready: boolean;
    uri: string;
  }[];
  jobs: readonly {
    id: number;
    printer: string;
    status: string;
    uuid?: string;
    created?: number;
    reason?: string | null;
  }[];
}

export interface AdminCore {
  snapshot(): AdminSnapshot | Promise<AdminSnapshot>;
  addServer(address: string, name: string): unknown;
  renameServer(server: string, name: string): unknown;
  removeServer(server: string): Promise<boolean> | boolean;
  setSharing(address: string): string | undefined;
  publicCertificate(): string | undefined;
  refresh(server: string): unknown;
  configurePrinter(id: string, enabled: boolean, name: string): unknown;
  replaceIdentity(secret?: string): unknown;
  startIdentityPairing(): { uri: string; id: string };
  finishIdentityPairing(id: string): Promise<boolean>;
  cancelIdentityPairing(): void;
  cancelJob(id: number): unknown;
}

const SESSION_SECONDS = 12 * 60 * 60;

function escape(value: string | number) {
  return Bun.escapeHTML(String(value));
}

function displayName(value: string, fallback: string) {
  return !value.trim() || /^(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value.trim())
    ? fallback
    : value;
}

function diagnostic(label: string, message?: string | null) {
  if (!message) return '';
  // Signer failures can quote an nsec, raw key or a remote signer connection string.
  const sensitive = /nsec1|nbunksec1|bunker:|nostrconnect:|[a-f0-9]{64}|secret|private[\s_-]*key|token|password/i.test(
    message,
  );
  return `<p>${label}: ${sensitive ? 'Details withheld because they may contain credentials.' : escape(message)}</p>`;
}

function response(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ...headers,
    },
  });
}

function page(content: string) {
  return `<!doctype html><html lang="en" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles"><link rel="icon" type="image/svg+xml" href="/icon"><title>Print Portal gateway</title></head><body><main><header><p>Print Portal</p><h1>Gateway</h1></header>${content}</main></body></html>`;
}

interface Session {
  token: string;
  csrf: string;
  expires: number;
}

// Cookies are shared between localhost ports. Keep both tokens in POST bodies.
function sessionForm(session: Session, action: string, fields: string, submit: string) {
  return `<form method="post" action="/${action}" autocomplete="off"><input type="hidden" name="session" value="${session.token}"><input type="hidden" name="csrf" value="${session.csrf}">${fields} <button>${submit}</button></form>`;
}

function dashboard(state: AdminSnapshot, session: Session) {
  function form(action: string, fields: string, submit: string) {
    return sessionForm(session, action, fields, submit);
  }
  function idField(id: string | number) {
    return `<input type="hidden" name="id" value="${escape(id)}">`;
  }
  const names = new Map(state.servers.map((s) => [s.pubkey, displayName(s.name, 'Print server')]));
  const identifiers = [
    ...state.servers.map((s) => `Server ${names.get(s.pubkey)}: ${s.pubkey}`),
    ...state.printers.map(
      (p) => `Printer ${displayName(p.name, 'Printer')} on ${names.get(p.server) ?? 'Unknown server'}: ${p.id}`,
    ),
    ...state.jobs.filter((j) => j.uuid).map((j) => `Job ${j.id}: ${j.uuid}`),
  ].join('\n');
  const servers = state.servers
    .map((s, i) => {
      const name = escape(names.get(s.pubkey)!);
      const id = `server-options-${i}`;
      const status = s.refreshing ? 'Checking…' : s.error ? 'Needs attention' : 'Connected';
      const queues = state.printers.filter((p) => p.server === s.pubkey);
      return `<li class="server-row"><strong>${name}</strong>
        <span class="badge${status === 'Connected' ? ' ready' : ''}">${status}</span>
        <button type="button" commandfor="${id}" command="show-modal" aria-label="Options for ${name}">Options</button>
        <dialog id="${id}" aria-labelledby="${id}-title">
          <h3 id="${id}-title">${name} options</h3>
          <p>${status} · ${queues.filter((p) => p.enabled).length} of ${queues.length} printers exposed</p>
          ${diagnostic('Server error', s.error)}
          ${form('rename', idField(s.pubkey) + `<label>Server name <input name="name" required value="${name}"></label>`, 'Save name')}
          ${form('refresh', idField(s.pubkey), 'Refresh queues')}
          ${form('confirmremove', idField(s.pubkey), 'Remove server…')}
          <button type="button" commandfor="${id}" command="close">Close</button>
        </dialog></li>`;
    })
    .join('');
  const printers = state.printers
    .map(
      (p) => `<li><strong>${escape(displayName(p.name, 'Printer'))}</strong>
    — ${escape(names.get(p.server) ?? 'Unknown server')} / ${escape(displayName(p.queue, 'Print queue'))}
    <p><span class="badge">${p.enabled ? 'Exposed' : 'Unexposed'}</span> <span class="badge${p.ready ? ' ready' : ''}">${p.ready ? 'Ready' : 'Unavailable'}</span></p>
    <details><summary>Printer addresses for setup</summary><label>Printer URI <input readonly value="${escape(p.uri)}"></label>
    ${state.sharing.origin && p.enabled ? `<label>LAN printer URI <input readonly value="${escape(state.sharing.origin)}/printers/${encodeURIComponent(p.id)}"></label>` : ''}
    </details>
    ${form(
      'printer',
      idField(p.id) +
        `<label>Display name <input name="name" required value="${escape(displayName(p.name, 'Printer'))}"></label>
    <label><input type="checkbox" name="enabled" value="yes"${p.enabled ? ' checked' : ''}> Expose printer</label>`,
      'Save printer',
    )}</li>`,
    )
    .join('');
  const jobs = state.jobs
    .map(
      (j) => `<li>Job ${escape(j.id)} · ${escape(displayName(j.printer, 'Printer'))} · ${escape(j.status)}
    ${j.created ? escape(new Date(j.created * 1000).toUTCString()) : ''}
    ${diagnostic('Reason', j.reason)}
    ${TERMINAL_JOB_STATUSES.includes(j.status) ? '' : form('cancel', idField(j.id), 'Cancel job')}</li>`,
    )
    .join('');
  return page(`${form('dashboard', '', 'Refresh dashboard')}
    <section id="printers"><h2>Printers</h2>${printers ? `<ul>${printers}</ul>` : 'No queues discovered.'}</section>
    <section id="servers"><h2>Servers</h2><ul>${servers}</ul>${form(
      'server',
      '<label>Server address <input name="address" required></label> <label>Name <input name="name" required></label>',
      'Add server',
    )}</section>
    <section id="jobs"><h2>Jobs</h2>${jobs ? `<ul>${jobs}</ul>` : 'No jobs.'}</section>
    <section id="settings"><h2>Settings</h2>
    <details class="setting"><summary>Printer sharing <span class="badge">${state.sharing.address ? `Local computer and LAN (${escape(state.sharing.address)})` : 'This computer only'}</span></summary>
    ${diagnostic('Sharing', state.sharing.error)}
    ${
      state.sharing.address
        ? form('certificate', '', 'Download public LAN certificate') +
          form('sharing', '', 'Switch to this computer only')
        : state.sharing.addresses.length
          ? form(
              'sharing',
              `<label>LAN address <select name="address">${state.sharing.addresses.map((a) => `<option>${escape(a)}</option>`).join('')}</select></label>
      <p>Share every exposed printer. Computers with the printing password can print, see jobs and cancel them.</p>`,
              'Enable LAN printing',
            )
          : '<p>No private IPv4 LAN interface is available.</p>'
    }
    </details>
    <details class="setting"><summary>Gateway identity</summary>
    <label>Public address (npub) <input readonly value="${escape(state.npub)}"></label>
    <p>Give this address to the print server owner to authorize the gateway.</p>
    <details><summary>Change identity</summary>
    <p>Finish active jobs first. The new identity needs access to each print server.</p>
    ${form('identity', '<label>New nsec, nbunksec or bunker URI <input type="password" name="secret" autocomplete="off" required></label>', 'Replace identity')}
    ${form('identity/generate', '<label><input type="checkbox" name="confirm" value="yes" required> Replace the current identity with a new local key</label>', 'Generate new nsec')}
    ${form('identity/pair', '', 'Pair with a remote signer')}
    </details></details>
    <details class="setting"><summary>Storage and diagnostics</summary>
    <p>Storage location: <code>${escape(state.dataDir)}</code></p>
    ${
      identifiers
        ? `<label>Diagnostic IDs · Select and copy for support.
    <textarea readonly rows="5" spellcheck="false">${escape(identifiers)}</textarea></label>`
        : ''
    }
    </details>
    ${form('logout', '', 'Sign out')}</section>`);
}

export function createAdminHandler(core: AdminCore, origin: string, setupCode: string) {
  const site = new URL(origin);
  setupCode = setupCode.trim();
  if (
    !['127.0.0.1', '[::1]', 'localhost'].includes(site.hostname) ||
    !['http:', 'https:'].includes(site.protocol) ||
    site.origin !== origin ||
    !setupCode
  ) {
    throw new Error('A canonical loopback origin and a terminal setup code are required');
  }
  let session: Session | undefined;
  function notice(current: Session, message: string, status: number) {
    return response(page(`${message} ${sessionForm(current, 'dashboard', '', 'Return to dashboard')}`), status);
  }
  async function showDashboard(current: Session) {
    try {
      return response(dashboard(await core.snapshot(), current));
    } catch {
      return notice(current, 'Gateway status unavailable.', 503);
    }
  }
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.origin !== origin || request.headers.get('host') !== site.host) return response('Forbidden', 403);
    if (session && session.expires <= Date.now()) {
      core.cancelIdentityPairing();
      session = undefined;
    }
    if (request.method === 'GET') {
      if (url.pathname !== '/') return (await adminAsset(url.pathname)) ?? response('Not found', 404);
      return response(
        page(
          setupCode
            ? `<section><h2>Operator sign-in</h2><p>Enter the one-time code printed in your gateway terminal.</p><form method="post" action="/login"><label>Terminal setup code
           <input name="code" type="password" required autocomplete="off"></label> <button>Sign in</button></form></section>`
            : 'This code has been used. Restart the gateway for a new terminal code.',
        ),
      );
    }
    if (request.method !== 'POST') return response('Method not allowed', 405, { Allow: 'GET, POST' });
    if (request.headers.get('origin') !== origin) return response('Forbidden', 403);
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return response('Expected form data', 415);
    }
    const body = await request.text().catch(() => null);
    if (body === null || body.length > 16384) return response('Invalid form', 400);
    const data = new URLSearchParams(body);
    if (url.pathname === '/login') {
      if (!setupCode || data.get('code')?.trim() !== setupCode) return response('Invalid or used setup code', 403);
      setupCode = '';
      session = { token: crypto.randomUUID(), csrf: crypto.randomUUID(), expires: Date.now() + SESSION_SECONDS * 1000 };
      return showDashboard(session);
    }
    if (!session || session.expires <= Date.now() || data.get('session') !== session.token)
      return response('Sign in required', 401);
    if (data.get('csrf') !== session.csrf) return response('Forbidden', 403);
    const current = session;
    const id = data.get('id')?.trim();
    const name = data.get('name')?.trim();
    try {
      switch (url.pathname) {
        case '/dashboard':
          break;
        case '/server': {
          const address = data.get('address')?.trim();
          if (!address || !name) return notice(current, 'Enter a server address and name', 400);
          await core.addServer(address, name);
          break;
        }
        case '/rename':
          if (!id || !name) return notice(current, 'Enter a server name.', 400);
          await core.renameServer(id, name);
          break;
        case '/refresh':
          if (!id) return notice(current, 'Missing server', 400);
          await core.refresh(id);
          break;
        case '/sharing': {
          const password = core.setSharing(data.get('address')?.trim() ?? '');
          if (password)
            return notice(
              current,
              `LAN printing enabled. Username: <code>print</code>. Password (shown once): <code>${escape(password)}</code>. Install the public LAN certificate on each client.`,
              200,
            );
          break;
        }
        case '/certificate': {
          const cert = core.publicCertificate();
          if (!cert) return notice(current, 'LAN sharing is off.', 404);
          return new Response(cert, {
            headers: {
              'Content-Type': 'application/x-pem-file',
              'Content-Disposition': 'attachment; filename="gateway-lan.crt"',
              'Cache-Control': 'no-store',
            },
          });
        }
        case '/confirmremove': {
          const server = (await core.snapshot()).servers.find((s) => s.pubkey === id);
          if (!server) return notice(current, 'Server not found.', 404);
          return response(
            page(`<section><h2>Remove ${escape(displayName(server.name, 'Print server'))}?</h2>
            <p>Its printers will no longer be available through this gateway. Completed job history is kept.</p>
            ${sessionForm(current, 'remove', `<input type="hidden" name="id" value="${escape(server.pubkey)}">`, 'Remove server')}
            ${sessionForm(current, 'dashboard', '', 'Keep server')}</section>`),
          );
        }
        case '/remove':
          if (!id) return notice(current, 'Missing server', 400);
          if (!(await core.removeServer(id)))
            return notice(current, 'Finish or cancel active jobs on this server before removing it.', 409);
          break;
        case '/printer':
          if (!id || !name) return notice(current, 'Missing printer or display name', 400);
          await core.configurePrinter(id, data.get('enabled') === 'yes', name);
          break;
        case '/identity': {
          const secret = data.get('secret')?.trim();
          if (!secret) return notice(current, 'Missing identity credential', 400);
          await core.replaceIdentity(secret);
          break;
        }
        case '/identity/generate':
          if (data.get('confirm') !== 'yes') return notice(current, 'Confirm identity replacement.', 400);
          await core.replaceIdentity();
          break;
        case '/identity/pair': {
          const { uri, id } = core.startIdentityPairing();
          return response(
            page(`<h2>Pair a remote signer</h2><p>Copy this link into your signer and approve the gateway within five minutes.</p>
            <label>Pairing link <input readonly value="${escape(uri)}"></label>
            ${sessionForm(current, 'identity/finish', `<input type="hidden" name="id" value="${escape(id)}">`, 'Finish pairing and replace identity')}
            ${sessionForm(current, 'identity/cancel', '', 'Cancel pairing')}`),
          );
        }
        case '/identity/finish':
          if (!id) return notice(current, 'Missing pairing.', 400);
          if (!(await core.finishIdentityPairing(id)))
            return response(
              page(`Waiting for signer approval.
            ${sessionForm(current, 'identity/finish', `<input type="hidden" name="id" value="${escape(id)}">`, 'Finish pairing and replace identity')}
            ${sessionForm(current, 'identity/cancel', '', 'Cancel pairing')}`),
            );
          break;
        case '/identity/cancel':
          core.cancelIdentityPairing();
          break;
        case '/cancel':
          if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
            return notice(current, 'Invalid job ID', 400);
          await core.cancelJob(Number(id));
          break;
        case '/logout':
          core.cancelIdentityPairing();
          session = undefined;
          return response('', 303, { Location: '/' });
        default:
          return response('Not found', 404);
      }
    } catch {
      // Adapter errors may quote a submitted signing credential.
      return notice(current, 'The gateway could not complete this action.', 409);
    }
    return showDashboard(current);
  };
}
