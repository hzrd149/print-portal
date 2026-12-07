import { TERMINAL_JOB_STATUSES } from '../../napplet/src/protocol.ts';
import { adminAsset } from './admin-assets.ts';

export interface AdminSnapshot {
  npub: string;
  dataDir: string;
  servers: readonly { pubkey: string; name: string; error?: string | null }[];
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
  refresh(server: string): unknown;
  configurePrinter(id: string, enabled: boolean, name: string): unknown;
  replaceIdentity(secret: string): unknown;
  cancelJob(id: number): unknown;
}

const SESSION_SECONDS = 12 * 60 * 60;

function escape(value: string | number) {
  return Bun.escapeHTML(String(value));
}

function diagnostic(label: string, message?: string | null) {
  if (!message) return '';
  // Signer failures can quote an nsec, raw key or a remote signer connection string.
  const sensitive = /nsec1|bunker:|nostrconnect:|[a-f0-9]{64}|secret|private[\s_-]*key|token|password/i.test(message);
  return `<p>${label}: ${sensitive ? 'Details withheld because they may contain credentials.' : escape(message)}</p>`;
}

function response(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ...headers,
    },
  });
}

function page(content: string) {
  return `<!doctype html><html lang="en" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles"><title>Print Portal gateway</title></head><body><main><header><p>Print Portal</p><h1>Gateway</h1></header>${content}</main></body></html>`;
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
  const names = new Map(state.servers.map((s) => [s.pubkey, s.name]));
  const servers = state.servers
    .map(
      (s) => `<li>${escape(s.name)} <code>${escape(s.pubkey)}</code>
    ${diagnostic('Server error', s.error)}
    ${form('refresh', idField(s.pubkey), 'Refresh queues')}</li>`,
    )
    .join('');
  const printers = state.printers
    .map(
      (p) => `<li><strong>${escape(p.name)}</strong>
    — ${escape(names.get(p.server) || p.server)} / ${escape(p.queue)} <code>${escape(p.server)}</code>
    <p><span class="badge">${p.enabled ? 'Exposed' : 'Unexposed'}</span> <span class="badge${p.ready ? ' ready' : ''}">${p.ready ? 'Ready' : 'Unavailable'}</span></p>
    <label>Printer URI <input readonly value="${escape(p.uri)}"></label>
    ${form(
      'printer',
      idField(p.id) +
        `<label>Display name <input name="name" required value="${escape(p.name)}"></label>
    <label><input type="checkbox" name="enabled" value="yes"${p.enabled ? ' checked' : ''}> Expose printer</label>`,
      'Save printer',
    )}</li>`,
    )
    .join('');
  const jobs = state.jobs
    .map(
      (j) => `<li>Job ${escape(j.id)} · ${escape(j.printer)} · ${escape(j.status)}
    ${j.uuid ? `<code>${escape(j.uuid)}</code>` : ''}
    ${j.created ? escape(new Date(j.created * 1000).toUTCString()) : ''}
    ${diagnostic('Reason', j.reason)}
    ${TERMINAL_JOB_STATUSES.includes(j.status) ? '' : form('cancel', idField(j.id), 'Cancel job')}</li>`,
    )
    .join('');
  return page(`<nav><a href="#printers">Printers</a> · <a href="#servers">Servers</a> · <a href="#jobs">Jobs</a> · <a href="#settings">Settings</a></nav>
    ${form('dashboard', '', 'Refresh dashboard')}
    <section id="printers"><h2>Printers</h2>${printers ? `<ul>${printers}</ul>` : 'No queues discovered.'}</section>
    <section id="servers"><h2>Servers</h2><ul>${servers}</ul>${form(
      'server',
      '<label>Server address <input name="address" required></label> <label>Name <input name="name" required></label>',
      'Add server',
    )}</section>
    <section id="jobs"><h2>Jobs</h2>${jobs ? `<ul>${jobs}</ul>` : 'No jobs.'}</section>
    <section id="settings"><h2>Settings</h2><label>Gateway npub <input readonly value="${escape(state.npub)}"></label>
    <p>Storage location: <code>${escape(state.dataDir)}</code></p>
    <p>Drain active jobs before replacing the identity. Authorize the replacement on each print server.</p>
    ${form('identity', '<label>New nsec or bunker URI <input type="password" name="secret" autocomplete="off" required></label>', 'Replace identity')}
    ${form('logout', '', 'Sign out')}</section>`);
}

export function createAdminHandler(core: AdminCore, origin: string, setupCode: string) {
  const site = new URL(origin);
  if (
    !['127.0.0.1', '[::1]', 'localhost'].includes(site.hostname) ||
    !['http:', 'https:'].includes(site.protocol) ||
    site.origin !== origin ||
    !setupCode.trim()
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
    if (session && session.expires <= Date.now()) session = undefined;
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
      if (!setupCode || data.get('code') !== setupCode) return response('Invalid or used setup code', 403);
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
        case '/refresh':
          if (!id) return notice(current, 'Missing server', 400);
          await core.refresh(id);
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
        case '/cancel':
          if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
            return notice(current, 'Invalid job ID', 400);
          await core.cancelJob(Number(id));
          break;
        case '/logout':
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
