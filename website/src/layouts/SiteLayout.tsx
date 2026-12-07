import { useState } from 'react';
import { ArrowRightIcon, GlassesIcon, LogInIcon, MenuIcon } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { useActiveAccount } from 'applesauce-react/hooks';
import { LinkButton } from '@/components/app/LinkButton';
import { InkDots, Logo } from '@/components/brand/Logo';
import {
  DOCKER_GUIDE_URL,
  NAPPLET_URL,
  README_URL,
  REPO_URL,
  SECTIONS,
  SPEC_URL,
  VR_PATH,
} from '@/components/landing/links';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useSignIn } from '@/hooks/useSignIn';

const NAV_LINKS = SECTIONS.filter((s) => s.id !== 'features' && s.id !== 'gateway');

/** The public site: a sticky nav (sections, theme, sign in / open app, a menu on phones), the page and a footer. */
export function SiteLayout() {
  const account = useActiveAccount();
  const { openSignIn } = useSignIn();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-foreground/5 bg-background/85 backdrop-blur supports-backdrop-filter:bg-background/70">
        <nav aria-label="Site" className="mx-auto flex h-16 max-w-6xl items-center gap-1 px-4">
          <Link
            to="/"
            aria-label="Print Portal home"
            className="mr-auto rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:mr-6"
          >
            <Logo />
          </Link>
          <ul className="mr-auto hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map(({ id, label }) => (
              <li key={id}>
                <Link
                  to={{ pathname: '/', hash: `#${id}` }}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <LinkButton variant="ghost" to={VR_PATH} className="hidden md:inline-flex">
            <GlassesIcon />
            Enter VR
          </LinkButton>
          <ThemeToggle />
          {!account && (
            <Button variant="ghost" onClick={openSignIn} className="hidden sm:inline-flex">
              <LogInIcon />
              Sign in
            </Button>
          )}
          <LinkButton to="/app" className="hidden sm:inline-flex">
            Open app
            <ArrowRightIcon />
          </LinkButton>
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" />}>
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side="right" className="w-72 gap-0">
              <SheetHeader className="border-b">
                <SheetTitle>
                  <Logo />
                </SheetTitle>
              </SheetHeader>
              <nav aria-label="Sections" className="flex flex-col p-2">
                {SECTIONS.map(({ id, label }) => (
                  <Link
                    key={id}
                    to={{ pathname: '/', hash: `#${id}` }}
                    onClick={() => setMenuOpen(false)}
                    className="rounded-lg px-3 py-2.5 font-medium outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {label}
                  </Link>
                ))}
              </nav>
              <div className="mt-auto flex flex-col gap-2 border-t p-4">
                {!account && (
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      setMenuOpen(false);
                      openSignIn();
                    }}
                  >
                    <LogInIcon />
                    Sign in
                  </Button>
                )}
                <LinkButton size="lg" variant="outline" to={VR_PATH} onClick={() => setMenuOpen(false)}>
                  <GlassesIcon />
                  Enter VR
                </LinkButton>
                <LinkButton size="lg" to="/app" onClick={() => setMenuOpen(false)}>
                  Open app
                  <ArrowRightIcon />
                </LinkButton>
              </div>
            </SheetContent>
          </Sheet>
        </nav>
      </header>
      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}

const FOOTER_COLUMNS: { title: string; links: { label: string; to?: string; href?: string }[] }[] = [
  {
    title: 'Print Portal',
    links: [
      { label: 'Open the app', to: '/app' },
      { label: 'Connect to a server', to: '/#connect' },
      { label: 'Features', to: '/#features' },
      { label: 'FAQ', to: '/#faq' },
    ],
  },
  {
    title: 'Self-host',
    links: [
      { label: 'Quick start', to: '/#self-host' },
      { label: 'Docker guide', href: DOCKER_GUIDE_URL },
      { label: 'README', href: README_URL },
    ],
  },
  {
    title: 'Clients',
    links: [
      { label: 'Napplet in Kehto Paja', href: NAPPLET_URL },
      { label: 'VR station', to: VR_PATH },
      { label: 'Build your own', to: '/#build' },
      { label: 'Protocol spec', href: SPEC_URL },
    ],
  },
];

function SiteFooter() {
  const linkClass =
    'rounded text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50';
  return (
    <footer className="border-t bg-secondary/30">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 flex flex-col items-start gap-3 sm:col-span-3 lg:col-span-1">
          <Logo />
          <p className="max-w-xs text-sm text-muted-foreground">
            Private printing over Nostr: your documents, end-to-end encrypted, to a printer you trust.
          </p>
          <InkDots />
        </div>
        {FOOTER_COLUMNS.map(({ title, links }) => (
          <div key={title}>
            <h2 className="text-sm font-semibold">{title}</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {links.map(({ label, to, href }) => (
                <li key={label}>
                  {to ? (
                    <Link to={to} className={linkClass}>
                      {label}
                    </Link>
                  ) : (
                    <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
                      {label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-foreground/5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-sm text-muted-foreground">
          <span>Open source under the MIT license.</span>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className={linkClass}>
            Source code on GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}
