// The fold view, which doubles as the folding instructions: a 3D model of the
// printed sheet that folds one step at a time with Back and Next, and that
// can be turned round by dragging (or the arrow keys) to see how each fold
// goes. Each panel face is a CSS 3D plane showing its side's artwork (the
// inside for inside faces, the outside for outside faces) clipped to the
// panel and placed by fold-3d.ts; the browser sorts the planes and hides the
// faces turned away. With reduced motion, steps jump instead of animating.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, RotateCcwIcon, Repeat2Icon, RefreshCwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { num } from '../art.ts';
import { foldScene, matrix3dCss, mul, scale, sceneSphere, translate, type Vec3 } from '../fold-3d.ts';
import { bounds } from '../folds/geometry.ts';
import { layoutFor } from '../folds/index.ts';
import type { FoldLayout } from '../folds/types.ts';
import type { Letter, SideId } from '../model.ts';
import { SideSvg, useLetterMetrics } from '../render/SideSvg.tsx';
import { TipButton } from './TipButton.tsx';

/** Seconds per fold step; a jump across several steps is capped. */
const STEP_SECONDS = 1.2;
const MAX_SECONDS = 2.4;
/** The starting view: tilted back like a sheet on a desk, turned a little. */
const DEFAULT_VIEW = { yaw: -16, pitch: 32 };
/** Degrees per pixel dragged, and per arrow key press. */
const DRAG = 0.45;
const KEY_TURN = 15;
/** Light from the viewer's upper left. */
const LIGHT = norm({ x: -0.35, y: -0.5, z: 1 });

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** A world direction as seen through the view's `rotateX(pitch) rotateY(yaw)`. */
function toView(v: Vec3, yaw: number, pitch: number): Vec3 {
  const y = (yaw * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  const a = { x: v.x * Math.cos(y) + v.z * Math.sin(y), y: v.y, z: -v.x * Math.sin(y) + v.z * Math.cos(y) };
  return { x: a.x, y: a.y * Math.cos(p) - a.z * Math.sin(p), z: a.y * Math.sin(p) + a.z * Math.cos(p) };
}

/** Animation frames, with a timer fallback for environments without them. */
const frame = (cb: FrameRequestCallback): number =>
  window.requestAnimationFrame ? window.requestAnimationFrame(cb) : window.setTimeout(() => cb(performance.now()), 16);
const cancelFrame = (id: number) => (window.cancelAnimationFrame ? window.cancelAnimationFrame(id) : window.clearTimeout(id));

export function FoldPreview({ letter, fold, className }: { letter: Letter; fold?: FoldLayout; className?: string }) {
  const layout = fold ?? layoutFor(letter);
  const steps = layout.steps;
  const n = steps.length;
  const [reduced] = useState(prefersReducedMotion);
  const metrics = useLetterMetrics(letter);
  const prefix = 'fp' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { width: W, height: H } = letter.paper;

  // The step shown (0 is the flat sheet) and the fold progress drawn, which eases towards it.
  const [step, setStep] = useState(0);
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const anim = useRef(0);
  const show = (value: number) => {
    tRef.current = value;
    setT(value);
  };
  useEffect(() => () => cancelFrame(anim.current), []);

  /** Go to `target`, folding there from `from` (default: wherever the paper is now). */
  const go = (target: number, from?: number) => {
    const to = Math.max(0, Math.min(n, target));
    setStep(to);
    cancelFrame(anim.current);
    if (reduced) {
      show(to);
      return;
    }
    const start = from ?? tRef.current;
    show(start);
    const seconds = Math.min(MAX_SECONDS, Math.abs(to - start) * STEP_SECONDS);
    if (seconds <= 0) return;
    const began = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - began) / 1000 / seconds);
      const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      show(start + (to - start) * eased);
      if (k < 1) anim.current = frame(tick);
    };
    anim.current = frame(tick);
  };
  /** Show one step being folded: from the step before it, unless it is the next one anyway. */
  const fold1 = (target: number) => go(target, Math.abs(target - tRef.current) > 1 ? target - 1 : undefined);

  // The view: drag or arrow keys to turn it.
  const [view, setView] = useState(DEFAULT_VIEW);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ...view };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setView({ yaw: d.yaw + (e.clientX - d.x) * DRAG, pitch: d.pitch - (e.clientY - d.y) * DRAG });
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const turn: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_TURN, 0],
      ArrowRight: [KEY_TURN, 0],
      ArrowUp: [0, KEY_TURN],
      ArrowDown: [0, -KEY_TURN],
    };
    if (turn[e.key]) {
      e.preventDefault();
      setView((v) => ({ yaw: v.yaw + turn[e.key][0], pitch: v.pitch + turn[e.key][1] }));
    } else if (e.key === 'Home' || e.key === '0') {
      e.preventDefault();
      setView(DEFAULT_VIEW);
    }
  };

  // The stage's size, to fit the paper.
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: 420 });
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize({ width: r.width, height: r.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Each side's artwork once, reused by every face of that side.
  const art = useMemo(() => {
    const side = (s: SideId) => (
      <svg id={`${prefix}-${s}`} width={W} height={H} viewBox={`0 0 ${num(W)} ${num(H)}`}>
        <SideSvg letter={letter} side={s} fold={layout} metrics={metrics} />
      </svg>
    );
    return (
      <>
        {side('inside')}
        {side('outside')}
      </>
    );
  }, [letter, layout, metrics, prefix, W, H]);

  const boxes = useMemo(() => new Map(layout.panels.map((p) => [p.id, { polygon: p.polygon, box: bounds(p.polygon) }])), [layout]);
  const faces = foldScene(layout, t);
  const { center, radius } = sceneSphere(layout, t);
  // Pixels per millimetre: the paper's bounding sphere fills most of the smaller side.
  const k = (0.44 * Math.min(size.width, size.height)) / Math.max(1, radius);
  const place = mul(scale(k), translate(-center.x, -center.y, -center.z));

  const caption = step === 0 ? 'The printed sheet, inside up. Ready to fold.' : steps[step - 1].instruction;
  const label = step === 0 ? 'Start' : `Step ${step} of ${n}`;

  return (
    <div className={cn('@container/fold flex h-full min-h-0 flex-col gap-2', className)} data-fold-preview>
      <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
        <defs>{art}</defs>
      </svg>
      <div className="flex min-h-0 flex-1 flex-col gap-2 @3xl/fold:flex-row">
        <div
          ref={stage}
          role="img"
          tabIndex={0}
          aria-label={`${label}, folded paper in 3D. Drag or use the arrow keys to turn it.`}
          aria-roledescription="3D view"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onDoubleClick={() => setView(DEFAULT_VIEW)}
          className="relative min-h-40 flex-1 cursor-grab touch-none overflow-hidden rounded-lg outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
          style={{ perspective: `${Math.round(3 * Math.max(size.width, size.height))}px` }}
        >
          <div
            className="absolute top-1/2 left-1/2"
            style={{ transformStyle: 'preserve-3d', transform: `rotateX(${num(view.pitch)}deg) rotateY(${num(view.yaw)}deg)` }}
          >
            {faces.map((f) => {
              const panel = boxes.get(f.panel);
              if (!panel) return null;
              const { box, polygon } = panel;
              const m = mul(place, mul(f.matrix, mul(translate(box.x, box.y, 0), scale(1 / k))));
              const clip = polygon.map((q) => `${num((q.x - box.x) * k)}px ${num((q.y - box.y) * k)}px`).join(', ');
              const seen = toView(f.normal, view.yaw, view.pitch);
              const lit = Math.max(0, seen.x * LIGHT.x + seen.y * LIGHT.y + seen.z * LIGHT.z);
              return (
                <div
                  key={`${f.side}:${f.panel}`}
                  data-face={f.side}
                  data-panel={f.panel}
                  className="absolute top-0 left-0 overflow-hidden"
                  style={{
                    width: box.width * k,
                    height: box.height * k,
                    transformOrigin: '0 0',
                    transform: matrix3dCss(m),
                    clipPath: `polygon(${clip})`,
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    background: '#ffffff',
                  }}
                >
                  <svg
                    className="absolute"
                    style={{ left: -box.x * k, top: -box.y * k }}
                    width={W * k}
                    height={H * k}
                    viewBox={`0 0 ${num(W)} ${num(H)}`}
                    aria-hidden
                  >
                    <use href={`#${prefix}-${f.side}`} width={W} height={H} />
                    <polygon
                      points={polygon.map((q) => `${num(q.x)},${num(q.y)}`).join(' ')}
                      fill="none"
                      stroke="#000"
                      strokeOpacity={0.3}
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <div className="absolute inset-0 bg-black" style={{ opacity: 0.4 * (1 - lit) }} />
                </div>
              );
            })}
          </div>
          <div className="absolute top-1 right-1 flex gap-0.5">
            <TipButton
              tip="Turn the paper over"
              variant="ghost"
              size="icon-sm"
              onClick={() => setView((v) => ({ ...v, yaw: v.yaw + 180 }))}
            >
              <Repeat2Icon aria-hidden />
            </TipButton>
            <TipButton tip="Reset the view" variant="ghost" size="icon-sm" onClick={() => setView(DEFAULT_VIEW)}>
              <RefreshCwIcon aria-hidden />
            </TipButton>
          </div>
          <p className="pointer-events-none absolute bottom-1 left-2 m-0 text-xs text-muted-foreground">
            Drag to turn it round
          </p>
        </div>

        <div className="grid shrink-0 content-start gap-2 @3xl/fold:w-72">
          <p className="m-0 min-h-[3lh] text-sm" aria-live="polite" data-select="text">
            <span className="font-medium text-muted-foreground">{label}: </span>
            {caption}
          </p>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => go(step - 1)} disabled={step <= 0} aria-label="Previous step">
              <ChevronLeftIcon aria-hidden />
              Back
            </Button>
            <TipButton tip="Replay this step" variant="ghost" size="icon-sm" onClick={() => go(step, step - 1)} disabled={step <= 0}>
              <RotateCcwIcon aria-hidden />
            </TipButton>
            <div className="flex-1" />
            {step < n ? (
              <Button size="sm" onClick={() => go(step + 1)} aria-label="Next step">
                Next
                <ChevronRightIcon aria-hidden />
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => go(0)}>
                Start over
              </Button>
            )}
          </div>
          <div className="flex gap-0.5" aria-hidden>
            {Array.from({ length: n }, (_, i) => (
              <span key={i} className={cn('h-1 flex-1 rounded-full bg-foreground/12', i < step && 'bg-primary')} />
            ))}
          </div>
          <ol className="m-0 hidden max-h-52 list-decimal overflow-y-auto pl-6 text-xs text-muted-foreground [@media(min-height:520px)]:block @3xl/fold:max-h-none">
            {steps.map((s, i) => (
              <li key={i} className="py-0.5">
                <button
                  type="button"
                  onClick={() => fold1(i + 1)}
                  aria-current={i + 1 === step ? 'step' : undefined}
                  className="block cursor-pointer text-left hover:text-foreground aria-[current=step]:font-medium aria-[current=step]:text-foreground"
                >
                  {s.instruction}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
