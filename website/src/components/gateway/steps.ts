// The gateway setup steps, shared by the landing page's #gateway section and
// the in-app "Print from your computer" dialog, so the two cannot drift.
// Commands, ports and labels come from gateway/README.md and gateway/src;
// tests/guidance.test.mjs checks them against the gateway's code.
import { REPO_URL } from '../landing/links';

/** The gateway's own guide on GitHub. */
export const GATEWAY_README_URL = `${REPO_URL}/blob/master/gateway/README.md`;

/** The default loopback ports (`--ipp-port`, `--admin-port` in gateway/src/config.ts). */
export const GATEWAY_IPP_PORT = 8631;
export const GATEWAY_ADMIN_PORT = 8632;
export const OPERATOR_PORTAL_URL = `http://127.0.0.1:${GATEWAY_ADMIN_PORT}`;

/** The local CUPS queue name the snippet creates. Any unused name works. */
export const LOCAL_QUEUE = 'print-portal';

export const GATEWAY_RUN = `# On Linux, with Bun 1.4.5 and git
git clone ${REPO_URL}.git
cd napplet-print-portal
bun install --frozen-lockfile

# Leave it running; note the portal URL and setup code it prints
bun gateway`;

export const GATEWAY_ADD_PRINTER = `# Paste the printer URI from the operator portal
uri='ipp://127.0.0.1:${GATEWAY_IPP_PORT}/printers/…'
lpadmin -p ${LOCAL_QUEUE} -E -v "$uri" -m everywhere

# A real job: this one prints on paper
lp -d ${LOCAL_QUEUE} document.pdf`;

/** Labels of the gateway's operator portal that the steps name, in bold. */
export const GATEWAY_UI_LABELS = [
  'Operator portal',
  'Terminal setup code',
  'Public address (npub)',
  'Server address',
  'Add server',
  'Expose printer',
  'Printer URI',
] as const;

export type GatewayStepId = 'run' | 'sign-in' | 'access' | 'server' | 'printer';

export interface GatewayStep {
  id: GatewayStepId;
  title: string;
  /** Plain text; `**label**` marks a label of the operator portal. */
  body: string;
  code?: { label: string; code: string };
}

export const GATEWAY_STEPS: readonly GatewayStep[] = [
  {
    id: 'run',
    title: 'Start the gateway',
    body: 'Run it from a checkout on the Linux computer you print from. Both of its listeners stay on 127.0.0.1. `bun gateway --help` lists the options: another data directory or other ports.',
    code: { label: 'Install and start the gateway', code: GATEWAY_RUN },
  },
  {
    id: 'sign-in',
    title: 'Open the operator portal',
    body: `Open the **Operator portal** URL from the terminal (${OPERATOR_PORTAL_URL} by default) and enter the one-time **Terminal setup code**. On a headless machine, forward port ${GATEWAY_ADMIN_PORT} over SSH first.`,
  },
  {
    id: 'access',
    title: 'Get the gateway an account',
    body: 'The gateway signs in as its own Nostr identity, not as you. Copy its **Public address (npub)** from Settings and ask the server’s owner to add it as an account and grant it a printer. You can pair a remote signer there instead of the generated key.',
  },
  {
    id: 'server',
    title: 'Add the print server',
    body: 'Under Servers, paste the **Server address** (the nprofile) with a name and choose **Add server**. Then, under Printers, tick **Expose printer** on each queue you want and save.',
  },
  {
    id: 'printer',
    title: 'Add it to your computer',
    body: 'Copy the printer’s **Printer URI** and add it to your local CUPS as a driverless queue (add sudo if CUPS asks for an admin). It then shows up in every app’s print dialog.',
    code: { label: 'Add the printer to CUPS', code: GATEWAY_ADD_PRINTER },
  },
];

/** Split a step body into plain text, `**labels**` and `` `code` ``. */
export function bodyParts(body: string): { text: string; kind: 'text' | 'label' | 'code' }[] {
  return body
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('**')
        ? { text: part.slice(2, -2), kind: 'label' as const }
        : part.startsWith('`')
          ? { text: part.slice(1, -1), kind: 'code' as const }
          : { text: part, kind: 'text' as const },
    );
}
