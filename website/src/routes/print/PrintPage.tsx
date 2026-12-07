import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { BatchPanel } from '@/components/print/BatchPanel';
import { DocSettingsDialog } from '@/components/print/DocSettingsDialog';
import { DropOverlay } from '@/components/print/DropOverlay';
import { usePrintSetup } from '@/components/print/hooks';
import { Intake } from '@/components/print/Intake';
import { NoteDialog, type NoteDraft } from '@/components/print/NoteDialog';
import { PreviewDialog } from '@/components/print/PreviewDialog';
import { SendBar } from '@/components/print/SendBar';
import { TrayList } from '@/components/print/TrayList';
import { usePageDrop, usePaste } from '@/components/print/useIntake';
import { noteFileName, noteToPdf } from '@/lib/print/note';
import { fitOptions, mergeOptions, notePaper, setOption } from '@/lib/print/options';
import { pastedName, stageBytes, stageFiles } from '@/lib/print/stage';
import { tray } from '@/lib/print/store';
import type { ItemSource } from '@/lib/print/tray';
import { useIncoming } from './useIncoming';

/** Drop, paste or write documents, set them up, preview them and send them to a printer. */
export function PrintPage() {
  const setup = usePrintSetup();
  const { state, caps } = setup;
  const [note, setNote] = useState<NoteDraft>();
  const [previewId, setPreviewId] = useState<string>();
  const [settingsId, setSettingsId] = useState<string>();

  // Keep the batch settings to what the chosen queue supports.
  useEffect(() => {
    if (caps) tray.setBatch(fitOptions(tray.getSnapshot().batch, caps));
  }, [caps]);

  const addFiles = async (files: File[], source: ItemSource = 'file') => {
    const { docs, errors } = await stageFiles(files);
    const added = tray.add(docs, source);
    for (const error of errors) toast.error("Couldn't add a file", { description: error });
    if (docs.length > added.length)
      toast.info(
        docs.length - added.length === 1 ? 'That file is already in the tray' : 'Some files are already in the tray',
      );
  };
  const openNote = (body: string) => setNote({ title: '', body });

  const dragging = usePageDrop((files) => void addFiles(files));
  usePaste(
    (files) =>
      void addFiles(
        files.map((f) => new File([f], pastedName(f), { type: f.type })),
        'paste',
      ),
    openNote,
    !note,
  );
  useIncoming(openNote);

  const addNote = async ({ title, body, paper }: NoteDraft & { paper: 'a4' | 'letter' }) => {
    try {
      const bytes = await noteToPdf({ title, body, paper });
      tray.add([await stageBytes(noteFileName(title), bytes)], 'note');
      setNote(undefined);
    } catch (e) {
      toast.error("Couldn't make the note", { description: e instanceof Error ? e.message : String(e) });
    }
  };

  const preview = state.items.find((it) => it.doc.id === previewId);
  const settings = state.items.find((it) => it.doc.id === settingsId);
  const hasItems = state.items.length > 0;

  return (
    <Page>
      <PageHeader title="Print" description="Drop files, pick a printer and send them off." />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Intake compact={hasItems} onFiles={(files) => void addFiles(files)} onNote={() => openNote('')} />
          {hasItems && <TrayList setup={setup} onPreview={setPreviewId} onSettings={setSettingsId} />}
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-16">
          <BatchPanel setup={setup} />
          <SendBar setup={setup} />
        </div>
      </div>

      <DropOverlay show={dragging} />
      <NoteDialog
        draft={note}
        paper={notePaper(state.batch.media ?? caps?.media.default ?? undefined)}
        onAdd={addNote}
        onClose={() => setNote(undefined)}
      />
      <PreviewDialog
        item={preview}
        caps={caps}
        options={preview ? mergeOptions(state.batch, preview.overrides) : state.batch}
        onPagesChange={(pages) =>
          preview && tray.setOverrides(preview.doc.id, setOption(preview.overrides, 'pages', pages))
        }
        onClose={() => setPreviewId(undefined)}
      />
      <DocSettingsDialog
        item={settings}
        caps={caps}
        batch={state.batch}
        onChange={(overrides) => settings && tray.setOverrides(settings.doc.id, overrides)}
        onPreview={() => {
          setPreviewId(settingsId);
          setSettingsId(undefined);
        }}
        onClose={() => setSettingsId(undefined)}
      />
    </Page>
  );
}
