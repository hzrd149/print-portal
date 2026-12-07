import type { LucideIcon } from 'lucide-react';
import { ArrowRightIcon, ArrowUpRightIcon, CodeIcon, GlassesIcon, PuzzleIcon, RouterIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Link } from 'react-router';
import { NAPPLET_URL, VR_PATH } from './links';
import { Section } from './Section';

const CLIENTS: {
  icon: LucideIcon;
  title: string;
  body: string;
  href: string;
  cta: string;
  tint: string;
  /** A route of this site rather than another one. */
  internal?: boolean;
}[] = [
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
    title: 'The VR station',
    body: 'A cyberpunk WebXR print station for Meta Quest, SteamVR, phones and desktops, with the same accounts, servers and print tray as this app. Drop a document shard into the printer and toss job cards into the shredder.',
    href: VR_PATH,
    cta: 'Enter VR',
    tint: 'bg-cyan/15 text-cyan',
    internal: true,
  },
  {
    icon: RouterIcon,
    title: 'The gateway',
    body: 'A small service for your Linux computer that adds the server’s printers to CUPS, so word processors, browsers and every other app can print to them from their usual print dialog.',
    href: '/#gateway',
    cta: 'Print from any app',
    tint: 'bg-key/10 text-foreground',
    internal: true,
  },
  {
    icon: CodeIcon,
    title: 'Build your own',
    body: 'Every client speaks the same open protocol: ContextVM tools over Nostr. Hand an AI app builder our guide and it writes one for you.',
    href: '/#build',
    cta: 'Build your own client',
    tint: 'bg-yellow/25 text-yellow-foreground dark:text-yellow',
    internal: true,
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
      <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {CLIENTS.map(({ icon: Icon, title, body, href, cta, tint, internal }) => (
          <li key={title} className="paper group relative flex flex-col p-6 transition-shadow hover:shadow-lifted">
            <span className={cn('flex size-12 items-center justify-center rounded-2xl', tint)}>
              <Icon className="size-6" aria-hidden />
            </span>
            <h3 className="mt-4 text-xl font-semibold">{title}</h3>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
            {internal ? (
              <Link
                to={href}
                className="mt-5 inline-flex items-center gap-1 font-medium text-primary underline-offset-4 after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
              >
                {cta}
                <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            ) : (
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
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
