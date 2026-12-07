// The design canvas's screen-only layers, drawn in side millimetres over the
// letter: panel tints and labels, the hatched no-print zone, the "reads this
// way" hint, snap guides, warnings and the selection handles. Sizes meant to
// stay constant on screen take `px` (screen pixels per mm).
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { boxMatrix, matrixCss, num } from '../../art.ts';
import { HANDLES, handleSpot, readingFrame, type Handle, type SnapLine } from '../../edit.ts';
import { boxCorners, polygonArea } from '../../folds/geometry.ts';
import type { Panel, PanelRole } from '../../folds/types.ts';
import { noPrintZones, type Edge, type SideMargins } from '../../margins.ts';
import type { Element, Paper } from '../../model.ts';

const NON_SCALING: CSSProperties = { vectorEffect: 'non-scaling-stroke' };

const ROLE_COLOR: Record<PanelRole, string> = {
  letter: 'var(--color-muted-foreground)',
  front: 'var(--color-cyan)',
  back: 'color-mix(in oklab, var(--color-yellow) 55%, var(--color-foreground))',
  flap: 'var(--color-magenta)',
  hidden: 'var(--color-muted-foreground)',
};

/** Pattern definitions the overlays share; ids are unique per canvas. */
export function OverlayDefs({ prefix, px, paper }: { prefix: string; px: number; paper: Paper }) {
  const s = 6 / px;
  return (
    <defs>
      <clipPath id={`${prefix}-paper`}>
        <rect width={paper.width} height={paper.height} />
      </clipPath>
      <pattern id={`${prefix}-hatch`} patternUnits="userSpaceOnUse" width={s} height={s} patternTransform="rotate(45)">
        <rect width={s} height={s} style={{ fill: 'var(--color-warning)', opacity: 0.12 }} />
        <line x1={0} y1={0} x2={0} y2={s} style={{ stroke: 'var(--color-warning)', strokeWidth: s / 3, opacity: 0.55 }} />
      </pattern>
      <pattern
        id={`${prefix}-hidden`}
        patternUnits="userSpaceOnUse"
        width={s * 1.5}
        height={s * 1.5}
        patternTransform="rotate(-45)"
      >
        <line
          x1={0}
          y1={0}
          x2={0}
          y2={s * 1.5}
          style={{ stroke: 'var(--color-muted-foreground)', strokeWidth: s / 6, opacity: 0.25 }}
        />
      </pattern>
    </defs>
  );
}

/** Panels tinted by what they become, labelled in the direction they will read. */
export function PanelOverlay({
  panels,
  prefix,
  px,
  labels,
}: {
  panels: Panel[];
  prefix: string;
  px: number;
  labels: boolean;
}) {
  return (
    <g aria-hidden data-overlay="panels">
      {panels.map((p) => {
        const points = p.polygon.map((q) => `${num(q.x)},${num(q.y)}`).join(' ');
        if (p.role === 'letter') return null;
        return (
          <polygon
            key={p.id}
            points={points}
            fill={p.role === 'hidden' ? `url(#${prefix}-hidden)` : ROLE_COLOR[p.role]}
            fillOpacity={p.role === 'hidden' ? 1 : 0.07}
            data-role={p.role}
          />
        );
      })}
      {labels
        ? panels
            .filter((p) => p.role !== 'letter' && p.role !== 'hidden' && polygonArea(p.polygon) > 600)
            .map((p) => <PanelLabel key={p.id} panel={p} px={px} />)
        : null}
    </g>
  );
}

function PanelLabel({ panel, px }: { panel: Panel; px: number }) {
  const frame = readingFrame(panel);
  const size = Math.min(11 / px, frame.height / 5, frame.width / 8);
  // Near the top of the panel as it reads, clear of the address in its middle.
  const y = -frame.height / 2 + size * 1.6;
  return (
    <text
      x={0}
      y={y}
      transform={`translate(${num(frame.center.x)} ${num(frame.center.y)}) rotate(${num(frame.rotation)})`}
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize={size}
      style={{
        fill: ROLE_COLOR[panel.role],
        fontFamily: 'var(--font-sans)',
        fontWeight: 600,
        opacity: 0.75,
        letterSpacing: '0.04em',
      }}
    >
      {panel.label}
    </text>
  );
}

/** The hovered or selected panel outlined, with an arrow to the top of its content once folded. */
export function UprightHint({ panel, px }: { panel: Panel; px: number }) {
  const frame = readingFrame(panel);
  const len = Math.min(frame.height * 0.35, 40 / px + 6);
  const size = 11 / px;
  const head = 5 / px;
  const points = panel.polygon.map((q) => `${num(q.x)},${num(q.y)}`).join(' ');
  return (
    <g aria-hidden data-overlay="upright" data-upright={panel.upright}>
      <polygon
        points={points}
        fill="none"
        style={{ ...NON_SCALING, stroke: ROLE_COLOR[panel.role], strokeWidth: 2, opacity: 0.8 }}
      />
      <g transform={`translate(${num(frame.center.x)} ${num(frame.center.y)}) rotate(${num(frame.rotation)})`}>
        <line x1={0} y1={len / 2} x2={0} y2={-len / 2} style={{ ...NON_SCALING, stroke: ROLE_COLOR[panel.role], strokeWidth: 2 }} />
        <path
          d={`M${num(-head)} ${num(-len / 2 + head)}L0 ${num(-len / 2)}L${num(head)} ${num(-len / 2 + head)}`}
          fill="none"
          style={{ ...NON_SCALING, stroke: ROLE_COLOR[panel.role], strokeWidth: 2 }}
        />
        <text
          x={0}
          y={-len / 2 - size * 0.6}
          textAnchor="middle"
          fontSize={size}
          style={{ fill: ROLE_COLOR[panel.role], fontFamily: 'var(--font-sans)', fontWeight: 600 }}
        >
          ↻ {panel.label}: reads this way
        </text>
      </g>
    </g>
  );
}

/** The hatched strips the printer cannot reach, with the printable edge dashed. */
export function NoPrintOverlay({ paper, margins, prefix }: { paper: Paper; margins: SideMargins; prefix: string }) {
  const zones = noPrintZones(paper, margins);
  return (
    <g aria-hidden data-overlay="no-print">
      {zones.map((z) => (
        <rect
          key={z.edge}
          x={z.x}
          y={z.y}
          width={z.width}
          height={z.height}
          fill={`url(#${prefix}-hatch)`}
          data-zone={z.edge}
        />
      ))}
      <rect
        x={margins.left}
        y={margins.top}
        width={Math.max(0, paper.width - margins.left - margins.right)}
        height={Math.max(0, paper.height - margins.top - margins.bottom)}
        fill="none"
        style={{ ...NON_SCALING, stroke: 'var(--color-warning)', strokeDasharray: '4 3', opacity: 0.8 }}
      />
    </g>
  );
}

const EDGE_WORD: Record<Edge, string> = { top: 'top', bottom: 'bottom', left: 'left', right: 'right' };

export function intrusionText(edges: Edge[]): string {
  const list = edges.map((e) => EDGE_WORD[e]);
  const words = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
  return `Reaches into the no-print zone at the ${words} edge${list.length > 1 ? 's' : ''}`;
}

/** A small warning badge at an element's top-right corner. */
export function WarningBadge({ element, edges, px }: { element: Element; edges: Edge[]; px: number }) {
  // At the box's own top-right corner, so it follows a turned element.
  const corner = boxCorners(element)[1];
  const r = 7 / px;
  const { x, y } = corner;
  return (
    <g data-warning={element.id} transform={`translate(${num(x)} ${num(y)})`} style={{ pointerEvents: 'none' }}>
      <title>{intrusionText(edges)}</title>
      <circle r={r} style={{ fill: 'var(--color-warning)', stroke: 'var(--color-background)', strokeWidth: r / 5 }} />
      <text
        y={r * 0.38}
        textAnchor="middle"
        fontSize={r * 1.25}
        style={{ fill: 'var(--color-warning-foreground)', fontFamily: 'var(--font-sans)', fontWeight: 700 }}
      >
        !
      </text>
    </g>
  );
}

export function Guides({ guides, clip }: { guides: SnapLine[]; clip: string }) {
  return (
    <g aria-hidden data-overlay="guides" clipPath={clip}>
      {guides.map((g, i) => (
        <line
          key={i}
          x1={g.a.x}
          y1={g.a.y}
          x2={g.b.x}
          y2={g.b.y}
          style={{
            ...NON_SCALING,
            stroke: g.source === 'margin' ? 'var(--color-warning)' : 'var(--color-magenta)',
            strokeWidth: 1,
          }}
        />
      ))}
    </g>
  );
}

export function Marquee({ rect }: { rect: { x: number; y: number; width: number; height: number } }) {
  return (
    <rect
      {...rect}
      data-overlay="marquee"
      style={{ ...NON_SCALING, fill: 'var(--color-cyan)', fillOpacity: 0.08, stroke: 'var(--color-cyan)', strokeDasharray: '3 2' }}
    />
  );
}

/** CSS resize cursor for a handle on a box turned `rotation` degrees. */
function handleCursor(handle: Handle, rotation: number): string {
  const [fx, fy] = handleSpot(handle);
  const angle = (Math.atan2(fy - 0.5, fx - 0.5) * 180) / Math.PI + rotation;
  const a = ((Math.round(angle / 45) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][a];
}

export type HandleDown = (e: ReactPointerEvent, element: Element, handle: Handle | 'rotate') => void;

/**
 * The selection frame of one element in its own frame: an outline, resize
 * handles (text and addresses only change width: their height follows the
 * text) and a rotate handle above the top edge.
 */
export function SelectionFrame({
  element,
  px,
  handles,
  primary,
  onHandleDown,
}: {
  element: Element;
  px: number;
  /** False on narrow frames and for locked elements: outline only. */
  handles: boolean;
  primary: boolean;
  onHandleDown: HandleDown;
}) {
  const { width: w, height: h } = element;
  const size = 9 / px;
  const textual = element.kind === 'text' || element.kind === 'address';
  const shown = textual ? HANDLES.filter((k) => k === 'e' || k === 'w') : HANDLES;
  const stem = 22 / px;
  const hit = 22 / px;
  return (
    <g transform={matrixCss(boxMatrix(element))} data-selection={element.id}>
      <rect
        width={w}
        height={h}
        fill="none"
        style={{
          ...NON_SCALING,
          stroke: element.locked ? 'var(--color-muted-foreground)' : 'var(--color-cyan)',
          strokeWidth: 1.5,
          strokeDasharray: element.locked ? '4 3' : undefined,
        }}
      />
      {handles && primary ? (
        <g style={{ pointerEvents: 'all' }}>
          <line x1={w / 2} y1={0} x2={w / 2} y2={-stem} style={{ ...NON_SCALING, stroke: 'var(--color-cyan)' }} />
          <circle
            cx={w / 2}
            cy={-stem}
            r={hit / 2}
            fill="transparent"
            data-handle="rotate"
            aria-label="Rotate"
            style={{ cursor: 'grab', touchAction: 'none' }}
            onPointerDown={(e) => onHandleDown(e, element, 'rotate')}
          />
          <circle
            cx={w / 2}
            cy={-stem}
            r={size / 2 + 0.5 / px}
            style={{ ...NON_SCALING, fill: 'var(--color-background)', stroke: 'var(--color-cyan)', strokeWidth: 1.5, pointerEvents: 'none' }}
          />
          {shown.map((k) => {
            const [fx, fy] = handleSpot(k);
            return (
              <g key={k}>
                <rect
                  x={fx * w - hit / 2}
                  y={fy * h - hit / 2}
                  width={hit}
                  height={hit}
                  fill="transparent"
                  data-handle={k}
                  style={{ cursor: handleCursor(k, element.rotation), touchAction: 'none' }}
                  onPointerDown={(e) => onHandleDown(e, element, k)}
                />
                <rect
                  x={fx * w - size / 2}
                  y={fy * h - size / 2}
                  width={size}
                  height={size}
                  rx={size / 5}
                  style={{
                    ...NON_SCALING,
                    fill: 'var(--color-background)',
                    stroke: 'var(--color-cyan)',
                    strokeWidth: 1.5,
                    pointerEvents: 'none',
                  }}
                />
              </g>
            );
          })}
        </g>
      ) : null}
    </g>
  );
}

