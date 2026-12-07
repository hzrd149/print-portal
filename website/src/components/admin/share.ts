// Every link that hands a print server to someone else.
import { connectLink, serverNprofile, type SavedServer } from '@/lib/servers';
import { NAPPLET_NADDR, pajaIntentLink, printOpenUri } from '../../../../napplet/src/intent';

export interface ShareLinks {
  web: string;
  nprofile: string;
  paja: string;
  intent: string;
}

/** Every way to hand this server to someone. */
export function shareLinks(server: Pick<SavedServer, 'pubkey' | 'relays'>, base?: string): ShareLinks {
  const nprofile = serverNprofile(server);
  return {
    web: connectLink(server, base),
    nprofile,
    paja: pajaIntentLink(nprofile, NAPPLET_NADDR),
    intent: printOpenUri(nprofile),
  };
}
