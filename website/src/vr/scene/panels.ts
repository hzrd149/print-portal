// The holo control panels: print settings (with a keypad for page ranges),
// the overhead HUD (who, the status ticker, audio, VR and exit buttons)
// and the selected job's details.
import { Panel, type Painter } from './panel';
import { NEON, TONE_COLORS, place, statusColor } from './theme';
import { optionRows, typePages } from '@/lib/print/option-rows';
import { isTerminal } from '@print-portal/client/jobs';
import { jobOptionsText } from '@/components/jobs/job-text';
import type { VrBridge } from '../bridge';
import { ago } from './conveyor';

export function optionsPanel(bridge: VrBridge) {
  let keypad = false;
  let pages = '';
  const panel = new Panel({
    width: 720,
    height: 900,
    worldWidth: 0.52,
    color: NEON.violet,
    draw: (p) => (keypad ? drawKeypad(p) : drawRows(p)),
  });
  place(panel.mesh, -58, 1.02, 1.32);
  panel.mesh.rotateX(-0.12);

  function drawRows(p: Painter) {
    p.text('PRINT SETTINGS', 36, 52, { size: 32, font: 'display', color: NEON.violet });
    const rows = optionRows(bridge.caps, bridge.options);
    if (!bridge.printer) {
      p.paragraph('No printer queue is granted to this account.', 36, 120, 640, { size: 26, color: NEON.dim });
      return;
    }
    if (!rows.length) {
      p.paragraph(`${bridge.printer} offers no adjustable settings; the queue defaults apply.`, 36, 120, 640, {
        size: 26,
        color: NEON.dim,
      });
      return;
    }
    const top = 100;
    const h = Math.min(92, (p.height - top - 30) / rows.length);
    rows.forEach((row, i) => {
      const y = top + i * h;
      p.text(row.label.toUpperCase(), 36, y + h / 2, { size: 22, color: NEON.dim, font: 'display', max: 150 });
      if (row.step) {
        p.button(`${row.key}-`, 200, y + 10, 72, h - 20, '◀', () => bridge.setOptions(row.step!(-1)), {
          color: NEON.violet,
        });
        p.text(row.value, 446, y + h / 2, { size: 26, align: 'center', color: NEON.text, max: 300 });
        p.button(`${row.key}+`, 612, y + 10, 72, h - 20, '▶', () => bridge.setOptions(row.step!(1)), {
          color: NEON.violet,
        });
      } else {
        p.button(
          `${row.key}`,
          200,
          y + 10,
          484,
          h - 20,
          row.value,
          () => {
            pages = bridge.options.pages ?? '';
            keypad = true;
          },
          { color: NEON.violet, size: 26 },
        );
      }
    });
  }

  function drawKeypad(p: Painter) {
    p.text('PAGES', 36, 52, { size: 32, font: 'display', color: NEON.violet });
    p.frame(36, 90, 648, 90, NEON.cyan, 'rgba(0,240,255,0.06)');
    p.text(pages || 'all pages', 60, 136, { size: 40, color: pages ? NEON.text : NEON.dim, max: 600 });
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '0', ',', 'clear', 'back'];
    const cols = 3;
    keys.forEach((key, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const label = key === 'back' ? '⌫' : key === 'clear' ? 'CLR' : key;
      p.button(`k${key}`, 36 + col * 220, 210 + row * 104, 200, 88, label, () => (pages = typePages(pages, key)), {
        color: NEON.cyan,
        size: 36,
      });
    });
    p.button('cancel', 36 + 220 * 2 - 220, 210 + 4 * 104, 200, 88, 'CANCEL', () => (keypad = false), {
      color: NEON.red,
      size: 24,
    });
    p.button(
      'ok',
      36 + 220 * 2,
      210 + 4 * 104,
      200,
      88,
      'SET',
      () => {
        const options = { ...bridge.options };
        if (pages.trim()) options.pages = pages;
        else delete options.pages;
        keypad = false;
        bridge.setOptions(options);
      },
      { color: NEON.green, size: 28 },
    );
  }

  return panel;
}

export interface HudActions {
  toggleAudio(): void;
  audioOn(): boolean;
  inVR(): boolean;
  toggleVR(): void;
  vrAvailable(): boolean;
  /** Leave the station for the 2D screen. */
  exit(): void;
}

export function hudPanel(bridge: VrBridge, profile: { name(): string }, actions: HudActions) {
  const panel = new Panel({
    width: 1600,
    height: 230,
    worldWidth: 1.3,
    color: NEON.cyan,
    draw: (p, time) => {
      const account = bridge.account;
      const role = account?.owner ? 'OWNER' : account?.admin ? 'ADMIN' : 'OPERATOR';
      p.text(profile.name(), 40, 62, { size: 34, font: 'display', color: NEON.pink, max: 400 });
      p.text(account ? `${role} · ${account.daily_jobs} jobs/day` : 'OFFLINE', 40, 112, {
        size: 24,
        color: NEON.dim,
        max: 400,
      });
      p.text(
        `${bridge.docs.length} staged · ${bridge.visibleJobs.filter((j) => !isTerminal(j)).length} active`,
        40,
        160,
        {
          size: 24,
          color: NEON.dim,
          max: 400,
        },
      );
      const tone = TONE_COLORS[bridge.message.tone];
      p.frame(470, 30, 640, 170, tone, 'rgba(255,255,255,0.03)');
      const cursor = Math.floor(time * 2) % 2 ? '_' : ' ';
      p.text('> SYSTEM', 494, 66, { size: 22, color: NEON.dim, font: 'display' });
      p.paragraph(`${bridge.message.text}${cursor}`, 494, 112, 596, { size: 30, color: tone, lines: 2 });
      const bx = 1140;
      p.button('audio', bx, 30, 200, 76, actions.audioOn() ? '♪ ON' : '♪ OFF', actions.toggleAudio, {
        color: NEON.violet,
      });
      p.button('exit', bx + 220, 30, 200, 76, 'EXIT', actions.exit, { color: NEON.cyan, size: 24 });
      p.button('vr', bx, 124, 420, 76, actions.inVR() ? 'EXIT VR' : 'ENTER VR', actions.toggleVR, {
        color: NEON.pink,
        disabled: !actions.vrAvailable(),
      });
    },
  });
  panel.animated = true;
  place(panel.mesh, 0, 1.75, 2.02);
  panel.mesh.rotateX(0.32);
  return panel;
}

export function jobPanel(bridge: VrBridge) {
  const panel = new Panel({
    width: 760,
    height: 420,
    worldWidth: 0.5,
    color: NEON.pink,
    draw: (p) => {
      const job = bridge.jobs.find((j) => j.id === bridge.selectedJob);
      if (!job) {
        p.text('JOB QUEUE', 36, 52, { size: 30, font: 'display', color: NEON.pink });
        const active = bridge.visibleJobs.filter((j) => !isTerminal(j)).length;
        p.paragraph(
          bridge.visibleJobs.length
            ? `${bridge.visibleJobs.length} jobs on the conveyor, ${active} still running. Point at a card to inspect it; throw it in the shredder to cancel or archive it.`
            : 'No jobs yet. Printed documents ride the conveyor here.',
          36,
          120,
          690,
          { size: 26, color: NEON.dim, lines: 6 },
        );
        p.button('refresh', 36, 330, 260, 64, 'REFRESH', () => void bridge.refreshJobs(), {
          color: NEON.cyan,
          size: 24,
        });
        return;
      }
      const color = statusColor(job.status);
      p.text(job.status.toUpperCase(), 36, 52, { size: 34, font: 'display', color, max: 480 });
      p.text(ago(job.created), 724, 52, { size: 24, color: NEON.dim, align: 'right' });
      p.text(`${job.printer} · #${job.id.slice(0, 13)}`, 36, 104, { size: 24, color: NEON.text, max: 690 });
      const opts = jobOptionsText(job);
      let y = 148;
      if (opts) y = p.paragraph(opts, 36, y, 690, { size: 24, color: NEON.cyan, lines: 2 }) + 8;
      if (job.reason) p.paragraph(job.reason, 36, y, 690, { size: 24, color, lines: 3 });
      p.button('refresh', 36, 330, 200, 64, 'REFRESH', () => void bridge.refreshJobs(), {
        color: NEON.cyan,
        size: 22,
      });
      p.button('close', 256, 330, 200, 64, 'CLOSE', () => bridge.selectJob(job.id), { color: NEON.violet, size: 22 });
      p.button('cancel', 476, 330, 248, 64, 'CANCEL JOB', () => void bridge.cancel(job.id), {
        color: NEON.red,
        size: 22,
        disabled: isTerminal(job),
      });
    },
  });
  place(panel.mesh, 44, 1.3, 1.42);
  panel.mesh.rotateX(-0.1);
  return panel;
}
