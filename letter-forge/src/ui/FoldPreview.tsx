// The animated fold preview, which doubles as the folding instructions. Each
// panel face is the matching side's artwork (the inside for inside faces, the
// outside for outside faces) clipped to the panel and moved by the frame's
// matrix from fold-anim.ts, drawn back to front. Play, pause, scrub or step;
// it loops gently, and with reduced motion it does not play by itself and
// steps jump straight to the folded state.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { matrixCss, num } from '../art.ts';
import { foldFrame, frameBounds } from '../fold-anim.ts';
import { layoutFor } from '../folds/index.ts';
import type { FoldLayout } from '../folds/types.ts';
import type { Letter, SideId } from '../model.ts';
import { SideSvg, useLetterMetrics } from '../render/SideSvg.tsx';

/** Seconds per fold step, and the pauses at the flat sheet and the finished envelope. */
const STEP_SECONDS = 1.6;
const HOLD_START = 0.8;
const HOLD_END = 2;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export function FoldPreview({ letter, fold, className }: { letter: Letter; fold?: FoldLayout; className?: string }) {
  const layout = fold ?? layoutFor(letter);
  const steps = layout.steps;
  const n = steps.length;
  const [reduced] = useState(prefersReducedMotion);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const metrics = useLetterMetrics(letter);
  const prefix = 'fp' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { width: W, height: H } = letter.paper;

  // The clock: advance t, hold at both ends, loop.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let hold = tRef.current <= 0 ? HOLD_START : 0;
    const raf$ = window.requestAnimationFrame ?? ((cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16));
    const cancel$ = window.cancelAnimationFrame ?? window.clearTimeout;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (hold > 0) hold -= dt;
      else {
        let next = tRef.current + dt / STEP_SECONDS;
        if (tRef.current >= n) {
          next = 0;
          hold = HOLD_START;
        } else if (next >= n) {
          next = n;
          hold = HOLD_END;
        }
        tRef.current = next;
        setT(next);
      }
      raf = raf$(tick);
    };
    raf = raf$(tick);
    return () => cancel$(raf);
  }, [playing, n]);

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

  const frames = foldFrame(layout, t);
  const view = frameBounds(layout, t);
  const pad = Math.max(view.width, view.height) * 0.06;
  const panels = new Map(layout.panels.map((p) => [p.id, p]));

  const index = t <= 0 ? -1 : Math.min(n - 1, Math.ceil(t) - 1);
  const caption = index < 0 ? 'The printed sheet, inside up. Ready to fold.' : steps[index].instruction;
  const go = (k: number) => {
    setPlaying(false);
    setT(Math.max(0, Math.min(n, k)));
  };

  return (
    <div className={cn('flex h-full min-h-0 flex-col gap-2', className)} data-fold-preview>
      <svg
        viewBox={`${num(view.x - pad)} ${num(view.y - pad)} ${num(view.width + 2 * pad)} ${num(view.height + 2 * pad)}`}
        className="min-h-0 w-full flex-1"
        role="img"
        aria-label={`Folding, step ${Math.max(0, index + 1)} of ${n}`}
      >
        <defs>
          {art}
          {layout.panels.map((p) => (
            <clipPath key={p.id} id={`${prefix}-clip-${p.id}`}>
              <polygon points={p.polygon.map((q) => `${num(q.x)},${num(q.y)}`).join(' ')} />
            </clipPath>
          ))}
        </defs>
        {frames
          .filter((f) => f.visible)
          .map((f) => {
            const panel = panels.get(f.panel);
            if (!panel) return null;
            const points = panel.polygon.map((q) => `${num(q.x)},${num(q.y)}`).join(' ');
            return (
              <g key={`${f.side}:${f.panel}`} transform={matrixCss(f.matrix)} data-face={f.side} data-panel={f.panel}>
                <use
                  href={`#${prefix}-${f.side}`}
                  width={W}
                  height={H}
                  clipPath={`url(#${prefix}-clip-${f.panel})`}
                />
                <polygon
                  points={points}
                  fill="none"
                  style={{
                    stroke: 'var(--color-foreground)',
                    strokeOpacity: 0.14,
                    strokeWidth: 0.6,
                    vectorEffect: 'non-scaling-stroke',
                  }}
                />
              </g>
            );
          })}
      </svg>
      <div className="grid shrink-0 gap-1">
        <p className="m-0 min-h-[2lh] text-sm" aria-live="polite" data-select="text">
          <span className="font-medium text-muted-foreground">{index < 0 ? 'Start' : `Step ${index + 1} of ${n}`}: </span>
          {caption}
        </p>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous step" title="Previous step" onClick={() => go(Math.ceil(t) - 1)} disabled={t <= 0}>
            <SkipBackIcon aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (!playing && t >= n) setT(0);
              setPlaying(!playing);
            }}
          >
            {playing ? <PauseIcon aria-hidden /> : <PlayIcon aria-hidden />}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next step" title="Next step" onClick={() => go(Math.floor(t) + 1)} disabled={t >= n}>
            <SkipForwardIcon aria-hidden />
          </Button>
          <input
            type="range"
            aria-label="Fold progress"
            min={0}
            max={n}
            step={0.01}
            value={t}
            onChange={(e) => go(Number(e.target.value))}
            className="h-8 min-w-0 flex-1 accent-primary"
          />
        </div>
        <ol className="m-0 hidden max-h-40 list-decimal overflow-y-auto pl-6 text-xs text-muted-foreground [@media(min-height:520px)]:block">
          {steps.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => go(i + 1)}
                aria-current={i === index ? 'step' : undefined}
                className="block cursor-pointer text-left hover:text-foreground aria-[current=step]:font-medium aria-[current=step]:text-foreground"
              >
                {s.instruction}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
