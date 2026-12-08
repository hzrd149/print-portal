// One side of the letter as SVG at true paper size (viewBox in mm). It draws
// the display list from scene.ts, the same one the PDF draws, so text comes
// from the layout engine as positioned pieces (never browser wrapping) and
// art, patterns and QR codes are the same paths.
import { useEffect, useId, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { Asset, Element, Letter, Point, SideId } from '../model.ts';
import type { FoldLayout } from '../folds/types.ts';
import { faceCss, faceKey, installFontFaces, letterFaces, loadLetterMetrics, TEXT_CSS } from '../fonts.ts';
import type { MetricsProvider, TextLayout } from '../layout.ts';
import { boxMatrix, matrixCss, num } from '../art.ts';
import { elementContent, sideScene, type Prim } from './scene.ts';

/**
 * The letter's font metrics, loaded (and registered with the DOM) whenever
 * the set of faces it uses changes. Null until the first load finishes.
 */
export function useLetterMetrics(letter: Letter, enabled = true): MetricsProvider | null {
  const [state, setState] = useState<{ key: string; metrics: MetricsProvider } | null>(null);
  const faces = letterFaces(letter);
  const key = faces.map(faceKey).sort().join('|') + '#' + userFontsKey(letter);
  const assets = letter.assets;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // Metrics and DOM faces load together, so text never draws in a fallback font with real metrics.
    Promise.all([loadLetterMetrics(letter), installFontFaces(faces, assets)])
      .then(([metrics]) => live && setState({ key, metrics }))
      .catch((e: unknown) => console.warn('Could not load the letter fonts', e));
    return () => {
      live = false;
    };
    // Reload only when the faces change, not on every edit of the letter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return state?.metrics ?? null;
}

function userFontsKey(letter: Letter): string {
  return Object.values(letter.assets)
    .filter((a) => a.width === 0 && a.height === 0)
    .map((a) => `${a.id}:${a.data.length}`)
    .join(',');
}

/** `data:` URLs per asset, built once (the shell CSP allows `img-src data:`). */
const urls = new WeakMap<Asset, string>();
function assetUrl(asset: Asset): string {
  let url = urls.get(asset);
  if (!url) {
    // Never an SVG document as an <image>: those are drawn as parsed shapes.
    url = asset.mime.startsWith('image/svg') ? '' : `data:${asset.mime};base64,${asset.data}`;
    urls.set(asset, url);
  }
  return url;
}

/** Render display-list primitives. `ids` names clip paths uniquely within the document. */
function renderPrims(prims: Prim[], ids: { prefix: string; n: number }): ReactNode[] {
  return prims.map((p, i) => {
    switch (p.t) {
      case 'group': {
        let clip: ReactNode = null;
        let clipPath: string | undefined;
        if (p.clip) {
          const id = `${ids.prefix}c${ids.n++}`;
          clip = (
            <clipPath id={id}>
              <path d={p.clip.d} clipRule={p.clip.evenOdd ? 'evenodd' : 'nonzero'} />
            </clipPath>
          );
          clipPath = `url(#${id})`;
        }
        const children = renderPrims(p.children, ids);
        // An identity matrix needs no transform attribute.
        const transform = p.matrix.join() === '1,0,0,1,0,0' ? undefined : matrixCss(p.matrix);
        return (
          <g key={i} transform={transform} data-element-id={p.id}>
            {clip}
            {clipPath ? <g clipPath={clipPath}>{children}</g> : children}
          </g>
        );
      }
      case 'path':
        return (
          <path
            key={i}
            d={p.d}
            fill={p.fill ? p.fill.color : 'none'}
            fillOpacity={p.fill && p.fill.opacity < 1 ? p.fill.opacity : undefined}
            fillRule={p.evenOdd ? 'evenodd' : undefined}
            stroke={p.stroke ? p.stroke.color : undefined}
            strokeOpacity={p.stroke && p.stroke.opacity < 1 ? p.stroke.opacity : undefined}
            strokeWidth={p.stroke?.width}
            strokeDasharray={p.stroke?.dash?.length ? p.stroke.dash.join(' ') : undefined}
            strokeLinecap={p.stroke?.cap}
            strokeLinejoin={p.stroke?.join}
            shapeRendering={p.crisp ? 'crispEdges' : undefined}
          />
        );
      case 'text':
        return (
          <text
            key={i}
            x={num(p.x)}
            y={num(p.y)}
            fontFamily={faceCss(p.face)}
            fontSize={num(p.size)}
            fill={p.color}
            fillOpacity={p.opacity < 1 ? p.opacity : undefined}
            style={TEXT_CSS}
          >
            {p.text}
          </text>
        );
      case 'image':
        return (
          <image
            key={i}
            href={assetUrl(p.asset)}
            x={num(p.x)}
            y={num(p.y)}
            width={num(p.width)}
            height={num(p.height)}
            preserveAspectRatio="none"
            opacity={p.opacity < 1 ? p.opacity : undefined}
          />
        );
    }
  });
}

function svgIdPrefix(id: string): string {
  return 'lf' + id.replace(/[^a-zA-Z0-9_-]/g, '');
}

export interface ElementSvgProps {
  element: Element;
  assets: Record<string, Asset>;
  /** Null while fonts load: text elements draw nothing until then. */
  metrics: MetricsProvider | null;
  /** Extra content in the element's own frame (0,0 at its box's top-left), such as selection handles. */
  children?: ReactNode;
}

/** One element in side coordinates, as `<g data-element-id>` with its box transform (rotation about the centre). */
export function ElementSvg({ element, assets, metrics, children }: ElementSvgProps) {
  const prefix = svgIdPrefix(useId());
  const content = renderPrims(elementContent(element, assets, metrics), { prefix, n: 0 });
  return (
    <g data-element-id={element.id} transform={matrixCss(boxMatrix(element))}>
      {content}
      {children}
    </g>
  );
}

export interface SideSvgProps {
  letter: Letter;
  side: SideId;
  /** The fold template's geometry for the letter's paper. */
  fold: FoldLayout;
  /** Loaded metrics; when left out the component loads them itself. */
  metrics?: MetricsProvider | null;
  /** The body's layout, when the caller already computed it (inside only). */
  body?: TextLayout;
  /** Element ids to outline (screen only). */
  highlight?: string[];
  /** Outline the body's text regions (inside only, screen only). */
  showRegions?: boolean;
  /** Draw the fold creases (screen only). */
  showFolds?: boolean;
  /** Include what the envelope's faces print on this side (default true). */
  envelope?: boolean;
  /**
   * Wrap each element (the design canvas adds handles and pointer handlers).
   * Gets the element and its rendered `<ElementSvg>`.
   */
  renderElement?: (element: Element, rendered: ReactElement) => ReactNode;
  /** Overlays drawn last, in side mm coordinates. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Accessible name; the SVG is decorative without it. */
  title?: string;
  /** Set the SVG's own size in mm (the print view), instead of filling its container. */
  physicalSize?: boolean;
}

/** Fold creases are given as seen on the inside; on the outside they mirror across the flip edge. */
export function foldPointOnSide(p: Point, side: SideId, fold: FoldLayout): Point {
  if (side === 'inside') return p;
  return fold.flip === 'long-edge' ? { x: fold.paper.width - p.x, y: p.y } : { x: p.x, y: fold.paper.height - p.y };
}

const OUTLINE: CSSProperties = {
  stroke: 'var(--color-cyan, #0891b2)',
  fill: 'none',
  vectorEffect: 'non-scaling-stroke',
};

export function SideSvg(props: SideSvgProps) {
  const {
    letter,
    side,
    fold,
    highlight,
    showRegions,
    showFolds,
    renderElement,
    children,
    className,
    style,
    title,
    physicalSize,
  } = props;
  const own = useLetterMetrics(letter, props.metrics === undefined);
  const metrics = props.metrics === undefined ? own : props.metrics;
  const prefix = svgIdPrefix(useId());
  const { width, height } = letter.paper;
  // The body comes from the scene; elements are rendered one by one so the
  // canvas can wrap them. The body stays on top, as in the PDF. The paper is
  // drawn white on screen and never printed.
  const body = sideScene(letter, fold, side, metrics, {
    body: props.body,
    elements: false,
    envelope: props.envelope,
  });
  const elements = letter[side].elements.map((e) => {
    const rendered = <ElementSvg key={e.id} element={e} assets={letter.assets} metrics={metrics} />;
    return renderElement ? <g key={e.id}>{renderElement(e, rendered)}</g> : rendered;
  });
  const marked = new Set(highlight ?? []);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${num(width)} ${num(height)}`}
      width={physicalSize ? `${num(width)}mm` : undefined}
      height={physicalSize ? `${num(height)}mm` : undefined}
      className={className}
      style={style}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      data-side={side}
    >
      <rect width={width} height={height} fill="#ffffff" data-paper />
      {elements}
      {renderPrims(body, { prefix: prefix + 't', n: 0 })}
      {showRegions && side === 'inside'
        ? fold.textRegions.map((r) => (
            <rect
              key={r.id}
              x={0}
              y={0}
              width={r.width}
              height={r.height}
              transform={matrixCss(boxMatrix(r))}
              style={{ ...OUTLINE, strokeDasharray: '2 2', opacity: 0.6 }}
            />
          ))
        : null}
      {showFolds
        ? fold.folds.map((f) => {
            const a = foldPointOnSide(f.a, side, fold);
            const b = foldPointOnSide(f.b, side, fold);
            // Seen from the outside a valley fold is a mountain.
            const valley = (f.kind === 'valley') === (side === 'inside');
            return (
              <line
                key={f.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                style={{
                  stroke: 'var(--color-muted-foreground, #8a8580)',
                  vectorEffect: 'non-scaling-stroke',
                  strokeDasharray: valley ? '6 4' : '6 3 1 3',
                  opacity: 0.7,
                }}
              />
            );
          })
        : null}
      {letter[side].elements
        .filter((e) => marked.has(e.id))
        .map((e) => (
          <rect
            key={e.id}
            x={0}
            y={0}
            width={e.width}
            height={e.height}
            transform={matrixCss(boxMatrix(e))}
            style={{ ...OUTLINE, strokeDasharray: '3 2' }}
          />
        ))}
      {children}
    </svg>
  );
}
