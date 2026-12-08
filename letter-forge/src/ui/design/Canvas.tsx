// The design canvas: one side of the sheet at true proportions with the fold
// and the printer drawn over it, and direct manipulation of its elements.
//
// Pointer model (mouse, touch and pen alike, through pointer events with
// capture on the stage): press an element to select it (shift adds or
// removes) and drag to move the selection, snapping to the printable edge,
// creases, panels and other elements (Alt skips snapping); drag a handle to
// resize (shift keeps proportions) or the round handle to rotate (snaps to
// the panel's upright and to 15°, shift for 15° steps); drag on empty paper
// or desk for a marquee. One gesture is one undo step. On narrow frames
// (`interactive` false) a tap only selects, and the property sheet edits.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import {
  addElements,
  angleTo,
  duplicateElements,
  elementsInRect,
  nudgeElements,
  panelUnder,
  removeElements,
  resizeBox,
  snapBox,
  snapResize,
  snapRotation,
  snapTargets,
  updateElements,
  type ElementSpec,
  type Handle,
  type SnapLine,
} from '../../edit.ts';
import { intrudesSurface, SURFACE_NAMES } from '../../surface.ts';
import { FaceSvg } from '../../render/FaceSvg.tsx';
import { boxCorners, containsPoint } from '../../folds/geometry.ts';
import type { Box, DesignSurface, Element, Point, ShapeKind, TextStyle } from '../../model.ts';
import { ART_ASSET, plainText, richText } from '../../model.ts';
import { MM_PER_PT, type MetricsProvider } from '../../layout.ts';
import { faceCss } from '../../fonts.ts';
import { boxMatrix, matrixCss, PATTERNS } from '../../art.ts';
import { SideSvg } from '../../render/SideSvg.tsx';
import { cn } from '@/lib/utils';
import { useEditor } from '../store.tsx';
import { fitText, useDesign } from './context.tsx';
import { addSvgDecorations, isSvgFile } from './decorate.ts';
import { decorationForArt, useDecorations } from './library.ts';
import { decorationAsset } from '../../decorations.ts';
import {
  Guides,
  Marquee,
  NoPrintOverlay,
  OverlayDefs,
  PanelOverlay,
  SelectionFrame,
  UprightHint,
  WarningBadge,
  type HandleDown,
} from './overlays.tsx';

/** The palette's drag-and-drop payload type. */
export const SPEC_MIME = 'application/x-letter-forge-element';

const DROP_HEX = /^#[0-9a-f]{6}$/i;
const DROP_SHAPES: readonly string[] = ['rect', 'ellipse', 'line', 'heart', 'star'];
const isText = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;

/**
 * A palette spec from drag-and-drop data, or null. Only the shapes the palette
 * itself drags are accepted, rebuilt field by field; anything carrying an
 * asset (pictures are added through the file picker or a file drop, which
 * re-encode them) is refused, so a drop from another app cannot slip an
 * asset with a bad id or type into the letter.
 */
export function parseDroppedSpec(raw: string): ElementSpec | null {
  if (raw.length > 64 * 1024) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if ('asset' in o) return null;
  const optColor = (c: unknown) => c === undefined || (typeof c === 'string' && DROP_HEX.test(c));
  switch (o.kind) {
    case 'text': {
      if (o.text !== undefined && !isText(o.text, 10_000)) return null;
      const style: Partial<TextStyle> = {};
      if (o.style !== undefined) {
        if (!o.style || typeof o.style !== 'object' || Array.isArray(o.style)) return null;
        const st = o.style as Record<string, unknown>;
        if (st.font !== undefined) {
          if (!isText(st.font, 64) || !/^[a-z0-9-]+$/i.test(st.font)) return null;
          style.font = st.font;
        }
        if (st.size !== undefined) {
          if (typeof st.size !== 'number' || !(st.size >= 1 && st.size <= 200)) return null;
          style.size = st.size;
        }
        if (st.lineHeight !== undefined) {
          if (typeof st.lineHeight !== 'number' || !(st.lineHeight >= 0.5 && st.lineHeight <= 5)) return null;
          style.lineHeight = st.lineHeight;
        }
        if (st.color !== undefined) {
          if (!optColor(st.color)) return null;
          style.color = st.color as string;
        }
      }
      return { kind: 'text', ...(o.text !== undefined ? { text: o.text as string } : {}), ...(o.style ? { style } : {}) };
    }
    case 'address': {
      if (o.role !== 'recipient' && o.role !== 'return') return null;
      if (o.lines === undefined) return { kind: 'address', role: o.role };
      if (!Array.isArray(o.lines) || o.lines.length > 20 || !o.lines.every((l) => isText(l, 500))) return null;
      return { kind: 'address', role: o.role, lines: [...(o.lines as string[])] };
    }
    case 'stamp':
      return { kind: 'stamp' };
    case 'art':
      if (!isText(o.art, 100) || !optColor(o.color)) return null;
      return { kind: 'art', art: o.art, ...(o.color !== undefined ? { color: o.color as string } : {}) };
    case 'shape':
      if (!DROP_SHAPES.includes(o.shape as string)) return null;
      return { kind: 'shape', shape: o.shape as ShapeKind };
    case 'pattern':
      if (!isText(o.pattern, 100) || !optColor(o.color)) return null;
      return { kind: 'pattern', pattern: o.pattern, ...(o.color !== undefined ? { color: o.color as string } : {}) };
    case 'qr':
      if (!isText(o.data, 2048) || !o.data) return null;
      if (o.caption !== undefined && !isText(o.caption, 200)) return null;
      return { kind: 'qr', data: o.data, ...(o.caption ? { caption: o.caption as string } : {}) };
    default:
      return null;
  }
}

/** Desk space around the sheet, screen px: room for handles and for starting a marquee. */
export const DESK_PAD = 28;

/** How close, in screen px, a snap line has to be to catch. */
const SNAP_PX = 7;
/** How far, in screen px, a press must travel before it counts as a drag. */
const DRAG_PX = 3;

type Gesture =
  | { type: 'move'; start: Point; boxes: Map<string, Box>; primary: string; moved: boolean; key: string }
  | { type: 'resize'; id: string; handle: Handle; start: Box; key: string }
  | { type: 'rotate'; id: string; start: Box; key: string }
  | { type: 'marquee'; start: Point; base: string[]; add: boolean };

let gestures = 0;

export interface CanvasProps {
  /** Screen pixels per millimetre. */
  px: number;
  /** Full drag canvas (wide frames); false: tap to select only. */
  interactive: boolean;
  show: { folds: boolean; labels: boolean; margins: boolean };
}

export function Canvas({ px, interactive, show }: CanvasProps) {
  const editor = useEditor();
  const decorations = useDecorations();
  const design = useDesign();
  const { letter, side, selection, select, update } = editor;
  const { layout, surface, metrics } = design;
  const prefix = 'lfd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const stage = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [guides, setGuides] = useState<SnapLine[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const { width: W, height: H } = surface;
  const elements = letter[side].elements;
  const selected = new Set(selection);
  const panels = surface.panels;

  // Leaving a side or deleting the element ends inline editing.
  const editingElement = elements.find((e) => e.id === editing) ?? null;
  useEffect(() => {
    if (editing && !editingElement) setEditing(null);
  }, [editing, editingElement]);

  /** A pointer position in sheet mm. */
  function toSheet(clientX: number, clientY: number): Point {
    const svg = stage.current?.querySelector('svg[data-side]');
    const r = svg?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return { x: 0, y: 0 };
    return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
  }

  function capture(e: ReactPointerEvent) {
    stage.current?.focus({ preventScroll: true });
    try {
      stage.current?.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic events have no active pointer to capture.
    }
  }

  function onElementDown(e: ReactPointerEvent, element: Element) {
    if (!interactive || (e.button !== 0 && e.pointerType === 'mouse')) return;
    e.stopPropagation();
    stage.current?.focus({ preventScroll: true });
    let next = selection;
    if (e.shiftKey) {
      next = selected.has(element.id) ? selection.filter((id) => id !== element.id) : [...selection, element.id];
      select(next);
      return;
    }
    if (!selected.has(element.id)) {
      next = [element.id];
      select(next);
    }
    const movable = elements.filter((x) => next.includes(x.id) && !x.locked);
    if (!movable.length) return;
    capture(e);
    gesture.current = {
      type: 'move',
      start: toSheet(e.clientX, e.clientY),
      boxes: new Map(movable.map((x) => [x.id, { x: x.x, y: x.y, width: x.width, height: x.height, rotation: x.rotation }])),
      primary: movable.some((x) => x.id === element.id) ? element.id : movable[0].id,
      moved: false,
      key: `drag:${element.id}:${++gestures}`,
    };
  }

  const onHandleDown: HandleDown = (e, element, handle) => {
    if (!interactive || element.locked) return;
    e.stopPropagation();
    capture(e);
    const start = { x: element.x, y: element.y, width: element.width, height: element.height, rotation: element.rotation };
    gesture.current =
      handle === 'rotate'
        ? { type: 'rotate', id: element.id, start, key: `rotate:${element.id}:${++gestures}` }
        : { type: 'resize', id: element.id, handle, start, key: `resize:${element.id}:${++gestures}` };
  };

  function onStageDown(e: ReactPointerEvent) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (editing) setEditing(null);
    if (!interactive) return;
    capture(e);
    gesture.current = { type: 'marquee', start: toSheet(e.clientX, e.clientY), base: e.shiftKey ? selection : [], add: e.shiftKey };
  }

  function onMove(e: ReactPointerEvent) {
    const g = gesture.current;
    const p = toSheet(e.clientX, e.clientY);
    if (!g) {
      if (interactive && surface.envelope && e.pointerType === 'mouse') {
        const panel = panelUnder(surface, p);
        const id = panel && panel.role !== 'hidden' ? panel.id : null;
        if (id !== hover) setHover(id);
      }
      return;
    }
    const threshold = SNAP_PX / px;
    if (g.type === 'move') {
      let dx = p.x - g.start.x;
      let dy = p.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * px < DRAG_PX) return;
      g.moved = true;
      const primary = g.boxes.get(g.primary)!;
      let lines: SnapLine[] = [];
      if (!e.altKey) {
        const targets = snapTargets(letter, surface, [...g.boxes.keys()]);
        const snap = snapBox({ ...primary, x: primary.x + dx, y: primary.y + dy }, targets, threshold, surface);
        dx += snap.dx;
        dy += snap.dy;
        lines = snap.guides;
      }
      setGuides(lines);
      update(
        (l) =>
          updateElements(l, side, [...g.boxes.keys()], (x) => {
            const b = g.boxes.get(x.id)!;
            return { ...x, x: b.x + dx, y: b.y + dy };
          }),
        g.key,
      );
    } else if (g.type === 'resize') {
      const element = elements.find((x) => x.id === g.id);
      if (!element) return;
      const keepRatio = e.shiftKey || element.kind === 'qr' || (element.kind === 'image' && (element.radius ?? 0) > 0);
      let box = resizeBox(g.start, g.handle, p, { keepRatio, min: 2 });
      let lines: SnapLine[] = [];
      if (!e.altKey && !keepRatio) {
        const snapped = snapResize(box, g.handle, snapTargets(letter, surface, [g.id]), threshold);
        box = snapped.box;
        lines = snapped.guides;
      }
      setGuides(lines);
      update(
        (l) =>
          updateElements(l, side, [g.id], (x) => {
            let next = { ...x, ...box } as Element;
            if (next.kind === 'image' && (x.kind === 'image' && (x.radius ?? 0) >= Math.min(x.width, x.height) / 2 - 0.01))
              next = { ...next, radius: Math.min(box.width, box.height) / 2 };
            return fitText(next, metrics);
          }),
        g.key,
      );
    } else if (g.type === 'rotate') {
      const c = { x: g.start.x + g.start.width / 2, y: g.start.y + g.start.height / 2 };
      const panel = panelUnder(surface, c);
      const rotation = snapRotation(angleTo(c, p), panel?.upright ?? 0, { step: e.shiftKey });
      update((l) => updateElements(l, side, [g.id], (x) => ({ ...x, rotation })), g.key);
    } else {
      const rect = {
        x: Math.min(g.start.x, p.x),
        y: Math.min(g.start.y, p.y),
        width: Math.abs(p.x - g.start.x),
        height: Math.abs(p.y - g.start.y),
        rotation: 0,
      };
      setMarquee(rect);
      if (rect.width * px > DRAG_PX || rect.height * px > DRAG_PX) {
        const hit = elementsInRect(elements, rect);
        select(g.add ? [...new Set([...g.base, ...hit])] : hit);
      }
    }
  }

  function onUp() {
    const g = gesture.current;
    gesture.current = null;
    setGuides([]);
    if (g?.type === 'marquee') {
      if (!marquee || (marquee.width * px <= DRAG_PX && marquee.height * px <= DRAG_PX)) {
        if (!g.add) select([]);
      }
      setMarquee(null);
    }
  }

  // Pointer capture sends the click to the stage, so double-clicks find their element here: the topmost text under the pointer.
  function onDoubleClick(e: ReactMouseEvent) {
    if (!interactive) return;
    const p = toSheet(e.clientX, e.clientY);
    const hit = [...elements]
      .reverse()
      .find((x) => (x.kind === 'text' || x.kind === 'address') && !x.locked && containsPoint(boxCorners(x), p));
    if (hit) {
      select([hit.id]);
      setEditing(hit.id);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('textarea, input')) return;
    const mod = e.ctrlKey || e.metaKey;
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (e.key in arrows && selection.length) {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 1;
      const [dx, dy] = arrows[e.key];
      update((l) => nudgeElements(l, side, selection, dx * step, dy * step), `nudge:${selection.join()}`);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.length) {
      e.preventDefault();
      update((l) => removeElements(l, side, selection));
      select([]);
    } else if (mod && e.key.toLowerCase() === 'd' && selection.length) {
      e.preventDefault();
      const out = duplicateElements(letter, side, selection);
      const copies = out.letter[side].elements.slice(-out.ids.length);
      update((l) => addElements(l, side, copies));
      select(out.ids);
    } else if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      select(elements.map((x) => x.id));
    } else if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      editor.redo();
    } else if (e.key === 'Escape') {
      if (editing) setEditing(null);
      else select([]);
    } else if (e.key === 'Enter' && selection.length === 1) {
      const el = elements.find((x) => x.id === selection[0]);
      if (el && (el.kind === 'text' || el.kind === 'address') && !el.locked) {
        e.preventDefault();
        setEditing(el.id);
      }
    }
  }

  function onDragOver(e: DragEvent) {
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('Files') || types.includes(SPEC_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }

  function onDrop(e: DragEvent) {
    const at = toSheet(e.clientX, e.clientY);
    const raw = e.dataTransfer.getData(SPEC_MIME);
    if (raw) {
      e.preventDefault();
      let spec = parseDroppedSpec(raw);
      try {
        if (!spec) throw Error('not a palette item');
        // A decoration from the collection brings its SVG into the letter, unless the letter has it already.
        if (spec.kind === 'art' && spec.art.startsWith(ART_ASSET) && !editor.letter.assets[spec.art.slice(ART_ASSET.length)]) {
          const kept = decorationForArt(spec.art);
          if (!kept) throw Error('not in the collection');
          spec = { ...spec, asset: decorationAsset(kept) };
        }
        design.add(spec, { at });
      } catch {
        design.notify('That could not be added');
      }
      return;
    }
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) {
      e.preventDefault();
      const svgs = files.filter(isSvgFile);
      const pictures = files.filter((f) => !isSvgFile(f));
      if (pictures.length) void design.addPictures(pictures, { at });
      if (svgs.length) void addSvgDecorations(svgs, decorations, design, at);
    }
  }

  function editText(id: string, text: string) {
    update(
      (l) =>
        updateElements(l, side, [id], (x) => {
          if (x.kind === 'text') return fitText({ ...x, text: richText(text, x.text[0]?.align ?? 'left') }, metrics);
          if (x.kind === 'address') return fitText({ ...x, lines: text.split('\n') }, metrics);
          return x;
        }),
      `text:${id}`,
    );
  }

  const renderElement = (element: Element, rendered: ReactElement) => (
    <g
      style={{ pointerEvents: 'all', cursor: element.locked || !interactive ? 'pointer' : 'move', touchAction: interactive ? 'none' : 'auto' }}
      data-hit={element.id}
      onPointerDown={(e) => onElementDown(e, element)}
      onClick={(e) => {
        // Narrow frames: a tap (not a scroll) selects; shift still adds.
        if (interactive) return;
        e.stopPropagation();
        select(e.shiftKey ? [...new Set([...selection, element.id])] : [element.id]);
      }}
    >
      {rendered}
      {hollow(element) ? (
        // A border catches the pointer only along its band, so what lies inside it stays reachable.
        <rect
          width={Math.max(element.width, 1)}
          height={Math.max(element.height, 1)}
          transform={matrixCss(boxMatrix(element))}
          fill="none"
          stroke="transparent"
          strokeWidth={Math.max(14 / px, element.kind === 'pattern' ? element.scale * 1.5 : 0)}
          style={{ pointerEvents: 'stroke' }}
        />
      ) : (
        <rect
          width={Math.max(element.width, 1)}
          height={Math.max(element.height, 1)}
          transform={matrixCss(boxMatrix(element))}
          fill="transparent"
        />
      )}
    </g>
  );

  const warnings = elements.map((x) => ({ element: x, edges: intrudesSurface(x, surface) })).filter((w) => w.edges.length);
  const focusPanelId =
    hover ??
    (surface.envelope && selection.length === 1
      ? (() => {
          const el = elements.find((x) => x.id === selection[0]);
          if (!el) return null;
          const p = panelUnder(surface, { x: el.x + el.width / 2, y: el.y + el.height / 2 });
          return p && p.role !== 'hidden' ? p.id : null;
        })()
      : null);
  const focusPanel = panels.find((p) => p.id === focusPanelId);
  const single = selection.length === 1;

  return (
    <div
      ref={stage}
      tabIndex={0}
      role="application"
      aria-label={`${SURFACE_NAMES[side]} design canvas`}
      aria-roledescription="design canvas"
      className="relative shrink-0 outline-none"
      style={{ width: W * px + DESK_PAD * 2, height: H * px + DESK_PAD * 2, touchAction: interactive ? 'none' : 'auto' }}
      onPointerDown={onStageDown}
      onClick={() => !interactive && select([])}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => hover && !gesture.current && setHover(null)}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
      onDragOver={onDragOver}
      onDrop={onDrop}
      data-canvas
    >
      <div
        className={cn('absolute', !surface.envelope && 'rounded-[2px] shadow-paper ring-1 ring-foreground/10')}
        style={{ left: DESK_PAD, top: DESK_PAD, width: W * px, height: H * px, background: surface.envelope ? undefined : '#ffffff' }}
      >
        <SurfaceSvg
          letter={letter}
          surface={side}
          fold={layout}
          metrics={metrics}
          showFolds={show.folds}
          renderElement={renderElement}
          className="block size-full"
          style={{ pointerEvents: 'none', overflow: 'visible' }}
        >
          <OverlayDefs prefix={prefix} px={px} paper={surface} />
          {surface.envelope && show.labels ? <PanelOverlay panels={panels} prefix={prefix} px={px} labels /> : null}
          {show.margins ? <NoPrintOverlay zones={surface.zones} prefix={prefix} /> : null}
          {focusPanel && show.labels ? <UprightHint panel={focusPanel} px={px} /> : null}
          <Guides guides={guides} clip={`url(#${prefix}-paper)`} />
          {elements
            .filter((x) => selected.has(x.id))
            .map((x) => (
              <SelectionFrame
                key={x.id}
                element={x}
                px={px}
                handles={interactive && !x.locked && editing !== x.id}
                primary={single}
                onHandleDown={onHandleDown}
              />
            ))}
          {warnings.map((w) => (
            <WarningBadge key={w.element.id} element={w.element} edges={w.edges} px={px} />
          ))}
          {editingElement && (editingElement.kind === 'text' || editingElement.kind === 'address') ? (
            <InlineEditor
              element={editingElement}
              metrics={metrics}
              onText={(text) => editText(editingElement.id, text)}
              onDone={(refocus) => {
                setEditing(null);
                if (refocus) stage.current?.focus({ preventScroll: true });
              }}
            />
          ) : null}
          {marquee ? <Marquee rect={marquee} /> : null}
        </SurfaceSvg>
      </div>
    </div>
  );
}

/** The inside as the sheet (with its creases and text regions), or an envelope face as folded. */
function SurfaceSvg({
  surface,
  children,
  ...props
}: Omit<Parameters<typeof SideSvg>[0], 'side'> & { surface: DesignSurface }) {
  if (surface === 'inside')
    return (
      <SideSvg {...props} side="inside" showRegions>
        {children}
      </SideSvg>
    );
  return (
    <FaceSvg
      letter={props.letter}
      face={surface}
      fold={props.fold}
      metrics={props.metrics ?? null}
      showFolds={props.showFolds}
      renderElement={props.renderElement}
      className={props.className}
      style={props.style}
    >
      {children}
    </FaceSvg>
  );
}

/** Frames and edge borders: hollow in the middle. */
function hollow(e: Element): boolean {
  if (e.kind !== 'pattern') return false;
  const kind = PATTERNS.find((p) => p.id === e.pattern)?.kind;
  return kind === 'frame' || kind === 'edge';
}

/** A plain textarea over a text box or address, in the element's own frame (so it turns with it). */
function InlineEditor({
  element,
  metrics,
  onText,
  onDone,
}: {
  element: Element & { kind: 'text' | 'address' };
  metrics: MetricsProvider | null;
  onText: (text: string) => void;
  onDone: (refocus: boolean) => void;
}) {
  const value = element.kind === 'text' ? plainText(element.text) : element.lines.join('\n');
  const size = element.style.size * MM_PER_PT;
  const font = metrics?.resolve(element.style.font, false, false);
  return (
    <foreignObject
      transform={matrixCss(boxMatrix(element))}
      x={0}
      y={0}
      width={element.width}
      height={Math.max(element.height, size * element.style.lineHeight * 2)}
      style={{ pointerEvents: 'all', overflow: 'visible' }}
    >
      <textarea
        autoFocus
        aria-label={element.kind === 'text' ? 'Text' : 'Address lines'}
        defaultValue={value}
        spellCheck
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            onDone(true);
          }
        }}
        onBlur={() => onDone(false)}
        onChange={(e) => onText(e.target.value)}
        style={{
          width: '100%',
          height: '100%',
          minHeight: '100%',
          resize: 'none',
          border: 'none',
          outline: '1px solid var(--color-cyan)',
          padding: 0,
          margin: 0,
          fontSize: `${size}px`,
          lineHeight: element.style.lineHeight,
          fontFamily: font ? faceCss(font) : 'serif',
          color: element.style.color,
          background: 'color-mix(in oklab, var(--color-background) 92%, transparent)',
          textAlign: element.kind === 'text' ? (element.text[0]?.align === 'justify' ? 'justify' : element.text[0]?.align) : element.align,
          userSelect: 'text',
        }}
      />
    </foreignObject>
  );
}
