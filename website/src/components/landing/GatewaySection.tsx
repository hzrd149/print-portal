import type { LucideIcon } from 'lucide-react';
import {
  AppWindowIcon,
  BookOpenIcon,
  FingerprintIcon,
  LaptopIcon,
  LockKeyholeIcon,
  InboxIcon,
  NetworkIcon,
  PrinterIcon,
  RadioTowerIcon,
  RouterIcon,
  ServerIcon,
  UsersIcon,
} from 'lucide-react';
import { GatewaySteps } from '@/components/gateway/GatewaySteps';
import { GATEWAY_README_URL } from '@/components/gateway/steps';
import { cn } from '@/lib/utils';
import { FlowDiagram, type FlowStop } from './FlowDiagram';
import { Section } from './Section';

const FLOW: FlowStop[] = [
  { icon: AppWindowIcon, label: 'Any app', note: 'its usual print dialog' },
  { icon: InboxIcon, label: 'Local printer', note: 'a CUPS queue' },
  { icon: RouterIcon, label: 'The gateway', note: 'on 127.0.0.1, encrypts' },
  { icon: RadioTowerIcon, label: 'Nostr relays', note: 'see sealed envelopes' },
  { icon: ServerIcon, label: 'Print server', note: 'checks the allowlist' },
  { icon: PrinterIcon, label: 'The printer', note: 'wherever it is' },
];

const NOTES: { icon: LucideIcon; title: string; body: string; tint: string }[] = [
  {
    icon: LaptopIcon,
    title: 'Linux, with CUPS',
    body: 'The gateway runs on Linux and takes PDF; your local CUPS turns what apps print into PDF. There is no automatic discovery yet, so you add the printer by its address. macOS and Windows are not supported.',
    tint: 'bg-cyan/15 text-cyan',
  },
  {
    icon: FingerprintIcon,
    title: 'It has its own account',
    body: 'It signs in with a key it keeps in its data directory, or with a remote signer you pair. The print server sees the gateway’s npub, and every job through it counts against that account’s daily quota.',
    tint: 'bg-magenta/15 text-magenta',
  },
  {
    icon: UsersIcon,
    title: 'Shared by the whole computer',
    body: 'Any program or user that can reach 127.0.0.1 can print, list and cancel jobs through it. Run it on a computer you trust, for yourself.',
    tint: 'bg-yellow/25 text-yellow-foreground dark:text-yellow',
  },
  {
    icon: NetworkIcon,
    title: 'LAN sharing is opt-in',
    body: 'Settings can add a password-protected IPPS printer on a private network address. Everyone with that password shares the same queues, including seeing and cancelling each other’s jobs.',
    tint: 'bg-key/10 text-foreground',
  },
];

/** The landing page's gateway section: a real printer on your computer that forwards to a Print Portal server. */
export function GatewaySection() {
  return (
    <Section
      id="gateway"
      eyebrow="Print from any app"
      title="A normal printer on your computer"
      lede="Run the gateway on your Linux computer and your Print Portal printers show up in every print dialog: a word processor, a browser, a photo app. It forwards each job to your print server over Nostr, so there is no VPN and no port to open."
      className="bg-secondary/40"
    >
      <FlowDiagram stops={FLOW} label="The path of a job printed through the gateway" className="max-w-5xl" />
      <p className="mx-auto mt-3 flex max-w-3xl items-start justify-center gap-1.5 text-center text-sm text-pretty text-muted-foreground sm:items-center">
        <LockKeyholeIcon className="mt-0.5 size-4 shrink-0 text-magenta sm:mt-0" aria-hidden />
        <span>
          End-to-end encrypted from the gateway to the print server. Before that, the document stays on your computer,
          unencrypted, in the CUPS and gateway spools.
        </span>
      </p>

      <div className="mt-12 grid gap-8 lg:grid-cols-[1.35fr_1fr] lg:gap-10">
        <div className="paper min-w-0 p-5 sm:p-7">
          <h3 className="text-xl font-semibold">Set it up</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            You need Bun and git, and the server’s owner to let the gateway in.
          </p>
          <GatewaySteps className="mt-6" heading="h4" />
        </div>

        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-4">
            {NOTES.map(({ icon: Icon, title, body, tint }) => (
              <li key={title} className="paper flex gap-4 p-5">
                <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', tint)}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
          <a
            href={GATEWAY_README_URL}
            target="_blank"
            rel="noreferrer"
            className="group flex items-center gap-3 rounded-2xl border-2 border-dashed border-foreground/15 p-5 transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <BookOpenIcon className="size-6 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="block font-heading font-semibold">Read the gateway guide</span>
              <span className="block text-sm text-muted-foreground">
                Signers, LAN sharing, data and backups, ports and limits, in the README on GitHub.
              </span>
            </span>
          </a>
        </div>
      </div>
    </Section>
  );
}
