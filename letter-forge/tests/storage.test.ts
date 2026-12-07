import { describe, expect, test } from 'bun:test';
import { emptyLetter, type Asset, type ImageElement, type Letter } from '../src/model.ts';
import { sha256Hex, toBase64 } from '../src/images.ts';
import {
  autosaver,
  createDraftStore,
  encryptedRemote,
  memoryStore,
  StorageFullError,
  type AssetRemote,
  type BlobHost,
  type SaveStatus,
} from '../src/storage.ts';

const asset = (seed: string, size = 10): Asset => ({
  id: seed.repeat(64 / seed.length).slice(0, 64),
  mime: 'image/jpeg',
  data: btoa(seed.repeat(size)),
  width: 40,
  height: 30,
  name: `${seed}.jpg`,
});

const image = (a: Asset): ImageElement => ({
  id: crypto.randomUUID(),
  kind: 'image',
  asset: a.id,
  fit: 'cover',
  x: 10,
  y: 10,
  width: 50,
  height: 40,
  rotation: 0,
});

function letterWith(assets: Asset[], updated = 1000, title = 'Hello'): Letter {
  const l = emptyLetter(undefined, 'trifold-tuck', updated);
  l.title = title;
  l.inside.elements = assets.map(image);
  l.assets = Object.fromEntries(assets.map((a) => [a.id, a]));
  return l;
}

const assetKeys = (kv: ReturnType<typeof memoryStore>) => [...kv.data.keys()].filter((k) => k.startsWith('asset:'));

describe('draft store', () => {
  test('round trip keeps the letter and its assets', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const a = asset('a');
    const letter = letterWith([a]);
    await store.saveDraft(letter, 'data:image/png;base64,AAAA');
    expect(await store.loadDraft(letter.id)).toEqual(letter);
    expect(await store.listDrafts()).toEqual([
      { id: letter.id, title: 'Hello', updated: 1000, thumbnail: 'data:image/png;base64,AAAA' },
    ]);
    // The draft record holds no asset data.
    expect(kv.data.get(`draft:${letter.id}`)).not.toContain(a.data);
  });

  test('assets nothing uses are not stored', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const letter = letterWith([]);
    letter.assets = { [asset('z').id]: asset('z') };
    await store.saveDraft(letter);
    expect(assetKeys(kv)).toEqual([]);
    expect((await store.loadDraft(letter.id)).assets).toEqual({});
  });

  test('one asset used by two drafts is stored once and survives deleting one', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const a = asset('a');
    const one = letterWith([a], 1000, 'One');
    const two = letterWith([a], 2000, 'Two');
    await store.saveDraft(one);
    await store.saveDraft(two);
    expect(assetKeys(kv).sort()).toEqual([`asset:${a.id}`, `asset:${a.id}:0`]);
    await store.deleteDraft(one.id);
    expect((await store.loadDraft(two.id)).assets[a.id]).toEqual(a);
    await store.deleteDraft(two.id);
    expect(assetKeys(kv)).toEqual([]);
    expect(await store.listDrafts()).toEqual([]);
  });

  test('an asset dropped from a draft is collected on save', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const a = asset('a');
    const b = asset('b');
    const letter = letterWith([a, b]);
    await store.saveDraft(letter);
    await store.saveDraft(letterWith([b], 2000));
    // letterWith makes a new id; save the same draft without `a` instead.
    const kept = { ...letter, inside: { ...letter.inside, elements: letter.inside.elements.slice(1) } };
    await store.saveDraft(kept);
    expect(assetKeys(kv).some((k) => k.includes(a.id))).toBe(false);
    expect(assetKeys(kv).some((k) => k.includes(b.id))).toBe(true);
  });

  test('large assets are chunked and reassembled', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv, { chunkChars: 7 });
    const a = asset('c', 20);
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    const chunks = assetKeys(kv).filter((k) => /:\d+$/.test(k));
    expect(chunks.length).toBe(Math.ceil(a.data.length / 7));
    expect((await store.loadDraft(letter.id)).assets[a.id].data).toBe(a.data);
  });

  test('the index is newest first, and a resave moves a draft up', async () => {
    const store = createDraftStore(memoryStore());
    const one = letterWith([], 1000, 'One');
    const two = letterWith([], 2000, 'Two');
    await store.saveDraft(one);
    await store.saveDraft(two);
    expect((await store.listDrafts()).map((d) => d.title)).toEqual(['Two', 'One']);
    await store.saveDraft({ ...one, updated: 3000 });
    expect((await store.listDrafts()).map((d) => d.title)).toEqual(['One', 'Two']);
  });

  test('a save without a thumbnail keeps the last one; an oversized one is dropped', async () => {
    const store = createDraftStore(memoryStore());
    const letter = letterWith([]);
    await store.saveDraft(letter, 'data:image/png;base64,AAAA');
    await store.saveDraft({ ...letter, updated: 2000 });
    expect((await store.listDrafts())[0].thumbnail).toBe('data:image/png;base64,AAAA');
    await store.saveDraft({ ...letter, updated: 3000 }, `data:image/png;base64,${'A'.repeat(20000)}`);
    expect((await store.listDrafts())[0].thumbnail).toBeUndefined();
  });

  test('duplicate makes an independent copy sharing assets', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv, { now: () => 5000 });
    const a = asset('a');
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    const copy = await store.duplicateDraft(letter.id);
    expect(copy.id).not.toBe(letter.id);
    expect(copy.title).toBe('Hello (copy)');
    expect(copy.updated).toBe(5000);
    expect((await store.loadDraft(copy.id)).assets[a.id]).toEqual(a);
    expect(assetKeys(kv).length).toBe(2);
    expect((await store.listDrafts()).map((d) => d.id)).toEqual([copy.id, letter.id]);
  });

  test('damaged entries are skipped, not fatal', async () => {
    const good = letterWith([]);
    const kv = memoryStore();
    const store = createDraftStore(kv);
    await store.saveDraft(good);
    const index = JSON.parse(kv.data.get('drafts')!);
    kv.data.set(
      'drafts',
      JSON.stringify([...index, { id: 'x' }, null, 'junk', { id: '../bad', title: 't', updated: 1 }]),
    );
    kv.data.set('draft:broken', '{not json');
    expect((await store.listDrafts()).map((d) => d.id)).toEqual([good.id]);
    await expect(store.loadDraft('broken')).rejects.toThrow('damaged');
    await expect(store.loadDraft('missing')).rejects.toThrow('no longer exists');
  });

  test('a lost index is rebuilt from the draft records', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const one = letterWith([], 1000, 'One');
    await store.saveDraft(one);
    kv.data.set('drafts', 'garbage');
    kv.data.set('draft:broken', '{}');
    expect(await store.listDrafts()).toEqual([{ id: one.id, title: 'One', updated: 1000 }]);
  });

  test('garbage collection waits while a draft record is damaged', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const a = asset('a');
    const one = letterWith([a]);
    await store.saveDraft(one);
    kv.data.set('draft:broken', '{}');
    await store.deleteDraft(one.id);
    // `broken` might have used `a`, so it is kept.
    expect(assetKeys(kv).length).toBe(2);
  });

  test('a missing asset loads as absent instead of failing the draft', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv);
    const a = asset('a');
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    kv.data.delete(`asset:${a.id}:0`);
    expect((await store.loadDraft(letter.id)).assets).toEqual({});
  });

  test('a full store fails with StorageFullError and leaves no partial asset', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv, { chunkChars: 4 });
    let writes = 0;
    const setItem = kv.setItem;
    kv.setItem = async (key, value) => {
      if (++writes > 2) throw Error('quota exceeded: napplet state limit is 524288 bytes');
      return setItem(key, value);
    };
    await expect(store.saveDraft(letterWith([asset('a')]))).rejects.toBeInstanceOf(StorageFullError);
    await store.listDrafts();
    expect(assetKeys(kv)).toEqual([]);
  });

  test('ids that cannot be keys are refused', async () => {
    const store = createDraftStore(memoryStore());
    await expect(store.saveDraft({ ...letterWith([]), id: 'a:b' })).rejects.toThrow('cannot be stored');
  });
});

describe('autosaver', () => {
  const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

  test('debounces to the newest letter', async () => {
    const saved: string[] = [];
    const statuses: SaveStatus[] = [];
    const saver = autosaver(
      async (l) => void saved.push(l.title),
      20,
      (s) => statuses.push(s),
    );
    const l = letterWith([]);
    saver.schedule({ ...l, title: 'a' });
    saver.schedule({ ...l, title: 'b' });
    await tick(40);
    await saver.flush();
    expect(saved).toEqual(['b']);
    expect(statuses).toEqual(['pending', 'pending', 'saving', 'saved']);
  });

  test('flush saves at once and a failure is retried on the next flush', async () => {
    let fail = true;
    const saved: string[] = [];
    const statuses: SaveStatus[] = [];
    const saver = autosaver(
      async (l) => {
        if (fail) throw Error('nope');
        saved.push(l.title);
      },
      10_000,
      (s) => statuses.push(s),
    );
    saver.schedule({ ...letterWith([]), title: 'x' });
    // flush reports the failure, so a caller (leaving the letter) can keep the user there.
    await expect(saver.flush()).rejects.toThrow('nope');
    expect(statuses.at(-1)).toBe('error');
    await expect(saver.flush()).rejects.toThrow('nope');
    fail = false;
    await saver.flush();
    expect(saved).toEqual(['x']);
    // Nothing waits any more: a later flush succeeds without saving again.
    await saver.dispose();
    expect(saved).toEqual(['x']);
    expect(statuses.at(-1)).toBe('saved');
  });

  test('dispose never rejects, even when the save fails', async () => {
    const saver = autosaver(async () => {
      throw Error('nope');
    }, 10_000);
    saver.schedule(letterWith([]));
    await saver.dispose();
  });

  test('the page being hidden writes the newest letter at once with quick, and the normal save still follows', async () => {
    const g = globalThis as { window?: unknown; document?: unknown };
    const hadWindow = 'window' in g;
    const hadDocument = 'document' in g;
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    g.window = win;
    g.document = doc;
    try {
      const calls: { title: string; quick: boolean }[] = [];
      let release!: () => void;
      const slow = new Promise<void>((r) => (release = r));
      const saver = autosaver(async (l, { quick }) => {
        calls.push({ title: l.title, quick });
        // A normal save waits (thumbnail, uploads); a quick one does not.
        if (!quick) await slow;
      }, 10_000);
      saver.schedule({ ...letterWith([]), title: 'draft' });
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
      // pagehide right after does not write the same letter twice.
      win.dispatchEvent(new Event('pagehide'));
      expect(calls).toEqual([{ title: 'draft', quick: true }]);
      // The letter is still waiting: the next flush saves it normally (thumbnail, uploads).
      const flushed = saver.flush();
      await tick(1);
      // Hidden again while that save is still uploading: the in-flight letter was already written.
      win.dispatchEvent(new Event('pagehide'));
      expect(calls).toEqual([
        { title: 'draft', quick: true },
        { title: 'draft', quick: false },
      ]);
      release();
      await flushed;
      await saver.dispose();
    } finally {
      if (!hadWindow) delete g.window;
      if (!hadDocument) delete g.document;
    }
  });

  test('saves never overlap', async () => {
    let active = 0;
    let most = 0;
    const saver = autosaver(async () => {
      most = Math.max(most, ++active);
      await tick(10);
      active--;
    }, 1);
    const l = letterWith([]);
    saver.schedule(l);
    await tick(3);
    saver.schedule({ ...l, title: 'later' });
    void saver.flush();
    await saver.flush();
    await tick(20);
    expect(most).toBe(1);
  });
});

/** An asset whose id is the SHA-256 of its bytes, as images.ts makes them. */
async function realAsset(text: string): Promise<Asset> {
  const bytes = new TextEncoder().encode(text.repeat(50));
  return { id: await sha256Hex(bytes), mime: 'image/png', data: toBase64(bytes), width: 8, height: 8 };
}

/** A file host in memory that records what it saw. */
function fakeHost() {
  const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
  let fail = false;
  const host: BlobHost & { blobs: typeof blobs; uploads: number; fetches: number; failing(on: boolean): void } = {
    blobs,
    uploads: 0,
    fetches: 0,
    failing: (on) => void (fail = on),
    async upload(ciphertext, sha256) {
      host.uploads++;
      if (fail) throw Error('upload failed');
      blobs.set(sha256, ciphertext);
      return `blossom:${sha256}?xs=cdn.example.com`;
    },
    async read(uri) {
      host.fetches++;
      if (fail) throw Error('fetch failed');
      const blob = blobs.get(uri.slice(8, 72));
      if (!blob) throw Error('not found');
      return blob;
    },
  };
  return host;
}

describe('remote assets', () => {
  test('save uploads encrypted bytes and stores only the reference', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const store = createDraftStore(kv, { remote: encryptedRemote(host) });
    const a = await realAsset('picture');
    await store.saveDraft(letterWith([a]));
    expect(host.uploads).toBe(1);
    // No chunks; the metadata holds a blossom: reference with key and nonce.
    expect(assetKeys(kv)).toEqual([`asset:${a.id}`]);
    const meta = JSON.parse(kv.data.get(`asset:${a.id}`)!);
    expect(meta.remote.uri).toMatch(/^blossom:[0-9a-f]{64}/);
    expect(meta.remote.key).toMatch(/^[0-9a-f]{64}$/);
    // The host only ever sees ciphertext.
    const stored = [...host.blobs.values()][0];
    expect(toBase64(stored)).not.toContain(a.data.slice(0, 20));
    // A later save of the same asset does not upload again.
    await store.saveDraft(letterWith([a]));
    expect(host.uploads).toBe(1);
  });

  test('load fetches, decrypts and checks the bytes, then caches them', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await createDraftStore(kv, { remote: encryptedRemote(host) }).saveDraft(letter);
    // A new session: nothing cached.
    const store = createDraftStore(kv, { remote: encryptedRemote(host) });
    const loaded = await store.loadDraft(letter.id);
    expect(loaded.assets[a.id].data).toBe(a.data);
    expect(loaded.assets[a.id].remote?.uri).toMatch(/^blossom:/);
    await store.loadDraft(letter.id);
    expect(host.fetches).toBe(1);
  });

  test('bytes that do not match the asset id are refused', async () => {
    const kv = memoryStore();
    const a = await realAsset('picture');
    const other = new TextEncoder().encode('something else');
    const liar: AssetRemote = {
      put: async () => ({ uri: `blossom:${'0'.repeat(64)}`, key: '00', nonce: '00' }),
      get: async () => other,
    };
    const store = createDraftStore(kv, { remote: liar });
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    const missing: string[][] = [];
    const fresh = createDraftStore(kv, { remote: liar });
    const loaded = await fresh.loadDraft(letter.id, { onMissing: (ids) => missing.push(ids) });
    expect(loaded.assets).toEqual({});
    expect(missing).toEqual([[a.id]]);
  });

  test('a failed fetch leaves the asset missing and the draft loads', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const a = await realAsset('picture');
    const b = asset('b');
    const letter = letterWith([a]);
    letter.outside.elements = [image(b)];
    letter.assets[b.id] = b;
    // Both are uploaded (uploads do not check ids); then every fetch fails.
    await createDraftStore(kv, { remote: encryptedRemote(host) }).saveDraft(letter);
    host.failing(true);
    let missing: string[] = [];
    const loaded = await createDraftStore(kv, { remote: encryptedRemote(host) }).loadDraft(letter.id, {
      onMissing: (ids) => (missing = ids),
    });
    expect(loaded.title).toBe(letter.title);
    expect(Object.keys(loaded.assets)).toEqual([]);
    expect(missing.sort()).toEqual([a.id, b.id].sort());
  });

  test('without a remote, or when the upload fails, assets stay inline', async () => {
    const a = await realAsset('picture');
    const plain = memoryStore();
    await createDraftStore(plain).saveDraft(letterWith([a]));
    expect(assetKeys(plain).sort()).toEqual([`asset:${a.id}`, `asset:${a.id}:0`]);

    const kv = memoryStore();
    const host = fakeHost();
    host.failing(true);
    const store = createDraftStore(kv, { remote: encryptedRemote(host) });
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    expect(assetKeys(kv).sort()).toEqual([`asset:${a.id}`, `asset:${a.id}:0`]);
    // A failed upload is not retried on every autosave in the same session.
    await store.saveDraft(letter);
    expect(host.uploads).toBe(1);
    host.failing(false);
    expect((await store.loadDraft(letter.id)).assets[a.id].data).toBe(a.data);
  });

  test('an inline asset moves off the device once uploading works', async () => {
    const kv = memoryStore();
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await createDraftStore(kv).saveDraft(letter);
    expect(assetKeys(kv).length).toBe(2);
    const host = fakeHost();
    await createDraftStore(kv, { remote: encryptedRemote(host) }).saveDraft(letter);
    expect(assetKeys(kv)).toEqual([`asset:${a.id}`]);
    const loaded = await createDraftStore(kv, { remote: encryptedRemote(host) }).loadDraft(letter.id);
    expect(loaded.assets[a.id].data).toBe(a.data);
  });

  test('offloadAsset uploads once, eagerly, and the save reuses it', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const store = createDraftStore(kv, { remote: encryptedRemote(host) });
    const a = await realAsset('picture');
    const [one, two] = await Promise.all([store.offloadAsset(a), store.offloadAsset(a)]);
    expect(one.remote).toEqual(two.remote!);
    expect(host.uploads).toBe(1);
    await store.saveDraft(letterWith([a]));
    expect(host.uploads).toBe(1);
    expect(JSON.parse(kv.data.get(`asset:${a.id}`)!).remote).toEqual(one.remote!);
    // Without a remote the asset comes back unchanged.
    expect(await createDraftStore(memoryStore()).offloadAsset(a)).toEqual(a);
  });

  test('a picture that failed to load survives the next save, and loads again once online', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await createDraftStore(kv, { remote: encryptedRemote(host) }).saveDraft(letter);
    const meta = kv.data.get(`asset:${a.id}`);
    expect(JSON.parse(meta!).remote).toBeDefined();

    // A new session while offline: the bytes cannot be fetched.
    host.failing(true);
    const offline = createDraftStore(kv, { remote: encryptedRemote(host) });
    let missing: string[] = [];
    const loaded = await offline.loadDraft(letter.id, { onMissing: (ids) => (missing = ids) });
    expect(missing).toEqual([a.id]);
    expect(loaded.assets).toEqual({});
    // Editing saves the letter without the asset's bytes; the reference must not be collected.
    await offline.saveDraft({ ...loaded, title: 'edited', updated: 2000 });
    expect(kv.data.get(`asset:${a.id}`)).toBe(meta);
    expect(JSON.parse(kv.data.get(`draft:${letter.id}`)!).assets).toEqual([a.id]);
    // Nor by a duplicate, nor by deleting another draft.
    const copy = await offline.duplicateDraft(letter.id);
    expect(JSON.parse(kv.data.get(`draft:${copy.id}`)!).assets).toEqual([a.id]);
    await offline.deleteDraft(copy.id);
    expect(kv.data.get(`asset:${a.id}`)).toBe(meta);

    // Back online, the picture loads again.
    host.failing(false);
    const online = await createDraftStore(kv, { remote: encryptedRemote(host) }).loadDraft(letter.id);
    expect(online.title).toBe('edited');
    expect(online.assets[a.id].data).toBe(a.data);

    // Once no element uses it, it is collected as usual.
    await createDraftStore(kv).saveDraft({ ...online, inside: { ...online.inside, elements: [] }, updated: 3000 });
    expect(assetKeys(kv)).toEqual([]);
  });

  test('a shell without a remote keeps an uploaded picture it cannot read', async () => {
    const kv = memoryStore();
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await createDraftStore(kv, { remote: encryptedRemote(fakeHost()) }).saveDraft(letter);
    const store = createDraftStore(kv, { remote: null });
    const loaded = await store.loadDraft(letter.id);
    expect(loaded.assets).toEqual({});
    await store.saveDraft({ ...loaded, title: 'edited', updated: 2000 });
    expect(assetKeys(kv)).toEqual([`asset:${a.id}`]);
  });

  test('a quick save stores new assets inline without waiting for the upload; the next save moves them off', async () => {
    const kv = memoryStore();
    const host = fakeHost();
    const store = createDraftStore(kv, { remote: encryptedRemote(host) });
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await store.saveDraft(letter, undefined, { quick: true });
    expect(host.uploads).toBe(0);
    expect(assetKeys(kv).sort()).toEqual([`asset:${a.id}`, `asset:${a.id}:0`]);
    await store.saveDraft(letter);
    expect(host.uploads).toBe(1);
    expect(assetKeys(kv)).toEqual([`asset:${a.id}`]);
  });

  test('a remote asset is collected from storage like an inline one', async () => {
    const kv = memoryStore();
    const store = createDraftStore(kv, { remote: encryptedRemote(fakeHost()) });
    const a = await realAsset('picture');
    const letter = letterWith([a]);
    await store.saveDraft(letter);
    await store.deleteDraft(letter.id);
    expect(assetKeys(kv)).toEqual([]);
  });
});
