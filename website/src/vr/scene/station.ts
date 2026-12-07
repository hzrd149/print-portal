// The print station: builds every object around the player and keeps them in
// step with the bridge, turning drops and presses into bridge actions and
// bridge cues into sound, light and glitches.
import { Quaternion } from 'three';
import type { Audio } from '../audio';
import type { VrBridge } from '../bridge';
import { Conveyor } from './conveyor';
import { Input } from './input';
import type { Panel } from './panel';
import { hudPanel, jobPanel, optionsPanel, type HudActions } from './panels';
import { PrinterMachine } from './printer';
import { Shredder } from './shredder';
import { NEON, statusColor } from './theme';
import { DocTray } from './tray';
import type { World } from './world';

export interface StationOptions extends Omit<HudActions, 'toggleAudio' | 'audioOn'> {
  profile: { name(): string };
  audio: Audio;
  pickFiles(): void;
}

export function buildStation(world: World, bridge: VrBridge, options: StationOptions) {
  const { scene, renderer, camera, rig } = world;
  const audio = options.audio;
  const input = new Input(renderer, camera, rig, (cue) => audio.play(cue));
  input.onLook = (dx, dy) => world.look(dx, dy);
  input.onTurn = (radians) => world.turn(radians);

  const printer = new PrinterMachine({
    print: () => bridge.print(),
    stepPrinter: (dir) => bridge.stepPrinter(dir),
  });
  scene.add(printer.group);
  input.add(printer.screen);
  input.add(printer.button);
  input.addZone(printer.zone);
  const slotRotation = new Quaternion().setFromRotationMatrix(printer.group.matrixWorld);

  const shredder = new Shredder(scene);
  input.addZone(shredder.zone);

  const tray = new DocTray(scene, input, {
    pickFiles: options.pickFiles,
    drop(id, zone, moved) {
      if (zone === 'printer') {
        audio.play('load');
        bridge.load(id);
      } else if (zone === 'shredder') {
        shredder.shred(NEON.cyan);
        audio.play('shred');
        world.environment.pulse();
        bridge.shredDoc(id);
      } else if (!moved) {
        audio.play('load');
        bridge.load(bridge.loaded === id ? '' : id);
      } else if (bridge.loaded === id) bridge.load('');
      sync();
    },
  });

  const conveyor = new Conveyor(scene, input, {
    select: (id) => bridge.selectJob(id),
    drop(id, zone, moved) {
      if (zone === 'shredder') {
        const job = bridge.jobs.find((j) => j.id === id);
        shredder.shred(statusColor(job?.status ?? ''));
        audio.play('shred');
        world.environment.pulse();
        void bridge.shredJob(id);
      } else if (!moved) bridge.selectJob(id);
      sync();
    },
  });

  const panels: Panel[] = [
    optionsPanel(bridge),
    hudPanel(bridge, options.profile, {
      ...options,
      toggleAudio: () => audio.setMuted(!audio.muted),
      audioOn: () => !audio.muted,
    }),
    jobPanel(bridge),
  ];
  for (const panel of panels) {
    scene.add(panel.mesh);
    input.add(panel);
  }
  const [, hud] = panels;

  let wasBusy = false;
  let loadedThumb: HTMLCanvasElement | undefined;
  function sync() {
    const loaded = bridge.loadedDoc;
    if (loaded) loadedThumb = loaded.thumb;
    printer.set({
      printer: bridge.printer,
      printers: bridge.printers.length,
      busy: bridge.busy,
      loaded: loaded?.name ?? '',
      problem: bridge.problem,
      message: bridge.message,
    });
    if (bridge.busy && !wasBusy) audio.play('print');
    wasBusy = !!bridge.busy;
    tray.sync(bridge.docs, bridge.loaded, (doc) => doc.problem, printer.slot, slotRotation);
    conveyor.sync(bridge.visibleJobs, bridge.selectedJob);
    for (const panel of panels) panel.invalidate();
  }

  const offChange = bridge.onChange(sync);
  const offCue = bridge.onCue((cue) => {
    switch (cue.type) {
      case 'printed':
        printer.printed(loadedThumb);
        audio.play('success');
        world.environment.pulse();
        break;
      case 'failed':
        printer.failed();
        hud.glitch(1);
        audio.play('error');
        break;
      case 'cancelled':
        hud.glitch(0.5);
        break;
      case 'job-changed':
        audio.play(
          cue.job.status === 'completed'
            ? 'success'
            : ['failed', 'rejected'].includes(cue.job.status)
              ? 'error'
              : 'click',
        );
        if (cue.job.status === 'completed') world.environment.pulse();
        break;
      case 'shredded-doc':
        break;
    }
  });
  sync();

  const offFrame = world.onFrame((time, dt) => {
    input.update(performance.now(), dt);
    printer.update(time, dt);
    tray.update(time, dt);
    conveyor.update(time, dt);
    shredder.update(time, dt);
    for (const panel of panels) panel.update(time, dt);
  });

  return {
    sync,
    dispose() {
      offChange();
      offCue();
      offFrame();
    },
  };
}
