// Mounts the three.js print station in a full-screen canvas and hands the
// page a small controller for entering and leaving VR. three.js and the scene
// load here, on demand, so they stay out of every other chunk.
import { useEffect, useEffectEvent, useRef } from 'react';
import type { Audio as Synth } from './audio';
import type { VrBridge } from './bridge';

export interface StationControl {
  /** Request the immersive session; call it straight from a click. */
  enterVR(): Promise<void>;
  exitVR(): Promise<void>;
  inVR(): boolean;
  look(dx: number, dy: number): void;
}

export interface VrStationProps {
  bridge: VrBridge;
  audio: Synth;
  /** The signed-in user's display name, for the HUD. */
  name: string;
  vrAvailable: boolean;
  onReady(control: StationControl): void;
  onError(error: unknown): void;
  onExit(): void;
  onPickFiles(): void;
  /** Called when the headset session ends. */
  onVrEnd(): void;
  /** Called when the VR button in the scene is pressed. */
  onToggleVR(): void;
}

export function VrStation({
  bridge,
  audio,
  name,
  vrAvailable,
  onReady,
  onError,
  onExit,
  onPickFiles,
  onVrEnd,
  onToggleVR,
}: VrStationProps) {
  const container = useRef<HTMLDivElement>(null);
  const live = useRef({ name, vrAvailable });
  useEffect(() => {
    live.current = { name, vrAvailable };
  });
  const ready = useEffectEvent(onReady);
  const failed = useEffectEvent(onError);
  const exit = useEffectEvent(onExit);
  const pick = useEffectEvent(onPickFiles);
  const ended = useEffectEvent(onVrEnd);
  const toggle = useEffectEvent(onToggleVR);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let cleanup = () => {};
    void (async () => {
      try {
        // The holo panels draw text on canvases, so the fonts must be there first.
        await Promise.all([
          document.fonts?.load("700 20px 'Orbitron'"),
          document.fonts?.load("900 20px 'Orbitron'"),
          document.fonts?.load("20px 'Share Tech Mono'"),
        ]);
        const [{ createWorld }, { buildStation }] = await Promise.all([
          import('./scene/world'),
          import('./scene/station'),
        ]);
        if (cancelled) return;
        const world = createWorld(element);
        const station = buildStation(world, bridge, {
          audio,
          profile: { name: () => live.current.name },
          pickFiles: () => pick(),
          exit: () => exit(),
          inVR: () => world.renderer.xr.isPresenting,
          vrAvailable: () => live.current.vrAvailable,
          toggleVR: () => toggle(),
        });
        const onEnd = () => ended();
        world.renderer.xr.addEventListener('sessionend', onEnd);
        cleanup = () => {
          world.renderer.xr.removeEventListener('sessionend', onEnd);
          station.dispose();
          world.dispose();
        };
        ready({
          enterVR: async () => {
            await world.enterVR();
          },
          exitVR: async () => {
            await world.exitVR();
          },
          inVR: () => world.renderer.xr.isPresenting,
          look: (dx, dy) => world.look(dx, dy),
        });
      } catch (e) {
        if (!cancelled) failed(e);
      }
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [bridge, audio]);

  return <div ref={container} className="vr-world" data-testid="vr-world" />;
}
