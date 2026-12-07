import type { LucideIcon } from 'lucide-react';
import { ArrowUpRightIcon, CodeIcon, GlassesIcon, PuzzleIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NAPPLET_URL, SPEC_URL, VR_URL } from './links';
import { Section } from './Section';

const CLIENTS: { icon: LucideIcon; title: string; body: string; href: string; cta: string; tint: string }[] = [
  {
    icon: PuzzleIcon,
    title: 'The napplet',
    body: 'A compact print applet that runs sandboxed inside Nostr shells such as Kehto Paja, signing in with the shell’s own account. Admins can share a link that opens it straight on their server.',
    href: NAPPLET_URL,
    cta: 'Open in Kehto Paja',
    tint: 'bg-magenta/15 text-magenta',
  },
  {
    icon: GlassesIcon,
    title: 'The VR portal',
    body: 'A cyberpunk WebXR print station for Meta Quest, SteamVR, phones and desktops. Drop a document shard into the printer and toss job cards into the shredder.',
    href: VR_URL,
    cta: 'Enter the VR portal',
    tint: 'bg-cyan/15 text-cyan',
  },
  {
    icon: CodeIcon,
    title: 'Build your own',
    body: 'Every client speaks the same open protocol: ContextVM tools over Nostr. The spec documents each tool, the login proof and the upload flow.',
    href: SPEC_URL,
    cta: 'Read the protocol spec',
    tint: 'bg-yellow/25 text-yellow-foreground dark:text-yellow',
  },
];

export function ClientsSection() {
  return (
    <Section
      id="clients"
      eyebrow="Other clients"
      title="One print server, many ways in"
      lede="This web app is one door. The same server, accounts and jobs work from these too."
    >
      <ul className="grid gap-5 md:grid-cols-3">
        {CLIENTS.map(({ icon: Icon, title, body, href, cta, tint }) => (
          <li key={title} className="paper group relative flex flex-col p-6 transition-shadow hover:shadow-lifted">
            <span className={cn('flex size-12 items-center justify-center rounded-2xl', tint)}>
              <Icon className="size-6" aria-hidden />
            </span>
            <h3 className="mt-4 text-xl font-semibold">{title}</h3>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex items-center gap-1 font-medium text-primary underline-offset-4 after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
            >
              {cta}
              <ArrowUpRightIcon
                className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden
              />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}
