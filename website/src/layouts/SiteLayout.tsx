import { LinkButton } from '@/components/app/LinkButton';
import { ArrowRightIcon, LogInIcon } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { useActiveAccount } from 'applesauce-react/hooks';
import { InkDots, Logo } from '@/components/brand/Logo';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { Button } from '@/components/ui/button';
import { useSignIn } from '@/hooks/useSignIn';

/** The public site: top nav with sign in / open app and the theme toggle, then the page, then a footer. */
export function SiteLayout() {
  const account = useActiveAccount();
  const { openSignIn } = useSignIn();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/85 backdrop-blur supports-backdrop-filter:bg-background/70">
        <nav aria-label="Site" className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4">
          <Link
            to="/"
            aria-label="Print Portal home"
            className="mr-auto rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Logo />
          </Link>
          <ThemeToggle />
          {!account && (
            <Button variant="ghost" onClick={openSignIn} className="hidden sm:inline-flex">
              <LogInIcon />
              Sign in
            </Button>
          )}
          <LinkButton to="/app">
            Open app
            <ArrowRightIcon />
          </LinkButton>
        </nav>
      </header>
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <InkDots /> Print Portal: private printing over Nostr
          </span>
          <a
            className="underline-offset-4 hover:text-foreground hover:underline"
            href="https://github.com/hzrd149/napplet-print-portal"
            rel="noreferrer"
            target="_blank"
          >
            Source code
          </a>
        </div>
      </footer>
    </div>
  );
}
