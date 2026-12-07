// Audit rows as human sentences ("Alice granted Bob access to office"). The
// `detail` column is untrusted text from the server, so everything parsed out
// of it is checked and clipped, and a row that does not parse still reads well.
import type { AuditEntry } from '../../../../napplet/src/protocol';
import { HEX64 } from '../../../../napplet/src/address';
import { shortJobId } from '@/components/jobs/job-model';
import { grantsOf, listText, plural } from './format';

/** One piece of a sentence: plain text, a person, a highlighted value or a job id. */
export type AuditToken =
  | { t: 'text'; v: string }
  | { t: 'user'; pubkey: string; possessive?: boolean }
  | { t: 'value'; v: string }
  | { t: 'job'; id: string };

/** The filters the audit page offers, with their labels. */
export const AUDIT_ACTIONS: { value: string; label: string; ownerOnly?: boolean }[] = [
  { value: 'grant', label: 'Printer granted' },
  { value: 'revoke', label: 'Printer revoked' },
  { value: 'cancel', label: 'Job cancelled' },
  { value: 'account', label: 'Account changed', ownerOnly: true },
  { value: 'invite', label: 'Invite created', ownerOnly: true },
  { value: 'remove', label: 'Account removed', ownerOnly: true },
];

const MAX_VALUE = 64;
const clip = (value: string) => {
  const clean = value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
  return clean.length > MAX_VALUE ? `${clean.slice(0, MAX_VALUE - 1)}…` : clean;
};

const text = (v: string): AuditToken => ({ t: 'text', v });
const value = (v: string): AuditToken => ({ t: 'value', v: clip(v) });

/** A person when the key is a real key, else the raw (clipped) target as a value. */
function who(target: string, possessive = false): AuditToken[] {
  if (HEX64.test(target)) return [{ t: 'user', pubkey: target.toLowerCase(), possessive }];
  return [value(target), ...(possessive ? [text("'s")] : [])];
}

interface AccountRow {
  admin?: number | boolean;
  enabled?: number | boolean;
  printers?: string;
  daily_jobs?: number;
}

interface AccountChange {
  create?: boolean;
  admin?: boolean;
  enabled?: boolean;
  printers?: string[];
  daily_jobs?: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const flag = (v: unknown) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : undefined);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const names = (v: unknown) =>
  Array.isArray(v) && v.every((p) => typeof p === 'string') ? (v as string[]).map(clip).filter(Boolean) : undefined;

/** `{ before, change }` from an `account` row, keeping only well-typed fields; null when it is not JSON. */
export function parseAccountDetail(detail: string): { before: AccountRow; change: AccountChange } | null {
  let json: unknown;
  try {
    json = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isObject(json)) return null;
  const b = isObject(json.before) ? json.before : {};
  const c = isObject(json.change) ? json.change : {};
  return {
    before: {
      admin: flag(b.admin),
      enabled: flag(b.enabled),
      printers: typeof b.printers === 'string' ? b.printers : undefined,
      daily_jobs: count(b.daily_jobs),
    },
    change: {
      create: c.create === true,
      admin: flag(c.admin),
      enabled: flag(c.enabled),
      printers: names(c.printers),
      daily_jobs: count(c.daily_jobs),
    },
  };
}

const quota = (n: number) => value(plural(n, 'job') + ' a day');

/** The clauses an `account` row describes, each a sentence fragment after the actor. */
function accountClauses(target: string, detail: string): AuditToken[][] {
  const parsed = parseAccountDetail(detail);
  if (!parsed) return [[text('changed '), ...who(target, true), text(' account')]];
  const { before, change } = parsed;
  if (change.create) {
    const clause = [text('added '), ...who(target)];
    const parts: AuditToken[] = [];
    if (change.daily_jobs !== undefined) parts.push(text(' with '), quota(change.daily_jobs));
    if (change.printers?.length) parts.push(text(' and access to '), value(listText(change.printers)));
    if (change.enabled === false) parts.push(text(', disabled for now'));
    return [[...clause, ...parts]];
  }
  const clauses: AuditToken[][] = [];
  if (change.admin !== undefined && change.admin !== flag(before.admin))
    clauses.push(
      change.admin
        ? [text('made '), ...who(target), text(' an admin')]
        : [text('removed '), ...who(target, true), text(' admin role')],
    );
  if (change.enabled !== undefined && change.enabled !== flag(before.enabled))
    clauses.push([text(change.enabled ? 'enabled ' : 'disabled '), ...who(target)]);
  if (change.daily_jobs !== undefined && change.daily_jobs !== before.daily_jobs)
    clauses.push(
      before.daily_jobs === undefined
        ? [text('set '), ...who(target, true), text(' quota to '), quota(change.daily_jobs)]
        : [
            text('changed '),
            ...who(target, true),
            text(' quota from '),
            value(String(before.daily_jobs)),
            text(' to '),
            value(String(change.daily_jobs)),
          ],
    );
  if (change.printers) {
    const had = new Set(grantsOf(before.printers).map(clip));
    const now = new Set(change.printers);
    const added = [...now].filter((p) => !had.has(p));
    const removed = [...had].filter((p) => !now.has(p));
    if (added.length) clauses.push([text('granted '), ...who(target), text(' access to '), value(listText(added))]);
    if (removed.length)
      clauses.push([text('revoked '), ...who(target, true), text(' access to '), value(listText(removed))]);
  }
  if (!clauses.length) return [[text('saved '), ...who(target, true), text(' account without changes')]];
  return clauses;
}

/** ", for 5 prints until Dec 11" from an invite row's JSON detail; nothing when it does not parse. */
function inviteLimits(detail: string): AuditToken[] {
  let limits: { max_jobs?: unknown; expires?: unknown };
  try {
    limits = JSON.parse(detail) as typeof limits;
  } catch {
    return [];
  }
  const out: AuditToken[] = [];
  if (Number.isSafeInteger(limits.max_jobs)) out.push(text(' for '), value(plural(limits.max_jobs as number, 'print')));
  if (Number.isSafeInteger(limits.expires))
    out.push(
      text(' until '),
      value(new Date(limits.expires as number).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })),
    );
  return out;
}

/** "a, b and c" over sentence fragments. */
function joinClauses(clauses: AuditToken[][]): AuditToken[] {
  const out: AuditToken[] = [];
  clauses.forEach((clause, i) => {
    if (i > 0) out.push(text(i === clauses.length - 1 ? ' and ' : ', '));
    out.push(...clause);
  });
  return out;
}

const CANCEL_RESULT: Record<string, string> = {
  'cancellation requested': 'asked the printer to cancel',
  cancelled: 'cancelled',
};

/** The sentence for one audit row, starting with the actor. */
export function describeAudit(entry: Pick<AuditEntry, 'actor' | 'action' | 'target' | 'detail'>): AuditToken[] {
  const actor = who(entry.actor);
  const detail = typeof entry.detail === 'string' ? entry.detail : '';
  const target = typeof entry.target === 'string' ? entry.target : '';
  switch (entry.action) {
    case 'grant':
      return [...actor, text(' granted '), ...who(target), text(' access to '), value(detail || 'a printer')];
    case 'revoke':
      return [...actor, text(' revoked '), ...who(target, true), text(' access to '), value(detail || 'a printer')];
    case 'remove':
      return [...actor, text(' removed '), ...who(target), text(' from the server')];
    case 'cancel': {
      const verb = CANCEL_RESULT[detail] ?? 'cancelled';
      const job: AuditToken = /^[0-9a-f-]{8,64}$/i.test(target) ? { t: 'job', id: target } : value(target);
      const tail = detail && !CANCEL_RESULT[detail] ? [text(' (now '), value(detail), text(')')] : [];
      return [...actor, text(` ${verb} job `), job, ...tail];
    }
    case 'account':
      return [...actor, text(' '), ...joinClauses(accountClauses(target, detail))];
    case 'invite':
      return [...actor, text(' invited '), ...who(target), ...inviteLimits(detail)];
    default:
      return [
        ...actor,
        text(' did '),
        value(entry.action || 'something'),
        ...(target ? [text(' to '), ...who(target)] : []),
      ];
  }
}

/** The sentence as plain text, with `nameOf` naming people (for tests and accessible labels). */
export function auditText(tokens: AuditToken[], nameOf: (pubkey: string) => string): string {
  return tokens
    .map((token) => {
      switch (token.t) {
        case 'text':
        case 'value':
          return token.v;
        case 'user':
          return nameOf(token.pubkey) + (token.possessive ? "'s" : '');
        case 'job':
          return shortJobId(token.id);
      }
    })
    .join('');
}
