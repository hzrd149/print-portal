// Kind words for what goes wrong between this browser, the user's signer and a
// print server. The server's own error texts are listed in specs/cvm-print-portal.md.
import { errorText } from '@print-portal/client/jobs';

export type ProblemKind = 'invite' | 'allowlist' | 'unreachable' | 'signer' | 'identity' | 'busy' | 'unknown';

export interface Problem {
  kind: ProblemKind;
  /** One short sentence for a heading or a toast. */
  title: string;
  /** What it means and what to try. */
  hint: string;
  /** The original error text, for a details line. */
  detail: string;
}

const rules: [RegExp, ProblemKind, string, string][] = [
  [
    /invite expired/i,
    'invite',
    'This invite has expired',
    'Guest access to this server has ended. Ask the owner for a new invite.',
  ],
  [
    /invite ended/i,
    'invite',
    'The owner ended this invite',
    'Guest access to this server has ended. Ask the owner for a new invite.',
  ],
  [
    /invite used up/i,
    'invite',
    'This invite has no prints left',
    'You have used every print it allowed. Ask the owner for a new invite.',
  ],
  [
    /not enabled on this server/i,
    'allowlist',
    "This account isn't on this server's allowlist",
    "Ask the server's owner to add your npub, or switch to an account they already added.",
  ],
  [
    /timed? ?out|timeout|could not connect|failed to connect|websocket|relay|network|fetch/i,
    'unreachable',
    "Couldn't reach the print server",
    'It may be offline, or its relays may be busy. Check the address and try again in a moment.',
  ],
  [
    // CEP-75: AUTHORIZATION_DECLINED from the client (only against a server that
    // requires CEP-75; an optional one falls back to the legacy proof), or a
    // -32044 "Authorization Required", which answers an invalid presented
    // authorization or comes from a third-party server in `required` mode. In
    // optional mode a declined renewal just lets the binding expire, and the
    // next call gets `Sign in again`.
    /could not authorize this connection|did not authorize this connection|authorization required|-32044/i,
    'signer',
    "Your signer couldn't authorize this connection",
    "Approve the Print Portal sign-in request in your signer, and check that this device's clock is right, then try again.",
  ],
  [
    /signer|reject|denied|cancel|user canceled|abort|extension/i,
    'signer',
    "Your signer didn't sign the login",
    'Approve the "Print Portal login" request in your signer, then try again.',
  ],
  [
    /unexpected server identity|another session/i,
    'identity',
    "The server didn't prove who it is",
    'Something answered for this server with another key. Check the address you saved.',
  ],
  [
    /shutting down|too many pending logins/i,
    'busy',
    'The print server is busy',
    'It is restarting or handling many sign-ins. Try again in a minute.',
  ],
];

export function describeProblem(error: unknown): Problem {
  const detail = errorText(error);
  for (const [pattern, kind, title, hint] of rules) {
    if (pattern.test(detail)) return { kind, title, hint, detail };
  }
  return { kind: 'unknown', title: 'Something went wrong', hint: 'Try again in a moment.', detail };
}
