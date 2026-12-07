import type { LucideIcon } from 'lucide-react';
import {
  ArrowRightIcon,
  EyeOffIcon,
  FileLockIcon,
  LockKeyholeIcon,
  PrinterIcon,
  RadioTowerIcon,
  ServerIcon,
  ServerOffIcon,
  SmartphoneIcon,
  UserCheckIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Section } from './Section';

interface Point {
  icon: LucideIcon;
  title: string;
  body: string;
  tint: string;
}

const POINTS: Point[] = [
  {
    icon: ServerOffIcon,
    title: 'No open ports',
    body: 'The server only connects out: to Nostr relays, to the local CUPS socket and, for big files, to an HTTPS file host. It serves no HTTP and never announces itself, so there is nothing to find or attack from the internet.',
    tint: 'bg-cyan/15 text-cyan',
  },
  {
    icon: LockKeyholeIcon,
    title: 'End-to-end encrypted',
    body: 'Every request is a ContextVM message, NIP-44 encrypted and gift wrapped to the server from a throwaway session key. In this app and its VR station even the login proof travels inside that channel, so relays never see your documents, settings or npub. (The napplet publishes its signed login proof to the server\'s relays, which shows them that your npub uses that server.)',
    tint: 'bg-magenta/15 text-magenta',
  },
  {
    icon: UserCheckIcon,
    title: 'An npub allowlist',
    body: 'Only accounts the owner adds can sign in, and only to the printers they are granted, with a daily quota. Knowing the server address alone gets you nothing.',
    tint: 'bg-yellow/25 text-yellow-foreground dark:text-yellow',
  },
  {
    icon: EyeOffIcon,
    title: 'Filenames stay with you',
    body: 'The server sees a random job ID, never the filename. If you choose to keep a local job history, it lives in this browser and you can forget it at any time.',
    tint: 'bg-key/10 text-foreground',
  },
  {
    icon: FileLockIcon,
    title: 'Big files sealed first',
    body: 'Documents over 2 MiB are encrypted with AES-256-GCM, with a fresh key per file, before they go to a Blossom file host. The host only ever stores ciphertext; the key travels inside the encrypted channel. The upload is authorized with your Nostr key, so the host does learn your npub, the file size and when you uploaded it.',
    tint: 'bg-cyan/15 text-cyan',
  },
];

const FLOW = [
  { icon: SmartphoneIcon, label: 'Your device', note: 'encrypts each request' },
  { icon: RadioTowerIcon, label: 'Nostr relays', note: 'see sealed envelopes' },
  { icon: ServerIcon, label: 'Your print server', note: 'connects out only' },
  { icon: PrinterIcon, label: 'Your printer', note: 'on your own network' },
];

export function PrivacySection() {
  return (
    <Section
      id="privacy"
      eyebrow="Private by design"
      title="Your documents, your printer, nobody in between"
      lede="Print Portal is built so the only machines that can read a page are yours. Here is how."
      className="bg-secondary/40"
    >
      <ol
        aria-label="The path of a print job"
        className="paper mx-auto flex max-w-4xl flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-0 sm:p-6"
      >
        {FLOW.map(({ icon: Icon, label, note }, i) => (
          <li key={label} className="flex items-center gap-3 sm:flex-1 sm:flex-col sm:gap-2 sm:text-center">
            <span className="relative flex w-full items-center gap-3 sm:flex-col sm:gap-2">
              <span className="relative z-10 flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground ring-4 ring-paper">
                <Icon className="size-5" aria-hidden />
              </span>
              {i < FLOW.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-6 left-[calc(50%+1.5rem)] hidden h-0 w-[calc(100%-3rem)] border-t-2 border-dashed border-magenta/50 sm:block"
                />
              )}
              <span>
                <span className="block font-heading font-semibold">{label}</span>
                <span className="block text-sm text-muted-foreground">{note}</span>
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mx-auto mt-3 flex max-w-4xl items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
        <LockKeyholeIcon className="size-4 text-magenta" aria-hidden />
        Encrypted from your device all the way to the print server
        <ArrowRightIcon className="hidden size-4 sm:block" aria-hidden />
      </p>

      <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {POINTS.map(({ icon: Icon, title, body, tint }) => (
          <li key={title} className="paper flex flex-col gap-3 p-5 sm:p-6">
            <div className="flex items-center gap-3 sm:flex-col sm:items-start">
              <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', tint)}>
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="text-lg font-semibold">{title}</h3>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
          </li>
        ))}
        <li className="flex flex-col justify-center gap-2 rounded-2xl border-2 border-dashed border-foreground/15 p-6">
          <h3 className="text-lg font-semibold">Open and checkable</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            The server, the clients and the protocol are open source under the MIT license. Read the code, run it
            yourself, or write your own client from the spec.
          </p>
        </li>
      </ul>
    </Section>
  );
}
