// The element palette: click a tile to add it where it reads well (the
// envelope front, the address spot, the back panel...), or drag it onto the
// canvas to drop it in place, turned upright for the panel under it.
import { common, identity, resource } from '@napplet/sdk';
import { npubEncode } from 'nostr-tools/nip19';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ImageIcon,
  MailIcon,
  QrCodeIcon,
  StampIcon,
  TypeIcon,
  UserRoundIcon,
  MessageCircleIcon,
  ReplyIcon,
  type LucideIcon,
} from 'lucide-react';
import { ART, PATTERNS } from '../../art.ts';
import { runtimeHasDomain } from '../../domain-availability.ts';
import { ART_COLORS, boxAt, createElement, type ElementSpec } from '../../edit.ts';
import { emptyLetter, type Element, type ShapeKind, type SideId } from '../../model.ts';
import { layoutFor } from '../../folds/index.ts';
import { ElementSvg } from '../../render/SideSvg.tsx';
import { useEditor } from '../store.tsx';
import { fitText, useDesign } from './context.tsx';
import { Section } from './fields.tsx';
import { useFilePicker } from './files.tsx';
import { SPEC_MIME } from './Canvas.tsx';

/** Specs that belong on the envelope's outside when clicked. */
function homeSide(spec: ElementSpec, current: SideId): SideId {
  if (spec.kind === 'address' || spec.kind === 'stamp') return 'outside';
  return current;
}

export function Palette() {
  const { side } = useEditor();
  const design = useDesign();
  // Whether the picture being picked becomes a stamp (a ref: the shell picker answers later).
  const stampPicture = useRef(false);
  const pictures = useFilePicker(
    'image',
    (files) => void design.addPictures(files, { as: stampPicture.current ? 'stamp' : 'picture' }),
    design.notify,
  );

  const add = (spec: ElementSpec) => design.add(spec, { side: homeSide(spec, side) });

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
          <Tile label="QR code" icon={QrCodeIcon} spec={{ kind: 'qr', data: 'https://print-portal.ink/' }} onAdd={add} />
        </div>
      </Section>
      <NostrBits />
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
const PREVIEW_CTX = { letter: PREVIEW_LETTER, layout: layoutFor(PREVIEW_LETTER), side: 'inside' as const };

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
}: {
  label: string;
  spec: ElementSpec;
  onAdd: (spec: ElementSpec) => void;
  preview: Element;
}) {
  const pad = Math.max(preview.width, preview.height) * 0.08;
  return (
    <TileButton label={label} spec={spec} onClick={() => onAdd(spec)} compact>
      <svg
        viewBox={`${-pad} ${-pad} ${preview.width + 2 * pad} ${preview.height + 2 * pad}`}
        className="size-full max-h-12"
        aria-hidden
      >
        <ElementSvg element={preview} assets={{}} metrics={null} />
      </svg>
    </TileButton>
  );
}

interface Me {
  npub: string;
  name?: string;
  picture?: string;
}

/** The user's npub (NAP-IDENTITY) and profile (NAP-COMMON), read once. */
function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!runtimeHasDomain('identity')) return;
    let live = true;
    (async () => {
      const key = await identity.getPublicKey();
      const npub = key.startsWith('npub1') ? key : npubEncode(key);
      if (live) setMe({ npub });
      if (!runtimeHasDomain('common')) return;
      const result = await common.getProfile(key);
      const profile = result.ok ? result.profile : null;
      const name = (profile?.displayName || profile?.name || '').trim().slice(0, 80);
      if (live) setMe({ npub, name: name || undefined, picture: profile?.picture || undefined });
    })().catch((e: unknown) => console.warn('Could not read your Nostr profile', e));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

function NostrBits() {
  const { side, letter } = useEditor();
  const design = useDesign();
  const me = useMe();
  if (!me) return null;
  const nostr = `nostr:${me.npub}`;

  const replyCard = () => {
    const ctx = { letter, layout: design.layout, side, margins: design.margins };
    const qr = createElement({ kind: 'qr', data: nostr }, ctx);
    const r = (qr.rotation * Math.PI) / 180;
    const drop = qr.height / 2 + 5;
    const c = { x: qr.x + qr.width / 2 - Math.sin(r) * drop, y: qr.y + qr.height / 2 + Math.cos(r) * drop };
    const caption = fitText(
      {
        ...createElement({ kind: 'text', text: 'Reply to me on Nostr', style: { font: 'inter', size: 8 } }, ctx),
        ...boxAt(c, 40, 5, qr.rotation),
      },
      design.metrics,
    );
    design.addMany([qr, caption]);
  };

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
        <Tile label="My npub QR" icon={QrCodeIcon} spec={{ kind: 'qr', data: nostr }} onAdd={(s) => design.add(s)} />
        <Tile label="Reply on Nostr" icon={MessageCircleIcon} onClick={replyCard} />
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
