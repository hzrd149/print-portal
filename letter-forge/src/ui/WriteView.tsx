// Writing: a calm rich-text editor that looks like the page (the body font,
// size, line height and block proportions the layout uses), with the inside
// of the sheet alongside, or a tap away in narrow frames, and a friendly note
// when the words do not fit.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  EyeIcon,
  Heading1Icon,
  Heading2Icon,
  ItalicIcon,
  PencilLineIcon,
  TextQuoteIcon,
  TriangleAlertIcon,
  UnderlineIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { layoutFor } from '../folds/index.ts';
import { faceCss, FONTS, resolveFace } from '../fonts.ts';
import { BLOCK_STYLES, layoutBody, type TextLayout } from '../layout.ts';
import type { Align, BlockType, Letter, RichText, TextStyle } from '../model.ts';
import { SideSvg, useLetterMetrics } from '../render/SideSvg.tsx';
import { NativeSelect } from './kit';
import {
  fromDom,
  needsRebuild,
  restoreCaret,
  sameBody,
  saveCaret,
  selectedBlocks,
  toHtml,
  wordsFrom,
  type Caret,
} from './richtext';
import { useEditor } from './store';
import { TipButton } from './TipButton';

const SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24];
const LINE_HEIGHTS = [1.15, 1.3, 1.45, 1.6, 1.8, 2];
const ALIGN_ICONS: [Align, typeof AlignLeftIcon, string][] = [
  ['left', AlignLeftIcon, 'Align left'],
  ['center', AlignCenterIcon, 'Centre'],
  ['right', AlignRightIcon, 'Align right'],
  ['justify', AlignJustifyIcon, 'Justify'],
];
const BLOCKS: [BlockType, typeof Heading1Icon, string][] = [
  ['h1', Heading1Icon, 'Heading'],
  ['h2', Heading2Icon, 'Subheading'],
  ['quote', TextQuoteIcon, 'Quote'],
];

/** The overflow sentence, or '' when everything fits. */
export function overflowText(body: RichText, layout: TextLayout | null): string {
  const over = layout?.overflow;
  if (!over) return '';
  const words = Math.max(1, wordsFrom(body, over.block, over.offset));
  return `About ${words} ${words === 1 ? "word doesn't" : "words don't"} fit. Shorten the letter, use a smaller size, or choose another fold.`;
}

/** Scoped CSS for the editor: each face is its own family (no synthesized bold), block proportions from the layout. */
function editorCss(style: TextStyle, assets: Letter['assets']): string {
  const fam = (bold: boolean, italic: boolean) => faceCss(resolveFace(style.font, bold, italic, assets));
  const block = (type: BlockType) => {
    const b = BLOCK_STYLES[type];
    // Spacing is in ems of the base size; CSS ems here are the block's own size.
    return `font-size:${b.scale}em;margin:${b.before / b.scale}em 0 ${b.after / b.scale}em;padding-left:${b.indent / b.scale}em;`;
  };
  return `
.lf-editor{font-family:${fam(false, false)};}
.lf-editor *{font-weight:normal;font-style:normal;}
.lf-editor b,.lf-editor h1,.lf-editor h2{font-family:${fam(true, false)};}
.lf-editor i,.lf-editor blockquote{font-family:${fam(false, true)};}
.lf-editor b i,.lf-editor i b,.lf-editor h1 i,.lf-editor h2 i,.lf-editor blockquote b{font-family:${fam(true, true)};}
.lf-editor p{${block('p')}}
.lf-editor h1{${block('h1')}}
.lf-editor h2{${block('h2')}}
.lf-editor blockquote{${block('quote')}}
.lf-editor>:first-child{margin-top:0;}`;
}

export function WriteView() {
  const { letter, update } = useEditor();
  const fold = layoutFor(letter);
  const metrics = useLetterMetrics(letter);
  const layout = metrics ? layoutBody(letter, fold, metrics) : null;
  const overflow = overflowText(letter.body, layout);
  const [preview, setPreview] = useState(false);

  const setStyle = (patch: Partial<TextStyle>, key?: string) =>
    update((l) => ({ ...l, bodyStyle: { ...l.bodyStyle, ...patch } }), key);

  return (
    <div className="@container/write flex h-full min-h-0 flex-col">
      <WriteToolbar
        style={letter.bodyStyle}
        setStyle={setStyle}
        preview={preview}
        togglePreview={() => setPreview((p) => !p)}
      />
      {overflow && (
        <p
          role="status"
          className="m-0 flex items-start gap-2 border-b bg-warning/15 px-2.5 py-1.5 text-sm text-warning-foreground dark:text-warning"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{overflow}</span>
        </p>
      )}
      <div className="grid min-h-0 flex-1 @3xl/write:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)]">
        <div className={cn('desk min-h-0 overflow-auto p-2 @3xl/write:block', preview && 'hidden')}>
          <BodyEditor />
        </div>
        <div
          className={cn(
            'desk min-h-0 overflow-auto border-l p-2 @3xl/write:grid',
            preview ? 'grid' : 'hidden',
            'place-items-start justify-center',
          )}
          aria-label="Inside of the sheet"
          role="region"
        >
          <SideSvg
            letter={letter}
            side="inside"
            fold={fold}
            metrics={metrics}
            body={layout ?? undefined}
            showRegions
            showFolds
            title="The inside of the sheet, as it will print"
            className="h-auto w-full max-w-[34rem] rounded-sm bg-paper shadow-paper"
          />
        </div>
      </div>
    </div>
  );
}

function WriteToolbar({
  style,
  setStyle,
  preview,
  togglePreview,
}: {
  style: TextStyle;
  setStyle: (patch: Partial<TextStyle>, key?: string) => void;
  preview: boolean;
  togglePreview: () => void;
}) {
  const { update } = useEditor();
  const inline = (command: 'bold' | 'italic' | 'underline') => () => {
    document.execCommand(command);
  };
  /** Change the blocks the selection touches, in the model (the editor re-renders and keeps the caret). */
  const blocks = (change: (type: BlockType, align: Align) => Partial<{ type: BlockType; align: Align }>) => () => {
    const root = document.querySelector<HTMLElement>('.lf-editor');
    const caret = root ? saveCaret(root) : null;
    update((l) => {
      const touched = new Set(selectedBlocks(caret, l.body.length));
      if (!touched.size) touched.add(l.body.length - 1);
      return { ...l, body: l.body.map((b, i) => (touched.has(i) ? { ...b, ...change(b.type, b.align) } : b)) };
    });
    root?.focus();
  };
  const keep = (e: MouseEvent) => e.preventDefault(); // keep the editor's selection

  return (
    <div className="flex shrink-0 items-center border-b">
      <div
        role="toolbar"
        aria-label="Formatting"
        className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5 py-1"
      >
        {(
          [
            ['bold', BoldIcon, 'Bold (Ctrl+B)'],
            ['italic', ItalicIcon, 'Italic (Ctrl+I)'],
            ['underline', UnderlineIcon, 'Underline (Ctrl+U)'],
          ] as const
        ).map(([cmd, Icon, tip]) => (
          <TipButton key={cmd} variant="ghost" size="icon-sm" tip={tip} onMouseDown={keep} onClick={inline(cmd)}>
            <Icon aria-hidden />
          </TipButton>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
        {BLOCKS.map(([type, Icon, tip]) => (
          <TipButton
            key={type}
            variant="ghost"
            size="icon-sm"
            tip={tip}
            onMouseDown={keep}
            onClick={blocks((t) => ({ type: t === type ? 'p' : type }))}
          >
            <Icon aria-hidden />
          </TipButton>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
        {ALIGN_ICONS.map(([align, Icon, tip]) => (
          <TipButton
            key={align}
            variant="ghost"
            size="icon-sm"
            tip={tip}
            onMouseDown={keep}
            onClick={blocks(() => ({ align }))}
          >
            <Icon aria-hidden />
          </TipButton>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
        <NativeSelect
          aria-label="Font"
          className="w-32 shrink-0"
          value={style.font}
          onChange={(e) => setStyle({ font: e.target.value })}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
          {!FONTS.some((f) => f.id === style.font) && <option value={style.font}>Your font</option>}
        </NativeSelect>
        <NativeSelect
          aria-label="Size"
          className="w-[4.75rem] shrink-0"
          value={String(style.size)}
          onChange={(e) => setStyle({ size: Number(e.target.value) })}
        >
          {[...new Set([...SIZES, style.size])]
            .sort((a, b) => a - b)
            .map((s) => (
              <option key={s} value={s}>
                {s} pt
              </option>
            ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Line height"
          className="w-[5.25rem] shrink-0"
          value={String(style.lineHeight)}
          onChange={(e) => setStyle({ lineHeight: Number(e.target.value) })}
        >
          {[...new Set([...LINE_HEIGHTS, style.lineHeight])]
            .sort((a, b) => a - b)
            .map((s) => (
              <option key={s} value={s}>
                ↕ {s}
              </option>
            ))}
        </NativeSelect>
        <label
          className="relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-muted"
          title="Ink colour"
        >
          <span className="sr-only">Ink colour</span>
          <span
            className="size-4 rounded-full ring-1 ring-foreground/20"
            style={{ background: style.color }}
            aria-hidden
          />
          <input
            type="color"
            className="absolute inset-0 cursor-pointer opacity-0"
            value={style.color}
            onChange={(e) => setStyle({ color: e.target.value }, 'body-color')}
          />
        </label>
      </div>
      <TipButton
        variant="ghost"
        size="sm"
        className="mx-1 border-l @3xl/write:hidden"
        tip={preview ? 'Back to writing' : 'Preview the page'}
        aria-pressed={preview}
        onClick={togglePreview}
      >
        {preview ? <PencilLineIcon aria-hidden /> : <EyeIcon aria-hidden />}
        <span className="max-[479px]:sr-only">{preview ? 'Write' : 'Preview'}</span>
      </TipButton>
    </div>
  );
}

/** The contenteditable body. The DOM is the browser's while typing; the model is rebuilt from it on each input. */
function BodyEditor() {
  const { letter, update, undo, redo } = useEditor();
  const ref = useRef<HTMLDivElement>(null);
  /** The body the DOM shows, so a model change from elsewhere (undo, block buttons) re-renders it. */
  const shown = useRef<RichText | null>(null);
  const composing = useRef(false);
  /** Typing merges into one undo step per burst: a pause or a new paragraph starts the next. */
  const burst = useRef({ n: 0, at: 0 });
  const fold = layoutFor(letter);
  const column = fold.textRegions[0]?.width;
  const style = letter.bodyStyle;

  // Sync the DOM to the model when the model changed elsewhere.
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || shown.current === letter.body) return;
    const caret: Caret | null = document.activeElement === root ? saveCaret(root) : null;
    root.innerHTML = toHtml(letter.body);
    shown.current = letter.body;
    restoreCaret(root, caret);
  }, [letter.body]);

  // Focus the page on open, ready to write.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  // The browser's own undo (Edit menu, a context menu) would fight the model: route it to the letter's history.
  const history = useRef({ undo: () => {}, redo: () => {} });
  useEffect(() => {
    history.current = { undo, redo };
  });
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const onBefore = (e: InputEvent) => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
        if (e.inputType === 'historyUndo') history.current.undo();
        else history.current.redo();
      }
    };
    root.addEventListener('beforeinput', onBefore);
    return () => root.removeEventListener('beforeinput', onBefore);
  }, []);

  function read(paragraph = false) {
    const root = ref.current;
    if (!root || composing.current) return;
    const body = fromDom(root);
    // Bring the browser's blocks back to one element per paragraph, keeping the caret.
    if (needsRebuild(root, body)) {
      const caret = saveCaret(root);
      root.innerHTML = toHtml(body);
      restoreCaret(root, caret);
    }
    if (shown.current && sameBody(shown.current, body)) return;
    shown.current = body;
    const now = Date.now();
    if (paragraph || now - burst.current.at > 1200) burst.current.n++;
    burst.current.at = now;
    update((l) => ({ ...l, body }), `body:${burst.current.n}`);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // A line break inside a paragraph is not part of the model: Shift+Enter is a new paragraph too.
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      document.execCommand('insertParagraph');
    }
  }

  const css: CSSProperties = {
    fontSize: `${style.size}pt`,
    lineHeight: style.lineHeight,
    color: style.color,
    fontKerning: 'normal',
    fontSynthesis: 'none',
    // Spaces are part of the text, as in the layout: never collapsed.
    whiteSpace: 'pre-wrap',
  };
  return (
    <div
      className="mx-auto min-h-full w-full rounded-sm px-[clamp(0.75rem,4cqi,3rem)] py-[clamp(0.75rem,3cqi,2.5rem)] shadow-paper ring-1 ring-foreground/8"
      style={{
        // As wide as the fold's first text column, so lines break about where they will on the page.
        maxWidth: column ? `calc(${column}mm + 2 * clamp(0.75rem, 4cqi, 3rem))` : undefined,
        // The sheet's own colour in either theme: the ink is chosen for the paper, not the app.
        background: letter.inside.background,
        colorScheme: 'light',
      }}
    >
      <style>{editorCss(style, letter.assets)}</style>
      <div
        ref={ref}
        className="lf-editor min-h-[50vh] outline-none [&_blockquote]:border-l-2 [&_blockquote]:border-foreground/15 [&_h1,&_h2]:font-normal"
        style={css}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        aria-label="Letter"
        data-select="text"
        spellCheck
        onInput={(e) => read((e.nativeEvent as InputEvent).inputType === 'insertParagraph')}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => {
          composing.current = false;
          read();
        }}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          // Each line of the pasted text becomes a paragraph; no outside formatting comes along.
          document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'));
        }}
        onDrop={(e) => e.preventDefault()}
      />
    </div>
  );
}
