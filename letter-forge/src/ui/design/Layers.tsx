// The layers list: the side's elements, front first. Click selects (shift
// adds), the lock toggles, and a warning marks anything in the no-print zone.
import {
  CircleAlertIcon,
  ImageIcon,
  LockIcon,
  LockOpenIcon,
  MailIcon,
  QrCodeIcon,
  ShapesIcon,
  SparklesIcon,
  StampIcon,
  TypeIcon,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { elementName, setLocked } from '../../edit.ts';
import { intrudesSurface } from '../../surface.ts';
import type { ElementKind } from '../../model.ts';
import { useEditor } from '../store.tsx';
import { useDesign } from './context.tsx';
import { IconButton, Section } from './fields.tsx';
import { intrusionText } from './overlays.tsx';

const ICONS: Record<ElementKind, LucideIcon> = {
  text: TypeIcon,
  address: MailIcon,
  image: ImageIcon,
  stamp: StampIcon,
  art: SparklesIcon,
  shape: ShapesIcon,
  pattern: ShapesIcon,
  qr: QrCodeIcon,
};

export function Layers() {
  const { letter, side, selection, select, update } = useEditor();
  const { surface } = useDesign();
  const elements = [...letter[side].elements].reverse();
  return (
    <Section title="Layers">
      {elements.length ? (
        <ul role="listbox" aria-label="Layers, front first" aria-multiselectable className="m-0 grid list-none gap-0.5 p-0">
          {elements.map((e) => {
            const Icon = ICONS[e.kind];
            const edges = intrudesSurface(e, surface);
            const on = selection.includes(e.id);
            return (
              <li
                key={e.id}
                role="option"
                aria-selected={on}
                tabIndex={0}
                onClick={(ev) =>
                  select(ev.shiftKey ? (on ? selection.filter((id) => id !== e.id) : [...selection, e.id]) : [e.id])
                }
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    select([e.id]);
                  }
                }}
                className={cn(
                  'flex h-8 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                  on && 'bg-muted font-medium',
                )}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{elementName(e)}</span>
                {edges.length ? (
                  <CircleAlertIcon
                    className="size-4 shrink-0 text-warning"
                    role="img"
                    aria-label={intrusionText(edges)}
                  >
                    <title>{intrusionText(edges)}</title>
                  </CircleAlertIcon>
                ) : null}
                <IconButton
                  label={e.locked ? `Unlock ${elementName(e)}` : `Lock ${elementName(e)}`}
                  size="icon-xs"
                  className={cn(!e.locked && 'opacity-40 hover:opacity-100')}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    update((l) => setLocked(l, side, [e.id], !e.locked));
                  }}
                >
                  {e.locked ? <LockIcon aria-hidden /> : <LockOpenIcon aria-hidden />}
                </IconButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">Nothing on this side yet.</p>
      )}
    </Section>
  );
}
