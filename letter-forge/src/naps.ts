/**
 * The NAP domains letter-forge asks the shell for. The manifest's `requires`
 * and `optional` lists (vite.config.ts) and the unsupported-shell notice
 * (ui/App.tsx) both read these. Pure: no `@napplet/sdk` imports.
 */
export interface Nap {
  domain: string;
  name: string;
  /** What letter-forge uses it for; for optional domains, also what happens without it. */
  use: string;
}

/** Without these, drafts cannot be kept. */
export const REQUIRED_NAPS: readonly Nap[] = [
  { domain: 'storage', name: 'NAP-STORAGE', use: 'Keeps your letter drafts between visits.' },
];

/** Letter-forge works without these, with the stated fallback. */
export const OPTIONAL_NAPS: readonly Nap[] = [
  {
    domain: 'cvm',
    name: 'NAP-CVM',
    use: "Prints on a Print Portal server. Without it, use the browser's print or download the PDF.",
  },
  {
    domain: 'identity',
    name: 'NAP-IDENTITY',
    use: 'Signs in to the print server and fills in your npub. Without it, server printing is off.',
  },
  {
    domain: 'outbox',
    name: 'NAP-OUTBOX',
    use: "Publishes your signed login proof to the print server's relays. Without it, server printing is off.",
  },
  {
    domain: 'upload',
    name: 'NAP-UPLOAD',
    use: 'Keeps your pictures and fonts encrypted on your file host, so drafts fit in storage. Without it, they are stored on this device, which fits only a few.',
  },
  {
    domain: 'fs',
    name: 'NAP-FS',
    use: 'Saves the PDF and opens pictures and fonts through the shell. Without it, the browser download and file picker are used.',
  },
  { domain: 'common', name: 'NAP-COMMON', use: 'Adds your profile name and picture. Without it, type them in.' },
  {
    domain: 'resource',
    name: 'NAP-RESOURCE',
    use: 'Loads your uploaded pictures and fonts back into a draft. Without it, uploaded pictures cannot be shown.',
  },
  {
    domain: 'theme',
    name: 'NAP-THEME',
    use: "Follows the shell's light or dark theme. Without it, the system setting is used.",
  },
];

export const domains = (naps: readonly Nap[]) => naps.map((nap) => nap.domain);
