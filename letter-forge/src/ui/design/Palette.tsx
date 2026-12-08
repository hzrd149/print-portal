// The element palette: click a tile to add it where it reads well (the
// envelope front, the address spot, the back panel...), or drag it onto the
// canvas to drop it in place, turned upright for the panel under it.
import { resource } from '@napplet/sdk';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ImageIcon,
  MailIcon,
  QrCodeIcon,
  StampIcon,
  TypeIcon,
  UserRoundIcon,
  UploadIcon,
  XIcon,
  ReplyIcon,
  type LucideIcon,
} from 'lucide-react';
import { ART, PATTERNS } from '../../art.ts';
import { runtimeHasDomain } from '../../domain-availability.ts';
import { ART_COLORS, createElement, type ElementSpec } from '../../edit.ts';
import { emptyLetter, type Asset, type Element, type ShapeKind } from '../../model.ts';
import { decorationAsset, decorationElement, type Decoration } from '../../decorations.ts';
import { addSvgDecorations } from './decorate.ts';
import { useDecorations } from './library.ts';
import { layoutFor } from '../../folds/index.ts';
import { ElementSvg } from '../../render/SideSvg.tsx';
import { useDesign } from './context.tsx';
import { useMe } from './me.ts';
import { Section } from './fields.tsx';
import { useFilePicker } from './files.tsx';
import { SPEC_MIME } from './Canvas.tsx';
import { insideSurface } from '../../surface.ts';
import { resolveMargins } from '../../margins.ts';

export function Palette() {
  const design = useDesign();
  // Whether the picture being picked becomes a stamp (a ref: the shell picker answers later).
  const stampPicture = useRef(false);
  const pictures = useFilePicker(
    'image',
    (files) => void design.addPictures(files, { as: stampPicture.current ? 'stamp' : 'picture' }),
    design.notify,
  );

  const add = (spec: ElementSpec) => design.add(spec);

  return (
    <div className="grid" data-palette>
      {pictures.input}
      <Section title="Add">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1">
          <Tile label="Text" icon={TypeIcon} spec={{ kind: 'text' }} onAdd={add} />
          <Tile label="Address" icon={MailIcon} spec={{ kind: 'address', role: 'recipient' }} onAdd={add} />
          <Tile label="Return address" icon={ReplyIcon} spec={{ kind: 'address', role: 'return' }} onAdd={add} />
          <Tile
            label="Picture"
            icon={ImageIcon}
            onClick={() => {
              stampPicture.current = false;
              pictures.open();
            }}
          />
          <Tile label="Stamp" icon={StampIcon} spec={{ kind: 'stamp' }} onAdd={add} />
          <Tile
            label="Picture stamp"
            icon={StampIcon}
            onClick={() => {
              stampPicture.current = true;
              pictures.open();
            }}
          />
          <Tile label="QR code" icon={QrCodeIcon} spec={{ kind: 'qr', data: 'Your text or link' }} onAdd={add} />
        </div>
      </Section>
      <NostrBits />
      <MyDecorations />
      <Section title="Stickers and seals">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1">
          {ART.map((art) => (
            <PreviewTile
              key={art.id}
              label={art.label}
              spec={{ kind: 'art', art: art.id }}
              onAdd={add}
              preview={{
                id: art.id,
                kind: 'art',
                x: 0,
                y: 0,
                width: art.width,
                height: art.height,
                rotation: 0,
                art: art.id,
                color: ART_COLORS[art.category],
              }}
            />
          ))}
        </div>
      </Section>
      <Section title="Patterns and borders">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1">
          {PATTERNS.map((p) => (
            <PreviewTile
              key={p.id}
              label={p.label}
              spec={{ kind: 'pattern', pattern: p.id }}
              onAdd={add}
              preview={{
                id: p.id,
                kind: 'pattern',
                x: 0,
                y: 0,
                width: 30,
                height: 30,
                rotation: 0,
                pattern: p.id,
                color: p.category === 'border' ? '#b4432f' : '#9c8566',
                scale: 6,
              }}
            />
          ))}
        </div>
      </Section>
      <Section title="Shapes">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1">
          {(['rect', 'ellipse', 'line', 'heart', 'star'] as ShapeKind[]).map((shape) => {
            const sample = createElement({ kind: 'shape', shape }, PREVIEW_CTX);
            return (
              <PreviewTile
                key={shape}
                label={{ rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', heart: 'Heart', star: 'Star' }[shape]}
                spec={{ kind: 'shape', shape }}
                onAdd={add}
                preview={{ ...sample, x: 0, y: 0, rotation: 0, strokeWidth: sample.kind === 'shape' && sample.stroke ? 1.5 : 0 } as Element}
              />
            );
          })}
        </div>
      </Section>
    </div>
  );
}

// A context for building preview elements (sizes only; placement is ignored).
const PREVIEW_LETTER = emptyLetter(undefined, undefined, 0);
const PREVIEW_CTX = {
  letter: PREVIEW_LETTER,
  surface: insideSurface(layoutFor(PREVIEW_LETTER), resolveMargins(undefined, 'inside')),
};

function dragStart(spec: ElementSpec) {
  return (e: DragEvent) => {
    e.dataTransfer.setData(SPEC_MIME, JSON.stringify(spec));
    e.dataTransfer.effectAllowed = 'copy';
  };
}

function TileButton({
  label,
  spec,
  onClick,
  children,
  compact,
}: {
  label: string;
  spec?: ElementSpec;
  onClick: () => void;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      title={spec ? `${label}: click to add, or drag onto the sheet` : label}
      aria-label={compact ? `Add ${label.toLowerCase()}` : undefined}
      draggable={Boolean(spec)}
      onDragStart={spec ? dragStart(spec) : undefined}
      onClick={onClick}
      className={
        compact
          ? 'grid aspect-square cursor-pointer place-items-center rounded-md border border-border/60 bg-card p-1 shadow-xs outline-none hover:border-ring hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'
          : 'flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-border/60 bg-card px-1 py-1.5 text-center text-xs leading-tight shadow-xs outline-none hover:border-ring hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'
      }
    >
      {children}
    </button>
  );
}

function Tile({
  label,
  icon: Icon,
  spec,
  onAdd,
  onClick,
  disabled,
}: {
  label: string;
  icon: LucideIcon;
  spec?: ElementSpec;
  onAdd?: (spec: ElementSpec) => void;
  onClick?: () => void;
  disabled?: boolean;
}) {
  if (disabled) return null;
  return (
    <TileButton label={label} spec={spec} onClick={() => (spec && onAdd ? onAdd(spec) : onClick?.())}>
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      <span>{label}</span>
    </TileButton>
  );
}

function PreviewTile({
  label,
  spec,
  onAdd,
  preview,
  assets = {},
}: {
  label: string;
  spec: ElementSpec;
  onAdd: (spec: ElementSpec) => void;
  preview: Element;
  assets?: Record<string, Asset>;
}) {
  const pad = Math.max(preview.width, preview.height) * 0.08;
  return (
    <TileButton label={label} spec={spec} onClick={() => onAdd(spec)} compact>
      <svg
        viewBox={`${-pad} ${-pad} ${preview.width + 2 * pad} ${preview.height + 2 * pad}`}
        className="size-full max-h-12"
        aria-hidden
      >
        <ElementSvg element={preview} assets={assets} metrics={null} />
      </svg>
    </TileButton>
  );
}

function NostrBits() {
  const design = useDesign();
  const me = useMe();
  if (!me) return null;
  const avatar = async () => {
    if (!me.picture) return;
    try {
      const blob = await resource.bytes(me.picture);
      await design.addPictures([new File([blob], 'avatar', { type: blob.type || 'image/jpeg' })], { as: 'avatar' });
    } catch (e) {
      design.notify(`Could not load your profile picture: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Section title="Nostr">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1">
        {me.name ? (
          <Tile
            label="My name"
            icon={TypeIcon}
            spec={{ kind: 'text', text: me.name, style: { font: 'fredoka', size: 14 } }}
            onAdd={(s) => design.add(s)}
          />
        ) : null}
        {me.picture && runtimeHasDomain('resource') ? (
          <Tile label="My picture" icon={UserRoundIcon} onClick={() => void avatar()} />
        ) : null}
      </div>
    </Section>
  );
}

/**
 * The user's own SVG decorations, kept across letters: upload once, add to
 * any letter. Dragging one onto the sheet works like any palette item; the
 * canvas brings its SVG into the letter.
 */
function MyDecorations() {
  const design = useDesign();
  const decorations = useDecorations();
  const [managing, setManaging] = useState(false);
  const svgs = useFilePicker('svg', (files) => void addSvgDecorations(files, decorations, design), design.notify);
  if (!decorations.available) return null;
  const list = decorations.list ?? [];
  const add = (d: Decoration) => design.add({ ...decorationElement(d), asset: decorationAsset(d) });
  const remove = (d: Decoration) =>
    decorations.remove(d.id).catch((e: unknown) => design.notify(e instanceof Error ? e.message : String(e)));
  return (
    <Section title="My decorations">
      {svgs.input}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1" data-decorations>
        <TileButton label="Upload SVG decorations" onClick={svgs.open} compact>
          <UploadIcon className="size-4 text-muted-foreground" aria-hidden />
        </TileButton>
        {list.map((d) => {
          const asset = decorationAsset(d);
          const element = decorationElement(d);
          const preview: Element = { id: d.id, x: 0, y: 0, width: d.width, height: d.height, rotation: 0, ...element };
          return (
            <div key={d.id} className="relative">
              <PreviewTile label={d.name} spec={element} onAdd={() => add(d)} preview={preview} assets={{ [asset.id]: asset }} />
              {managing ? (
                <button
                  type="button"
                  aria-label={`Remove ${d.name} from my decorations`}
                  title="Remove from my decorations (letters using it keep it)"
                  onClick={() => void remove(d)}
                  className="absolute -top-1 -right-1 grid size-5 cursor-pointer place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-xs hover:text-destructive"
                >
                  <XIcon className="size-3" aria-hidden />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{list.length ? 'Small SVGs, kept for every letter.' : 'Upload small SVGs to reuse them in every letter.'}</span>
        {list.length ? (
          <button type="button" className="cursor-pointer underline-offset-2 hover:underline" onClick={() => setManaging(!managing)}>
            {managing ? 'Done' : 'Manage'}
          </button>
        ) : null}
      </div>
    </Section>
  );
}
