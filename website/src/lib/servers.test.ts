import { describe, expect, it } from 'vitest';
import { npubEncode, nprofileEncode } from 'nostr-tools/nip19';
import { DEFAULT_RELAYS } from '../../../napplet/src/address';
import { pajaIntentLink, printOpenUri } from '../../../napplet/src/intent';
import {
  ACTIVE_SERVER_KEY,
  SERVERS_KEY,
  ServerStore,
  addServer,
  connectLink,
  connectTarget,
  loadServers,
  parseServerInput,
  serverLabel,
} from './servers';

const pubkey = 'a'.repeat(64);
const other = 'b'.repeat(64);
const relays = ['wss://relay.example.com'];
const nprofile = nprofileEncode({ pubkey, relays });

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('parseServerInput', () => {
  it('reads nprofiles with their relays', () => {
    expect(parseServerInput(nprofile)).toEqual({ pubkey, relays });
    expect(parseServerInput(`nostr:${nprofile}`)).toEqual({ pubkey, relays });
  });

  it('gives npubs and hex keys the default relays', () => {
    expect(parseServerInput(npubEncode(pubkey))).toEqual({ pubkey, relays: DEFAULT_RELAYS });
    expect(parseServerInput(`  ${pubkey.toUpperCase()} `)).toEqual({ pubkey, relays: DEFAULT_RELAYS });
  });

  it('reads share links', () => {
    expect(parseServerInput(`https://print.example/connect#server=${nprofile}`).pubkey).toBe(pubkey);
    expect(parseServerInput(`https://print.example/connect?server=${nprofile}`).pubkey).toBe(pubkey);
    expect(parseServerInput(printOpenUri(nprofile)).pubkey).toBe(pubkey);
    expect(parseServerInput(pajaIntentLink(nprofile)).pubkey).toBe(pubkey);
    expect(parseServerInput(connectLink({ pubkey, relays }, 'https://print.example/app/')).pubkey).toBe(pubkey);
  });

  it('refuses anything else with a readable message', () => {
    expect(() => parseServerInput('')).toThrow(/nprofile/);
    expect(() => parseServerInput('hello')).toThrow(/nprofile/);
    expect(() => parseServerInput('https://example.com/')).toThrow(/does not name a print server/);
  });
});

describe('connectTarget', () => {
  it('prefers the query, then the hash', () => {
    expect(connectTarget(`?server=${nprofile}`, '')).toBe(nprofile);
    expect(connectTarget('', `#server=${nprofile}`)).toBe(nprofile);
    expect(connectTarget('', '')).toBe('');
  });
});

describe('server list', () => {
  it('adds, updates relays in place and keeps names', () => {
    let list = addServer([], { pubkey, relays }, ' Office\nprinter ', 1);
    list = addServer(list, { pubkey: other }, '', 2);
    expect(list.map((s) => s.pubkey)).toEqual([pubkey, other]);
    expect(list[0]).toEqual({ pubkey, relays, name: 'Office printer', added: 1 });
    expect(list[1].relays).toEqual(DEFAULT_RELAYS);
    list = addServer(list, { pubkey, relays: ['wss://new.example.com'] }, '', 3);
    expect(list[0]).toEqual({ pubkey, relays: ['wss://new.example.com'], name: 'Office printer', added: 1 });
    expect(serverLabel(list[1])).toBe('Server bbbbbb');
  });

  it('drops malformed and duplicate entries when loading', () => {
    const storage = memoryStorage({
      [SERVERS_KEY]: JSON.stringify([
        { pubkey, relays, name: 'A', added: 1 },
        { pubkey, relays, name: 'dup', added: 2 },
        { pubkey: 'nope', relays, name: '', added: 1 },
        null,
      ]),
    });
    expect(loadServers(storage)).toEqual([{ pubkey, relays, name: 'A', added: 1 }]);
    expect(loadServers(memoryStorage({ [SERVERS_KEY]: '{not json' }))).toEqual([]);
  });

  it('persists the list and the active server', () => {
    const storage = memoryStorage();
    const store = new ServerStore(storage);
    let changes = 0;
    store.subscribe(() => changes++);

    store.add(nprofile, 'Office');
    store.add(npubEncode(other));
    expect(store.getSnapshot().active).toBe(pubkey);
    store.setActive(other);
    store.rename(other, 'Home');
    expect(changes).toBe(4);

    const reloaded = new ServerStore(storage);
    expect(reloaded.getSnapshot()).toEqual(store.getSnapshot());
    expect(storage.data.get(ACTIVE_SERVER_KEY)).toBe(other);
    expect(reloaded.getSnapshot().servers.map(serverLabel)).toEqual(['Office', 'Home']);

    reloaded.remove(other);
    expect(reloaded.getSnapshot().active).toBe(pubkey);
    reloaded.remove(pubkey);
    expect(reloaded.getSnapshot()).toEqual({ servers: [], active: undefined });
    expect(storage.data.has(ACTIVE_SERVER_KEY)).toBe(false);
  });
});
