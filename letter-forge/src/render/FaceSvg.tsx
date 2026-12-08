// One face of the folded envelope on screen, upright, for the design canvas:
// the pieces of paper seen there (anything printed on them from the sheet
// itself shows through, carried by each piece's fold), then the face's own
// elements. An element shows at full strength where it lands on paper and
// faintly where it hangs over a gap or past the envelope's edge, which is
// where it will not print.
import { useId, useMemo, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { matrixCss, num } from '../art.ts';
import { envelopeFaces, type FaceId } from '../envelope.ts';
import { invert } from '../folds/geometry.ts';
import type { FoldLayout } from '../folds/types.ts';
import type { MetricsProvider } from '../layout.ts';
import type { Element, Letter, Point, SideId } from '../model.ts';
import { ElementSvg, SideSvg } from './SideSvg.tsx';

export interface FaceSvgProps {
  letter: Letter;
  face: FaceId;
  fold: FoldLayout;
  metrics: MetricsProvider | null;
  /** Draw the seams and flap edges. */
  showFolds?: boolean;
  /** Wrap each element (the design canvas adds its pointer handlers and hit areas). */
  renderElement?: (element: Element, rendered: ReactElement) => ReactNode;
  /** Overlays drawn last, in face mm. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const points = (poly: Point[]) => poly.map((q) => `${num(q.x)},${num(q.y)}`).join(' ');

export function FaceSvg({ letter, face, fold, metrics, showFolds, renderElement, children, className, style }: FaceSvgProps) {
  const prefix = 'lfface' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const geometry = envelopeFaces(fold)[face];
  const { width, height } = geometry;
  const { width: W, height: H } = letter.paper;

  // The sheet's own artwork per side (without the envelope's elements, which are drawn here directly).
  const showsInside = geometry.pieces.some((p) => p.side === 'inside');
  const showsOutside = geometry.pieces.some((p) => p.side === 'outside');
  const sheetArt = useMemo(() => {
    const art = (s: SideId) => {
      const shows = s === 'inside' ? showsInside : showsOutside && letter.outside.elements.length > 0;
      if (!shows) return null;
      return (
        <svg key={s} id={`${prefix}-${s}`} width={W} height={H} viewBox={`0 0 ${num(W)} ${num(H)}`}>
          <SideSvg letter={letter} side={s} fold={fold} metrics={metrics} envelope={false} />
        </svg>
      );
    };
    return [art('inside'), art('outside')];
  }, [letter, fold, metrics, prefix, W, H, showsInside, showsOutside]);
  const hasArt = (s: SideId) => sheetArt[s === 'inside' ? 0 : 1] !== null;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${num(width)} ${num(height)}`}
      className={className}
      style={style}
      aria-hidden
      data-side={face}
      data-face={face}
    >
      <defs>
        {sheetArt}
        <clipPath id={`${prefix}-paper`}>
          {geometry.pieces.map((p, i) => (
            <polygon key={i} points={points(p.polygon)} />
          ))}
        </clipPath>
        {geometry.pieces.map((p, i) => (
          <clipPath key={i} id={`${prefix}-piece-${i}`}>
            <polygon points={points(p.polygon)} />
          </clipPath>
        ))}
      </defs>
      {/* The paper, nearest last, with a soft edge so overlapping layers read. */}
      {geometry.outlines.map((poly, i) => (
        <polygon
          key={`shadow-${i}`}
          points={points(poly)}
          fill="#ffffff"
          style={{ filter: 'drop-shadow(0 0.25px 0.5px rgb(0 0 0 / 0.18))' }}
        />
      ))}
      {geometry.pieces.map((p, i) =>
        hasArt(p.side) ? (
          <g key={`art-${i}`} clipPath={`url(#${prefix}-piece-${i})`}>
            <g transform={matrixCss(invert(p.toSheet))}>
              <use href={`#${prefix}-${p.side}`} width={W} height={H} />
            </g>
          </g>
        ) : null,
      )}
      {showFolds
        ? geometry.seams.map((seam, i) => (
            <line
              key={`seam-${i}`}
              x1={seam.a.x}
              y1={seam.a.y}
              x2={seam.b.x}
              y2={seam.b.y}
              style={{
                stroke: 'var(--color-muted-foreground, #8a8580)',
                vectorEffect: 'non-scaling-stroke',
                opacity: 0.55,
              }}
            />
          ))
        : null}
      {letter[face].elements.map((e) => {
        const rendered = (
          <g clipPath={`url(#${prefix}-paper)`}>
            <ElementSvg element={e} assets={letter.assets} metrics={metrics} />
          </g>
        );
        return (
          <g key={e.id}>
            {/* Where it will not print: over a gap or past the envelope's edge. */}
            <g opacity={0.22} style={{ pointerEvents: 'none' }} data-ghost>
              <ElementSvg element={e} assets={letter.assets} metrics={metrics} />
            </g>
            {renderElement ? renderElement(e, rendered) : rendered}
          </g>
        );
      })}
      {children}
    </svg>
  );
}
