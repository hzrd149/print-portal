// Every account key on the server, for the owner and actor pickers. The
// server lists accounts 50 at a time (`admin_printers_list`), so this pages
// until a short page, up to a cap; past it, the pickers still take a pasted key.
import { useQuery } from '@tanstack/react-query';
import type { PrinterAccess, PrinterStats } from '../../../../napplet/src/protocol';
import { toolKey } from '@/hooks/useTool';
import { useServer } from '@/hooks/useServers';

/** Accounts per `admin_printers_list` page. */
export const ACCOUNT_PAGE = 50;
/** The most accounts the pickers list. */
export const MAX_PICKER_ACCOUNTS = 1000;

type Page = { printers: PrinterStats[]; users: PrinterAccess[] };

/** Fetch account pages through `call` until a short page or `max` accounts. */
export async function allAccountKeys(call: (offset: number) => Promise<Page>, max = MAX_PICKER_ACCOUNTS) {
  const keys: string[] = [];
  for (let offset = 0; offset < max; offset += ACCOUNT_PAGE) {
    const { users } = await call(offset);
    keys.push(...users.map((u) => u.pubkey));
    if (users.length < ACCOUNT_PAGE) return { keys, complete: true };
  }
  return { keys: keys.slice(0, max), complete: false };
}

/** The active server's account keys, cached under `admin_printers_list` so grant changes refresh it. */
export function useAccountKeys() {
  const server = useServer();
  const client = server.client;
  const query = useQuery({
    queryKey: toolKey(server.server?.pubkey ?? '', server.user ?? '', 'admin_printers_list', { all: true }),
    enabled: !!client,
    queryFn: () => allAccountKeys((offset) => client!.call<Page>('admin_printers_list', { offset })),
  });
  return { keys: query.data?.keys ?? [], complete: query.data?.complete ?? true };
}
