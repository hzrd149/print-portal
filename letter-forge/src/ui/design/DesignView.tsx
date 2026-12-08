// Design mode: decorate the inside of the sheet, or the envelope as it looks
// folded (its front and back, upright). A toolbar (face, overlays, zoom), the
// canvas on the desk, and the palette, inspector and layers. From
// 768 px wide the panels flank the canvas and elements are dragged directly;
// narrower, the canvas sits above a tabbed property sheet (Add, Edit, Layers)
// and a tap selects.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  FoldVerticalIcon,
  LayersIcon,
  MaximizeIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  SquareDashedIcon,
  TagIcon,
} from 'lucide-react';
import { layoutFor } from '../../folds/index.ts';
import { DEFAULT_MARGIN, resolveMargins } from '../../margins.ts';
import type { DesignSurface } from '../../model.ts';
import { intrudesSurface, surfaceFor } from '../../surface.ts';
import { useLetterMetrics } from '../../render/SideSvg.tsx';
import { useEditor } from '../store.tsx';
import { cn } from '@/lib/utils';
import { Canvas, DESK_PAD } from './Canvas.tsx';
import { DesignContext, makeDesign } from './context.tsx';
import { IconButton } from './fields.tsx';
import { Inspector } from './Inspector.tsx';
import { Layers } from './Layers.tsx';
import { Palette } from './Palette.tsx';

/** CSS pixels per millimetre at 100 %: CSS's own 96 px to the inch, the size a ruler sees on most screens. */
export const PHYSICAL_PX = 96 / 25.4;

/** The canvas gets drag handles from this frame width. */
const WIDE = 768;

const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4];

type Tab = 'add' | 'edit' | 'layers';

const FACE_LABELS: Partial<Record<DesignSurface, string>> = { front: 'Front', back: 'Back' };

/** Design one or more surfaces: `['inside']`, or the envelope's `['front', 'back']`. */
export function DesignView({ surfaces }: { surfaces: DesignSurface[] }) {
  const editor = useEditor();
  const { letter, setSide, selection, target } = editor;
  // The section decides what is designed: another section's surface switches to this one's first.
  const side = surfaces.includes(editor.side) ? editor.side : surfaces[0];
  useEffect(() => {
    if (!surfaces.includes(editor.side)) setSide(surfaces[0]);
  }, [editor.side, surfaces, setSide]);
  const layout = layoutFor(letter);
  const margins = resolveMargins(target?.caps?.margins, side === 'inside' ? 'inside' : 'outside');
  const surface = surfaceFor(layout, side, target?.caps?.margins);
  const metrics = useLetterMetrics(letter);
  const [status, setStatus] = useState('');
  const [show, setShow] = useState({ folds: true, labels: true, margins: true });
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [tab, setTab] = useState<Tab>('add');
  const root = useRef<HTMLDivElement>(null);
  const well = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [wellSize, setWellSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const observe = (el: HTMLElement | null, set: (s: { width: number; height: number }) => void) => {
      if (!el) return () => {};
      const ro = new ResizeObserver(([entry]) => {
        const r = entry.contentRect;
        set({ width: Math.round(r.width), height: Math.round(r.height) });
      });
      ro.observe(el);
      return () => ro.disconnect();
    };
    const a = observe(root.current, setFrame);
    const b = observe(well.current, setWellSize);
    return () => {
      a();
      b();
    };
  }, []);

  // Unknown width (before the first measure, or in tests) counts as wide.
  const wide = frame.width === 0 || frame.width >= WIDE;

  // A selection made on the canvas opens the property sheet on narrow frames.
  const selected = selection.join();
  useEffect(() => {
    if (selected) setTab('edit');
  }, [selected]);

  // Ctrl/Cmd + wheel zooms (a native listener: React's wheel listener is passive).
  const fitPx = fitScale(wellSize, surface);
  const px = zoom === 'fit' ? fitPx : zoom * PHYSICAL_PX;
  const pxRef = useRef(px);
  useEffect(() => {
    pxRef.current = px;
  }, [px]);
  useEffect(() => {
    const el = well.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const current = pxRef.current / PHYSICAL_PX;
      setZoom(clampZoom(current * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const design = makeDesign({ ...editor, side }, layout, surface, metrics, setStatus);
  const percent = Math.round((px / PHYSICAL_PX) * 100);
  const warnings = letter[side].elements.filter((e) => intrudesSurface(e, surface).length).length;
  const marginNote = target
    ? margins.known
      ? `${target.label}: no-print zone top ${fmt(margins.top)}, right ${fmt(margins.right)}, bottom ${fmt(margins.bottom)}, left ${fmt(margins.left)} mm`
      : `${target.label}: printer margins unknown, assuming ${DEFAULT_MARGIN} mm`
    : `No printer chosen: margins unknown, assuming ${DEFAULT_MARGIN} mm`;

  const switchSide = (s: DesignSurface) => {
    if (s === side) return;
    editor.select([]);
    setSide(s);
  };

  const step = (dir: 1 | -1) => {
    const current = px / PHYSICAL_PX;
    const next = dir > 0 ? ZOOMS.find((z) => z > current + 0.01) : [...ZOOMS].reverse().find((z) => z < current - 0.01);
    setZoom(next ?? clampZoom(current));
  };

  const toolbar = (
    <div className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border/70 bg-background/70 px-2 py-1">
      {surfaces.length > 1 ? (
        <div role="group" aria-label="Envelope face" className="flex shrink-0 rounded-lg bg-muted p-[3px]">
          {surfaces.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={side === id}
              onClick={() => switchSide(id)}
              className="h-[26px] cursor-pointer rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {FACE_LABELS[id] ?? id}
            </button>
          ))}
        </div>
      ) : null}
      <div role="group" aria-label="Show" className="flex items-center">
        <ToggleIcon label={surface.envelope ? 'Seams' : 'Fold lines'} on={show.folds} onClick={() => setShow({ ...show, folds: !show.folds })}>
          <FoldVerticalIcon aria-hidden />
        </ToggleIcon>
        <ToggleIcon label="Panel labels" on={show.labels} onClick={() => setShow({ ...show, labels: !show.labels })}>
          <TagIcon aria-hidden />
        </ToggleIcon>
        <ToggleIcon label="No-print zone" on={show.margins} onClick={() => setShow({ ...show, margins: !show.margins })}>
          <SquareDashedIcon aria-hidden />
        </ToggleIcon>
      </div>
      <div role="group" aria-label="Zoom" className="ml-auto flex items-center">
        <IconButton label="Zoom out" onClick={() => step(-1)}>
          <MinusIcon aria-hidden />
        </IconButton>
        <button
          type="button"
          title="Actual size (100 %)"
          aria-label={`Zoom ${percent} %, show actual size`}
          className="h-8 w-12 cursor-pointer rounded-md text-xs tabular-nums text-muted-foreground hover:bg-muted"
          onClick={() => setZoom(1)}
        >
          {percent} %
        </button>
        <IconButton label="Zoom in" onClick={() => step(1)}>
          <PlusIcon aria-hidden />
        </IconButton>
        <IconButton label="Fit to view" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
          <MaximizeIcon aria-hidden />
        </IconButton>
      </div>
    </div>
  );

  const canvas = (
    <div
      ref={well}
      className="desk min-h-0 min-w-0 flex-1 overflow-auto"
      data-select="none"
      aria-label="Desk"
    >
      <div className="grid min-h-full min-w-full w-max place-items-center">
        <Canvas px={px} interactive={wide} show={show} />
      </div>
    </div>
  );

  const statusLine = (
    <p
      role="status"
      className="m-0 flex min-w-0 items-center gap-2 border-t border-border/70 bg-background/70 px-2 py-1 text-xs text-muted-foreground"
    >
      <span className={cn('truncate', !margins.known && 'text-warning-foreground dark:text-warning')}>{marginNote}</span>
      {warnings ? (
        <span className="shrink-0 font-medium text-warning-foreground dark:text-warning">
          {warnings === 1 ? '1 element reaches' : `${warnings} elements reach`} into the no-print zone
        </span>
      ) : null}
      {status ? <span className="ml-auto truncate">{status}</span> : null}
    </p>
  );

  return (
    <DesignContext value={design}>
      <div ref={root} className="flex h-full min-h-0 flex-col" data-design={wide ? 'wide' : 'narrow'}>
        {toolbar}
        {wide ? (
          <div className="flex min-h-0 flex-1">
            <aside aria-label="Add to the letter" className="w-52 shrink-0 overflow-y-auto border-r border-border/70 bg-background/80 xl:w-60">
              <Palette />
            </aside>
            {canvas}
            <aside aria-label="Properties" className="flex w-64 shrink-0 flex-col overflow-y-auto border-l border-border/70 bg-background/80 xl:w-72">
              <Inspector />
              <Layers />
            </aside>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-[3] flex-col">{canvas}</div>
            <div className="flex min-h-0 flex-[2] flex-col border-t border-border/70 bg-background/90">
              <div role="tablist" aria-label="Design panels" className="flex shrink-0 gap-0.5 p-1">
                {(
                  [
                    ['add', 'Add', PlusIcon],
                    ['edit', 'Edit', PencilIcon],
                    ['layers', 'Layers', LayersIcon],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm text-foreground/60 aria-selected:bg-muted aria-selected:text-foreground"
                  >
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
              <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
                {tab === 'add' ? <Palette /> : tab === 'edit' ? <Inspector narrow /> : <Layers />}
              </div>
            </div>
          </div>
        )}
        {statusLine}
      </div>
    </DesignContext>
  );
}

function ToggleIcon({
  label,
  on,
  onClick,
  children,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <IconButton
      label={`${on ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
      aria-pressed={on}
      onClick={onClick}
      className={cn(on ? 'text-foreground' : 'text-muted-foreground/60')}
    >
      {children}
    </IconButton>
  );
}

/** Pixels per mm that fit the whole sheet (plus the desk margin) in the well. */
function fitScale(well: { width: number; height: number }, paper: { width: number; height: number }): number {
  if (!well.width || !well.height) return 2;
  const k = Math.min((well.width - 2 * DESK_PAD) / paper.width, (well.height - 2 * DESK_PAD) / paper.height);
  return Math.max(0.3, k);
}

function clampZoom(z: number): number {
  return Math.min(6, Math.max(0.1, Math.round(z * 100) / 100));
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}
