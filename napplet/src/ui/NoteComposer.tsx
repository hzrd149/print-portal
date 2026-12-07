import { useEffect, useRef, useState } from 'react';
import { stageDocument, type PickedFile } from '../api.js';
import { CARD_DEFAULTS, cardToPdf, noteToPdf, noteFileName, type CardStyle } from '../note.js';
import { initialPaper, layoutPaper, paperError, type Paper } from '../paper.js';
import type { PrintCapabilities } from '@print-portal/client/print-options';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect, Textarea } from './kit';
import { PaperPicker } from './PaperPicker';

/** Type a quick note or a one-page card and stage it as a PDF. */
export function NoteComposer({
  caps,
  current,
  onStage,
  disabled = false,
}: {
  caps: PrintCapabilities;
  current: Paper;
  onStage: (doc: PickedFile, paper: Paper) => void;
  disabled?: boolean;
}) {
  const [paper, setPaper] = useState<Paper>(() => initialPaper(caps, current));
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [card, setCard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [style, setStyle] = useState<CardStyle>({ ...CARD_DEFAULTS });
  const [font, setFont] = useState<File>();
  const setStyleKey = <K extends keyof CardStyle>(key: K, value: CardStyle[K]) => setStyle({ ...style, [key]: value });

  async function stage() {
    setBusy(true);
    setError('');
    try {
      const problem = paperError(paper, caps);
      if (problem) throw Error(problem);
      const note = { title, body, paper: layoutPaper(paper) };
      const bytes = card
        ? await cardToPdf(note, { ...style, fontFile: font && new Uint8Array(await font.arrayBuffer()) })
        : await noteToPdf(note);
      const doc = await stageDocument(noteFileName(title), bytes);
      if (active.current) onStage(doc, paper);
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <fieldset disabled={busy || disabled} className="paper-fields rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/8">
      <legend className="float-left col-span-full mb-1 w-full font-heading text-sm font-medium">Quick note</legend>
      <label>
        Layout{' '}
        <NativeSelect value={String(card)} onChange={(e) => setCard(e.currentTarget.value === 'true')}>
          <option value="false">Quick note (paginated)</option>
          <option value="true">Card / slip (one page)</option>
        </NativeSelect>
      </label>
      <label>
        Title{' '}
        <Input maxLength={120} value={title} placeholder="Optional" onChange={(e) => setTitle(e.currentTarget.value)} />
      </label>
      <label className="span">
        Note{' '}
        <Textarea
          rows={4}
          className="field-sizing-fixed"
          value={body}
          onChange={(e) => setBody(e.currentTarget.value)}
        />
      </label>
      <PaperPicker caps={caps} paper={paper} onChange={setPaper} />
      {card && (
        <>
          <label>
            Font{' '}
            <NativeSelect
              value={style.font}
              onChange={(e) => setStyleKey('font', e.currentTarget.value as CardStyle['font'])}
            >
              <option>Helvetica</option>
              <option>Times-Roman</option>
              <option>Courier</option>
            </NativeSelect>
          </label>
          <label>
            Use local font instead{' '}
            <Input type="file" accept=".ttf,.otf" onChange={(e) => setFont(e.currentTarget.files?.[0])} />
          </label>
          <label>
            Font size (pt){' '}
            <Input
              type="number"
              min="1"
              value={Number.isNaN(style.size) ? '' : style.size}
              onChange={(e) => setStyleKey('size', e.currentTarget.valueAsNumber)}
            />
          </label>
          <label>
            Margins (pt){' '}
            <Input
              type="number"
              min="0"
              value={Number.isNaN(style.margin) ? '' : style.margin}
              onChange={(e) => setStyleKey('margin', e.currentTarget.valueAsNumber)}
            />
          </label>
          <label>
            Horizontal{' '}
            <NativeSelect
              value={style.horizontal}
              onChange={(e) => setStyleKey('horizontal', e.currentTarget.value as CardStyle['horizontal'])}
            >
              <option>left</option>
              <option>center</option>
              <option>right</option>
            </NativeSelect>
          </label>
          <label>
            Vertical{' '}
            <NativeSelect
              value={style.vertical}
              onChange={(e) => setStyleKey('vertical', e.currentTarget.value as CardStyle['vertical'])}
            >
              <option>top</option>
              <option>middle</option>
              <option>bottom</option>
            </NativeSelect>
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="span text-xs text-destructive">
          {error}
        </p>
      )}
      <Button
        className="span justify-self-start"
        disabled={busy || (!title.trim() && !body.trim())}
        onClick={() => void stage()}
      >
        Stage and preview PDF
      </Button>
    </fieldset>
  );
}
