// Opening pictures and fonts: through the shell's NAP-FS picker when it has
// one, else a hidden `<input type="file">` (rendered outside any busy
// fieldset, so it always opens).
import { fs } from '@napplet/sdk';
import { useRef, type ReactElement } from 'react';
import { runtimeHasDomain } from '../../domain-availability.ts';

export type FileKind = 'image' | 'font' | 'svg';

const ACCEPT: Record<FileKind, string> = {
  image: 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif',
  font: '.ttf,.otf,.woff,font/ttf,font/otf,font/woff',
  svg: 'image/svg+xml,.svg',
};

const RULES: Record<FileKind, { mime?: string; extension?: string }[]> = {
  image: [
    { mime: 'image/png' },
    { mime: 'image/jpeg' },
    { mime: 'image/webp' },
    { mime: 'image/gif' },
    { extension: '.png' },
    { extension: '.jpg' },
    { extension: '.jpeg' },
    { extension: '.webp' },
    { extension: '.gif' },
  ],
  font: [{ extension: '.ttf' }, { extension: '.otf' }, { extension: '.woff' }],
  svg: [{ mime: 'image/svg+xml' }, { extension: '.svg' }],
};

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  svg: 'image/svg+xml',
};

const READ_BYTES = 256 * 1024;
const MAX_PICK_BYTES = 30 * 1024 * 1024;

/** The NAP-FS picker failed for a reason other than the user cancelling. */
class PickerUnavailable extends Error {}

async function pickThroughShell(kind: FileKind): Promise<File | null> {
  let entries;
  try {
    ({ entries } = await fs.pickFile({ permissions: ['read'], accept: RULES[kind] }));
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (reason === 'cancelled') return null;
    throw new PickerUnavailable(reason);
  }
  const entry = entries[0];
  if (!entry) return null;
  const size = (await fs.stat(entry.path)).size ?? 0;
  if (!size) throw Error('That file is empty');
  if (size > MAX_PICK_BYTES) throw Error('That file is too large');
  const bytes = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const read = await fs.read(entry.path, { offset, length: Math.min(READ_BYTES, size - offset) });
    const part = Uint8Array.from(atob(read.data), (c) => c.charCodeAt(0));
    if (!part.length || read.offset !== offset) throw Error('Incomplete file read');
    bytes.set(part, offset);
    offset += part.length;
  }
  const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
  return new File([bytes], entry.name, { type: TYPES[ext] ?? '' });
}

/**
 * A file picker for one kind of file: `open()` asks the shell (NAP-FS) when
 * it can and falls back to the hidden input, whose element must be rendered.
 */
export function useFilePicker(
  kind: FileKind,
  onFiles: (files: File[]) => void,
  onError: (message: string) => void,
): { open: () => void; input: ReactElement } {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    if (!runtimeHasDomain('fs')) {
      ref.current?.click();
      return;
    }
    pickThroughShell(kind)
      .then((file) => file && onFiles([file]))
      .catch((e: unknown) => {
        if (e instanceof PickerUnavailable) ref.current?.click();
        else onError(e instanceof Error ? e.message : String(e));
      });
  };
  const input = (
    <input
      ref={ref}
      type="file"
      hidden
      accept={ACCEPT[kind]}
      multiple={kind !== 'font'}
      data-testid={`pick-${kind}`}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (files.length) onFiles(files);
      }}
    />
  );
  return { open, input };
}
