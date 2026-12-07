import { LinkButton } from '@/components/app/LinkButton';
import { useEffect } from 'react';
import { ArrowRightIcon } from 'lucide-react';
import { InkDots, LogoMark } from '@/components/brand/Logo';

// Placeholder: the landing agent fills this in (hero, privacy story, self-host guide, other clients, connect box).
export function LandingPage() {
  useEffect(() => {
    document.title = 'Print Portal: private printing over Nostr';
  }, []);
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-4 py-20 text-center md:py-28">
      <LogoMark className="size-16" />
      <h1 className="text-4xl font-semibold text-balance md:text-6xl">Print from anywhere, to a printer you trust</h1>
      <p className="max-w-xl text-lg text-muted-foreground">
        Print Portal sends your documents end-to-end encrypted over Nostr to a small print server. No open ports, no
        cloud account, just an npub allowlist.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <LinkButton size="lg" to="/app">
          Open the app
          <ArrowRightIcon />
        </LinkButton>
      </div>
      <InkDots className="mt-4" />
    </section>
  );
}
