import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { Library } from '@/lib/library';
import { putShare, shareFromForm, takeShare } from './shared';
import { loadReprint, parseReprint, pastedName, reprintSearch, stageFiles } from './stage';

// The test DOM's Blob may not read itself as an ArrayBuffer; browsers can.
if (!Blob.prototype.arrayBuffer)
  Blob.prototype.arrayBuffer = function (this: Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };

const SERVER = 'a'.repeat(64);
const JOB = '0b6c1f0e-4f8e-4b1e-9d55-1f0b8c3c2a11';

const storage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as Storage;
};

const record = {
  server: SERVER,
  user: 'b'.repeat(64),
  job: JOB,
  name: 'Letter.txt',
  size: 12,
  format: 'text/plain',
  printer: 'office',
  options: { copies: 2, sides: 'two-sided-long-edge' },
  created: 1,
};

describe('staging', () => {
  it('stages printable files and explains the rest', async () => {
    const { docs, errors } = await stageFiles([
      new File(['%PDF-1.4\n'], 'a.pdf'),
      new File([new Uint8Array([0, 1, 2, 3])], 'b.bin'),
      new File([], 'empty.txt'),
    ]);
    expect(docs.map((d) => d.format.mime)).toEqual(['application/pdf']);
    expect(errors).toEqual(['b.bin: choose a PDF, image, PostScript or plain text file', 'empty.txt is empty']);
  });

  it('names pasted images', () => {
    expect(pastedName(new File([''], 'image.png', { type: 'image/png' }), new Date(2026, 0, 1, 9, 5, 7))).toBe(
      'Pasted image 09.05.07.png',
    );
    expect(pastedName(new File([''], 'cat.jpg', { type: 'image/jpeg' }))).toBe('cat.jpg');
  });
});

describe('reprint', () => {
  it('parses and builds the reprint parameter', () => {
    expect(parseReprint(`${SERVER}:${JOB}`)).toEqual({ server: SERVER, job: JOB });
    expect(parseReprint('nope')).toBeNull();
    expect(parseReprint(null)).toBeNull();
    expect(reprintSearch(SERVER, JOB)).toBe(`?reprint=${SERVER}:${JOB}`);
  });

  it('loads the kept bytes under a fresh id with the original options', async () => {
    const library = new Library(new IDBFactory(), storage());
    await library.setSettings({ keepFiles: true });
    const bytes = new TextEncoder().encode('Hello again\n');
    await library.record(record, bytes);
    await expect(loadReprint(library, SERVER, JOB, 'c'.repeat(64))).rejects.toThrow(/Another account/);
    await expect(loadReprint(library, SERVER, JOB, undefined)).rejects.toThrow(/Another account/);
    const { doc, options, record: rec } = await loadReprint(library, SERVER, JOB, record.user);
    expect(doc.id).not.toBe(JOB);
    expect(doc.name).toBe('Letter.txt');
    expect(doc.format.mime).toBe('text/plain');
    expect([...doc.bytes]).toEqual([...bytes]);
    expect(options).toEqual(record.options);
    expect(rec.printer).toBe('office');
  });

  it('explains when the file was not kept', async () => {
    const library = new Library(new IDBFactory(), storage());
    await library.record(record, new TextEncoder().encode('Hello again\n'));
    await expect(loadReprint(library, SERVER, JOB, record.user)).rejects.toThrow(/wasn't kept/);
    await expect(loadReprint(library, SERVER, 'other', record.user)).rejects.toThrow(/isn't remembered/);
  });
});

describe('shared files', () => {
  it('stores a share from the form and hands it over once', async () => {
    const factory = new IDBFactory();
    const fields: Record<string, (string | File)[]> = {
      files: [new File(['%PDF-1.4\n'], 'shared.pdf', { type: 'application/pdf' })],
      title: ['Boarding pass'],
      url: ['https://example.com/pass'],
    };
    const form = {
      get: (k: string) => fields[k]?.[0] ?? null,
      getAll: (k: string) => fields[k] ?? [],
    } as Pick<FormData, 'get' | 'getAll'>;
    const share = await shareFromForm(form);
    expect(share.files.map((f) => f.name)).toEqual(['shared.pdf']);
    expect(share.text).toBe('Boarding pass\n\nhttps://example.com/pass');

    const id = await putShare(share, factory);
    const taken = await takeShare(id, factory);
    expect(new TextDecoder().decode(taken!.files[0].bytes)).toBe('%PDF-1.4\n');
    expect(await takeShare(id, factory)).toBeUndefined();
  });

  it('prunes shares nobody opened', async () => {
    const factory = new IDBFactory();
    const old = await putShare({ files: [] }, factory, 0);
    await putShare({ files: [] }, factory, 2 * 24 * 60 * 60 * 1000);
    expect(await takeShare(old, factory)).toBeUndefined();
  });

  it('leaves out files too large or of a type that cannot print, without reading them', async () => {
    const huge = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(huge, 'size', { value: 300 * 1024 * 1024 });
    huge.arrayBuffer = () => Promise.reject(Error('must not be read'));
    const zip = new File(['PK'], 'archive.zip', { type: 'application/zip' });
    zip.arrayBuffer = () => Promise.reject(Error('must not be read'));
    const fields: Record<string, (string | File)[]> = {
      files: [
        huge,
        zip,
        new File(['hello'], 'notes.txt', { type: '' }),
        new File(['%PDF'], 'scan', { type: 'application/pdf' }),
      ],
    };
    const share = await shareFromForm({
      get: (k: string) => fields[k]?.[0] ?? null,
      getAll: (k: string) => fields[k] ?? [],
    } as Pick<FormData, 'get' | 'getAll'>);
    expect(share.files.map((f) => f.name)).toEqual(['notes.txt', 'scan']);
    expect(share.skipped).toEqual([
      'huge.pdf is larger than 256 MiB',
      'archive.zip: choose a PDF, image, PostScript or plain text file',
    ]);
  });
});
