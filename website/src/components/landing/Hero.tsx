import {
  ArrowDownIcon,
  ArrowRightIcon,
  GlassesIcon,
  LockKeyholeIcon,
  ServerOffIcon,
  UserCheckIcon,
} from 'lucide-react';
import { LinkButton } from '@/components/app/LinkButton';
import { InkDots } from '@/components/brand/Logo';
import { ConnectBox } from './ConnectBox';
import { HeroPrinter } from './HeroPrinter';

const PROMISES = [
  { icon: ServerOffIcon, label: 'No open ports' },
  { icon: LockKeyholeIcon, label: 'End-to-end encrypted' },
  { icon: UserCheckIcon, label: 'Invite-only' },
];

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden px-4 pt-10 pb-16 md:pt-16 md:pb-24">
      <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-[1.1fr_1fr] md:gap-8">
        <div className="flex flex-col items-start">
          <p className="inline-flex items-center gap-2 rounded-full bg-paper px-3 py-1 text-sm font-medium text-muted-foreground shadow-paper ring-1 ring-foreground/8">
            <InkDots />
            Private printing over Nostr
          </p>
          <h1
            id="hero-title"
            className="mt-5 text-4xl leading-[1.05] font-semibold text-balance sm:text-5xl lg:text-6xl"
          >
            Print from anywhere to your own printer,{' '}
            <span className="relative whitespace-nowrap">
              <span
                aria-hidden
                className="absolute inset-x-[-0.1em] bottom-[0.08em] -z-10 h-[0.42em] -rotate-1 rounded-sm bg-yellow/70 dark:bg-yellow/35"
              />
              privately
            </span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-pretty text-muted-foreground">
            Print Portal is a tiny print server for the machine next to your printer. Your documents travel to it
            end-to-end encrypted over Nostr: no port forwarding, no cloud account, only the people you invite.
          </p>
          <div className="mt-7 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <LinkButton size="lg" to="/app" className="h-11 px-5 text-base">
              Open the app
              <ArrowRightIcon />
            </LinkButton>
            <LinkButton size="lg" variant="outline" to={{ hash: '#connect' }} className="h-11 px-5 text-base">
              Connect to a server
              <ArrowDownIcon />
            </LinkButton>
            <LinkButton size="lg" variant="ghost" to="/vr" className="h-11 px-5 text-base">
              <GlassesIcon />
              Enter VR
            </LinkButton>
          </div>
          <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
            {PROMISES.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-1.5">
                <Icon className="size-4 text-primary" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <HeroPrinter className="mx-auto w-full max-w-[26rem] md:max-w-none" />
      </div>
      <div id="connect" className="mx-auto mt-6 max-w-3xl scroll-mt-24 md:mt-10">
        <ConnectBox />
      </div>
    </section>
  );
}
