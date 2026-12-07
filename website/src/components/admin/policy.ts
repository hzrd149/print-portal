// Who may change what on the admin pages. Pure, so it is unit-tested.
import type { Account } from '../../../../napplet/src/protocol';

/** Rows per page for every paged admin tool. */
export const PAGE_SIZE = 50;

/** What the owner may change on an account: never disable, demote or remove the owner. */
export function accountProtections(account: Pick<Account, 'owner'>) {
  const owner = !!account.owner;
  return { canDisable: !owner, canDemote: !owner, canRemove: !owner };
}

export const OWNER_LOCK = 'The server owner always stays enabled and an admin.';

/** Whether this admin may change `row`'s printer grants (only the owner changes the owner's). */
export const canEditGrants = (row: Pick<Account, 'owner'>, isOwner: boolean) => !row.owner || isOwner;

/** `record` without `key`. */
export function without<T extends Record<string, unknown>>(record: T, key: string): T {
  const out = { ...record };
  delete out[key];
  return out;
}
