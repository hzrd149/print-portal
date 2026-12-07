import type { LucideIcon } from 'lucide-react';
import { BellRingIcon, BookmarkIcon, ImagesIcon, LayersIcon, LayoutDashboardIcon, Share2Icon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Section } from './Section';

const FEATURES: { icon: LucideIcon; title: string; body: string; tint: string }[] = [
  {
    icon: LayersIcon,
    title: 'Batch printing',
    body: 'Drop a stack of PDFs, photos and text files at once, set options per file or for all of them, and send the lot.',
    tint: 'bg-cyan/15 text-cyan',
  },
  {
    icon: ImagesIcon,
    title: 'Real previews',
    body: 'See every page before it prints. Click pages to choose a range and check how two or four pages per sheet will look.',
    tint: 'bg-magenta/15 text-magenta',
  },
  {
    icon: BookmarkIcon,
    title: 'Presets',
    body: 'Save the settings you use most, like double-sided grayscale drafts, and apply them with one tap.',
    tint: 'bg-yellow/25 text-yellow-foreground dark:text-yellow',
  },
  {
    icon: BellRingIcon,
    title: 'Live job tracking',
    body: 'Follow each job from upload to the paper tray, with a timeline, a notification when it finishes and your quota at a glance.',
    tint: 'bg-success/15 text-success',
  },
  {
    icon: LayoutDashboardIcon,
    title: 'Admin tools',
    body: 'A dashboard for queues and active jobs, per-printer access, accounts with profiles and an audit log of every change.',
    tint: 'bg-key/10 text-foreground',
  },
  {
    icon: Share2Icon,
    title: 'Share to print',
    body: 'Install Print Portal on your phone and use Share → Print Portal from any app to print what you are looking at.',
    tint: 'bg-cyan/15 text-cyan',
  },
];

export function FeatureGrid() {
  return (
    <Section
      id="features"
      eyebrow="Features"
      title="Everything a small print shop needs"
      lede="A friendly app for everyone who prints, and the tools the person who looks after the printer needs."
      className="bg-secondary/40"
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, body, tint }) => (
          <li key={title} className="paper flex gap-4 p-5 sm:p-6">
            <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', tint)}>
              <Icon className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-lg font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
