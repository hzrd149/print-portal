// The inspector: properties of the selected element(s), or of the side when
// nothing is selected. Every field edits live; typing or dragging a number in
// one field merges into one undo step.
import { useRef } from 'react';
import {
  AlignCenterIcon,
  AlignHorizontalJustifyCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowDownIcon,
  ArrowDownToLineIcon,
  ArrowUpIcon,
  ArrowUpToLineIcon,
  BoldIcon,
  CopyIcon,
  ItalicIcon,
  LockIcon,
  LockOpenIcon,
  Trash2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ART, PATTERNS } from '../../art.ts';
import {
  alignToPanel,
  duplicateElements,
  elementName,
  panelUnder,
  removeElements,
  reorderElements,
  setLocked,
  updateElements,
  addElements,
  type Reorder,
} from '../../edit.ts';
import { FONTS, userFontId } from '../../fonts.ts';
import { intrudes } from '../../margins.ts';
import { plainText, richText, type Align, type Element, type Letter, type TextStyle } from '../../model.ts';
import { DEFAULT_STAMP_LABEL } from '../../render/scene.ts';
import { useEditor } from '../store.tsx';
import { fitText, useDesign } from './context.tsx';
import { ColorField, Field, IconButton, Input, NativeSelect, NumberField, Section, Textarea } from './fields.tsx';
import { useFilePicker } from './files.tsx';
import { intrusionText } from './overlays.tsx';

const PAPERS: [string, string][] = [
  ['#ffffff', 'White'],
  ['#fbf6ea', 'Cream'],
  ['#efe4cf', 'Ivory laid'],
  ['#e3d3b4', 'Kraft'],
  ['#f8e5e1', 'Blush'],
  ['#e6eef7', 'Air mail blue'],
  ['#e7eee0', 'Sage'],
];

export function Inspector({ narrow }: { narrow?: boolean }) {
  const { letter, side, selection } = useEditor();
  const elements = letter[side].elements.filter((e) => selection.includes(e.id));
  if (!elements.length) return <SideProperties />;
  if (elements.length > 1) return <ManyProperties count={elements.length} ids={elements.map((e) => e.id)} />;
  return <ElementProperties key={elements[0].id} element={elements[0]} narrow={narrow} />;
}

function SideProperties() {
  const { letter, side, update } = useEditor();
  const background = letter[side].background;
  const setBackground = (color: string) =>
    update((l) => ({ ...l, [side]: { ...l[side], background: color } }), `background:${side}`);
  return (
    <Section title={side === 'inside' ? 'Inside paper' : 'Envelope paper'}>
      <p className="m-0 text-xs text-muted-foreground">
        Select something on the sheet to change it, or add from the palette. The paper colour prints edge to edge
        only as far as the printer reaches.
      </p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Paper colour">
        {PAPERS.map(([color, name]) => (
          <button
            key={color}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={background.toLowerCase() === color}
            onClick={() => setBackground(color)}
            className="size-7 cursor-pointer rounded-md border border-border shadow-xs outline-none aria-pressed:ring-2 aria-pressed:ring-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            style={{ background: color }}
          />
        ))}
      </div>
      <Field label="Colour">
        <ColorField label="Paper colour" value={background} onChange={(c) => c && setBackground(c)} />
      </Field>
    </Section>
  );
}

/** Order, lock, duplicate and delete for one or more elements. */
function Arrange({ ids, locked, single }: { ids: string[]; locked: boolean; single?: Element }) {
  const { letter, side, update, select } = useEditor();
  const { layout } = useDesign();
  const order = (how: Reorder) => update((l) => reorderElements(l, side, ids, how));
  const center = () =>
    update((l) =>
      updateElements(l, side, ids, (e) => {
        if (e.locked) return e;
        const panel = panelUnder(layout, side, { x: e.x + e.width / 2, y: e.y + e.height / 2 });
        return panel ? { ...e, ...alignToPanel(e, panel) } : e;
      }),
    );
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Arrange">
      <IconButton label="Bring to front" onClick={() => order('front')}>
        <ArrowUpToLineIcon aria-hidden />
      </IconButton>
      <IconButton label="Bring forward" onClick={() => order('forward')}>
        <ArrowUpIcon aria-hidden />
      </IconButton>
      <IconButton label="Send backward" onClick={() => order('backward')}>
        <ArrowDownIcon aria-hidden />
      </IconButton>
      <IconButton label="Send to back" onClick={() => order('back')}>
        <ArrowDownToLineIcon aria-hidden />
      </IconButton>
      <IconButton label="Centre on its panel" onClick={center} disabled={locked && Boolean(single)}>
        <AlignHorizontalJustifyCenterIcon aria-hidden />
      </IconButton>
      <IconButton label={locked ? 'Unlock' : 'Lock'} aria-pressed={locked} onClick={() => update((l) => setLocked(l, side, ids, !locked))}>
        {locked ? <LockIcon aria-hidden /> : <LockOpenIcon aria-hidden />}
      </IconButton>
      <IconButton
        label="Duplicate (Ctrl+D)"
        onClick={() => {
          const out = duplicateElements(letter, side, ids);
          const copies = out.letter[side].elements.slice(-out.ids.length);
          update((l) => addElements(l, side, copies));
          select(out.ids);
        }}
      >
        <CopyIcon aria-hidden />
      </IconButton>
      <IconButton
        label="Delete"
        className="text-destructive hover:text-destructive"
        onClick={() => {
          update((l) => removeElements(l, side, ids));
          select([]);
        }}
      >
        <Trash2Icon aria-hidden />
      </IconButton>
    </div>
  );
}

function ManyProperties({ count, ids }: { count: number; ids: string[] }) {
  const { letter, side } = useEditor();
  const locked = letter[side].elements.filter((e) => ids.includes(e.id)).every((e) => e.locked);
  return (
    <Section title={`${count} selected`}>
      <Arrange ids={ids} locked={locked} />
      <p className="m-0 text-xs text-muted-foreground">Drag any of them to move them together; arrows nudge.</p>
    </Section>
  );
}

function ElementProperties({ element, narrow }: { element: Element; narrow?: boolean }) {
  const { letter, side, update } = useEditor();
  const { metrics, margins } = useDesign();
  const id = element.id;
  const set = (patch: Partial<Element>, field: string) =>
    update(
      (l) => updateElements(l, side, [id], (e) => fitText({ ...e, ...patch } as Element, metrics)),
      `prop:${id}:${field}`,
    );
  const edges = intrudes(element, letter.paper, margins);
  const locked = Boolean(element.locked);

  return (
    <div data-inspector={element.kind}>
      <Section title={elementName(element)}>
        <Arrange ids={[id]} locked={locked} single={element} />
        {edges.length ? (
          <p className="m-0 rounded-md bg-warning/15 px-2 py-1 text-xs text-warning-foreground dark:text-warning">
            {intrusionText(edges)}. It may be cut off: move it in, or keep it if that is all right.
          </p>
        ) : null}
      </Section>
      <fieldset disabled={locked} className="grid">
        <KindFields element={element} set={set} />
        <Section title="Position">
          {narrow ? <NudgePad id={id} /> : null}
          <div className="grid grid-cols-2 gap-1">
            <NumberField label="X" unit="mm" value={element.x} onChange={(x) => set({ x }, 'x')} />
            <NumberField label="Y" unit="mm" value={element.y} onChange={(y) => set({ y }, 'y')} />
            <NumberField label="Width" unit="mm" min={1} value={element.width} onChange={(width) => set({ width }, 'width')} />
            <NumberField
              label="Height"
              unit="mm"
              min={1}
              value={element.height}
              disabled={element.kind === 'text' || element.kind === 'address'}
              onChange={(height) => set({ height }, 'height')}
            />
            <NumberField
              label="Rotation"
              unit="°"
              step={15}
              value={element.rotation}
              onChange={(r) => set({ rotation: ((r % 360) + 360) % 360 }, 'rotation')}
            />
            <NumberField
              label="Opacity"
              unit="%"
              step={5}
              min={0}
              max={100}
              value={Math.round((element.opacity ?? 1) * 100)}
              onChange={(o) => set({ opacity: o / 100 }, 'opacity')}
            />
          </div>
        </Section>
      </fieldset>
    </div>
  );
}

/** Arrow buttons that move the selection, for touch frames without dragging. */
function NudgePad({ id }: { id: string }) {
  const { side, update } = useEditor();
  const nudge = (dx: number, dy: number) =>
    update(
      (l) => updateElements(l, side, [id], (e) => (e.locked ? e : { ...e, x: e.x + dx, y: e.y + dy })),
      `nudge:${id}`,
    );
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Move">
      <span className="text-xs text-muted-foreground">Move 1 mm</span>
      <IconButton label="Move left" onClick={() => nudge(-1, 0)}>
        <ArrowUpIcon className="-rotate-90" aria-hidden />
      </IconButton>
      <IconButton label="Move up" onClick={() => nudge(0, -1)}>
        <ArrowUpIcon aria-hidden />
      </IconButton>
      <IconButton label="Move down" onClick={() => nudge(0, 1)}>
        <ArrowDownIcon aria-hidden />
      </IconButton>
      <IconButton label="Move right" onClick={() => nudge(1, 0)}>
        <ArrowUpIcon className="rotate-90" aria-hidden />
      </IconButton>
    </div>
  );
}

type Set = (patch: Partial<Element>, field: string) => void;

function KindFields({ element, set }: { element: Element; set: Set }) {
  switch (element.kind) {
    case 'text':
      return (
        <Section title="Text">
          <Textarea
            aria-label="Text"
            value={plainText(element.text)}
            onChange={(e) => set({ text: richText(e.target.value, element.text[0]?.align ?? 'left') }, 'text')}
          />
          <StyleFields
            style={element.style}
            onStyle={(style, field) => set({ style }, field)}
            align={element.text[0]?.align ?? 'left'}
            onAlign={(align) => set({ text: element.text.map((b) => ({ ...b, align })) }, 'align')}
            emphasis={{
              bold: element.text.every((b) => b.runs.every((r) => r.bold)),
              italic: element.text.every((b) => b.runs.every((r) => r.italic)),
              toggle: (k) => {
                const on = !element.text.every((b) => b.runs.every((r) => r[k]));
                set({ text: element.text.map((b) => ({ ...b, runs: b.runs.map((r) => ({ ...r, [k]: on })) })) }, k);
              },
            }}
          />
        </Section>
      );
    case 'address':
      return (
        <Section title={element.role === 'recipient' ? 'Address' : 'Return address'}>
          <Textarea
            aria-label="Address lines"
            value={element.lines.join('\n')}
            onChange={(e) => set({ lines: e.target.value.split('\n') }, 'lines')}
          />
          <Field label="Kind">
            <NativeSelect
              aria-label="Address kind"
              value={element.role}
              onChange={(e) => set({ role: e.target.value as 'recipient' | 'return' }, 'role')}
            >
              <option value="recipient">Recipient</option>
              <option value="return">Return address</option>
            </NativeSelect>
          </Field>
          <StyleFields
            style={element.style}
            onStyle={(style, field) => set({ style }, field)}
            align={element.align}
            onAlign={(align) => set({ align }, 'align')}
          />
        </Section>
      );
    case 'image':
      return (
        <Section title="Picture">
          <Field label="Fill">
            <NativeSelect aria-label="Picture fit" value={element.fit} onChange={(e) => set({ fit: e.target.value as 'cover' | 'contain' }, 'fit')}>
              <option value="cover">Fill the box (crop)</option>
              <option value="contain">Fit inside the box</option>
            </NativeSelect>
          </Field>
          <Field label="Corners">
            <NumberField label="Corner radius" unit="mm" min={0} value={element.radius ?? 0} onChange={(radius) => set({ radius }, 'radius')} />
          </Field>
          <div className="flex flex-wrap gap-1">
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                const side = Math.min(element.width, element.height);
                set({ width: side, height: side, radius: side / 2 }, 'round');
              }}
            >
              Make round
            </Button>
            <ReplacePicture id={element.id} field="asset" label="Replace picture" />
          </div>
        </Section>
      );
    case 'stamp':
      return (
        <Section title="Stamp">
          {element.asset ? null : (
            <Textarea
              aria-label="Stamp label"
              value={element.label ?? DEFAULT_STAMP_LABEL}
              onChange={(e) => set({ label: e.target.value }, 'label')}
            />
          )}
          <Field label="Colour">
            <ColorField label="Stamp colour" value={element.color} onChange={(color) => color && set({ color }, 'color')} />
          </Field>
          <div className="flex flex-wrap gap-1">
            <ReplacePicture id={element.id} field="asset" label={element.asset ? 'Replace picture' : 'Use a picture'} as="stamp" />
            {element.asset ? (
              <Button variant="outline" size="xs" onClick={() => set({ asset: undefined }, 'asset')}>
                Empty frame
              </Button>
            ) : null}
          </div>
        </Section>
      );
    case 'art':
      return (
        <Section title="Sticker">
          <Field label="Design">
            <NativeSelect aria-label="Sticker design" value={element.art} onChange={(e) => set({ art: e.target.value }, 'art')}>
              {ART.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Colour">
            <ColorField label="Sticker colour" value={element.color} onChange={(color) => color && set({ color }, 'color')} />
          </Field>
        </Section>
      );
    case 'shape':
      return (
        <Section title="Shape">
          <Field label="Shape">
            <NativeSelect
              aria-label="Shape"
              value={element.shape}
              onChange={(e) => set({ shape: e.target.value as typeof element.shape }, 'shape')}
            >
              <option value="rect">Rectangle</option>
              <option value="ellipse">Ellipse</option>
              <option value="line">Line</option>
              <option value="heart">Heart</option>
              <option value="star">Star</option>
            </NativeSelect>
          </Field>
          {element.shape !== 'line' ? (
            <Field label="Fill">
              <ColorField label="Fill colour" value={element.fill} allowNone onChange={(fill) => set({ fill }, 'fill')} />
            </Field>
          ) : null}
          <Field label="Outline">
            <ColorField label="Outline colour" value={element.stroke} allowNone onChange={(stroke) => set({ stroke }, 'stroke')} />
          </Field>
          <Field label="Line width">
            <NumberField label="Line width" unit="mm" step={0.1} min={0} value={element.strokeWidth} onChange={(strokeWidth) => set({ strokeWidth }, 'strokeWidth')} />
          </Field>
          {element.shape === 'rect' ? (
            <Field label="Corners">
              <NumberField label="Corner radius" unit="mm" min={0} value={element.radius ?? 0} onChange={(radius) => set({ radius }, 'radius')} />
            </Field>
          ) : null}
        </Section>
      );
    case 'pattern':
      return (
        <Section title="Pattern">
          <Field label="Pattern">
            <NativeSelect aria-label="Pattern" value={element.pattern} onChange={(e) => set({ pattern: e.target.value }, 'pattern')}>
              {PATTERNS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Colour">
            <ColorField label="Pattern colour" value={element.color} onChange={(color) => color && set({ color }, 'color')} />
          </Field>
          <Field label="Scale">
            <NumberField label="Tile size" unit="mm" min={1} max={60} value={element.scale} onChange={(scale) => set({ scale }, 'scale')} />
          </Field>
        </Section>
      );
    case 'qr':
      return (
        <Section title="QR code">
          <Field label="Link">
            <Input aria-label="QR code content" value={element.data} onChange={(e) => set({ data: e.target.value }, 'data')} />
          </Field>
          <Field label="Colour">
            <ColorField label="QR colour" value={element.color} onChange={(color) => color && set({ color }, 'color')} />
          </Field>
          <Field label="Backing">
            <ColorField label="QR background" value={element.background} allowNone onChange={(background) => set({ background }, 'background')} />
          </Field>
        </Section>
      );
  }
}

const ALIGNS: [Align, string, typeof AlignLeftIcon][] = [
  ['left', 'Align left', AlignLeftIcon],
  ['center', 'Centre', AlignCenterIcon],
  ['right', 'Align right', AlignRightIcon],
  ['justify', 'Justify', AlignJustifyIcon],
];

function StyleFields({
  style,
  onStyle,
  align,
  onAlign,
  emphasis,
}: {
  style: TextStyle;
  onStyle: (style: TextStyle, field: string) => void;
  align: Align;
  onAlign: (align: Align) => void;
  emphasis?: { bold: boolean; italic: boolean; toggle: (k: 'bold' | 'italic') => void };
}) {
  return (
    <>
      <FontField value={style.font} onChange={(font) => onStyle({ ...style, font }, 'font')} />
      <div className="grid grid-cols-2 gap-1">
        <NumberField label="Size" unit="pt" step={0.5} min={4} max={96} value={style.size} onChange={(size) => onStyle({ ...style, size }, 'size')} />
        <NumberField
          label="Line height"
          unit="×"
          step={0.05}
          min={0.8}
          max={3}
          value={style.lineHeight}
          onChange={(lineHeight) => onStyle({ ...style, lineHeight }, 'lineHeight')}
        />
      </div>
      <Field label="Colour">
        <ColorField label="Text colour" value={style.color} onChange={(color) => color && onStyle({ ...style, color }, 'color')} />
      </Field>
      <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Alignment">
        {ALIGNS.map(([a, label, Icon]) => (
          <IconButton key={a} label={label} aria-pressed={align === a} className={cn(align === a && 'bg-muted')} onClick={() => onAlign(a)}>
            <Icon aria-hidden />
          </IconButton>
        ))}
        {emphasis ? (
          <>
            <span className="mx-1 h-5 w-px bg-border" aria-hidden />
            <IconButton label="Bold" aria-pressed={emphasis.bold} className={cn(emphasis.bold && 'bg-muted')} onClick={() => emphasis.toggle('bold')}>
              <BoldIcon aria-hidden />
            </IconButton>
            <IconButton label="Italic" aria-pressed={emphasis.italic} className={cn(emphasis.italic && 'bg-muted')} onClick={() => emphasis.toggle('italic')}>
              <ItalicIcon aria-hidden />
            </IconButton>
          </>
        ) : null}
      </div>
    </>
  );
}

/** The built-in fonts, the letter's own fonts and "Add a font file…". */
function FontField({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const { letter } = useEditor();
  const design = useDesign();
  const picker = useFilePicker(
    'font',
    (files) => {
      void design.addFont(files[0]).then((asset) => asset && onChange(userFontId(asset.id)));
    },
    design.notify,
  );
  const userFonts = Object.values(letter.assets).filter((a) => a.width === 0 && a.height === 0);
  return (
    <Field label="Font">
      <div className="flex min-w-0 gap-1">
        {picker.input}
        <NativeSelect
          aria-label="Font"
          value={value}
          onChange={(e) => (e.target.value === '+add' ? picker.open() : onChange(e.target.value))}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
          {userFonts.map((a) => (
            <option key={a.id} value={userFontId(a.id)}>
              {a.name ?? 'My font'}
            </option>
          ))}
          <option value="+add">Add a font file…</option>
        </NativeSelect>
      </div>
    </Field>
  );
}

/** Pick a picture and put it in an element's `asset` field (pictures and stamps), as one undo step. */
function ReplacePicture({ id, label, as = 'picture' }: { id: string; field: 'asset'; label: string; as?: 'picture' | 'stamp' }) {
  const { side, update } = useEditor();
  const design = useDesign();
  const busy = useRef(false);
  const picker = useFilePicker(
    'image',
    (files) => {
      if (busy.current) return;
      busy.current = true;
      void design
        .decodePicture(files[0], as)
        .then((asset) => {
          if (!asset) return;
          update((l: Letter) => ({
            ...updateElements(l, side, [id], (e) => (e.kind === 'image' || e.kind === 'stamp' ? { ...e, asset: asset.id } : e)),
            assets: { ...l.assets, [asset.id]: asset },
          }));
          design.keep(asset);
        })
        .finally(() => {
          busy.current = false;
        });
    },
    design.notify,
  );
  return (
    <>
      {picker.input}
      <Button variant="outline" size="xs" onClick={picker.open}>
        {label}
      </Button>
    </>
  );
}
