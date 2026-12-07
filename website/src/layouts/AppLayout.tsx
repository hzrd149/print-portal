import { PrinterIcon } from 'lucide-react';
import { Link, Outlet, useMatch } from 'react-router';
import { useActiveAccount } from 'applesauce-react/hooks';
import { AccountMenu } from '@/components/app/AccountMenu';
import { AppSidebar } from '@/components/app/AppSidebar';
import { EmptyState } from '@/components/app/EmptyState';
import { MobileTabBar } from '@/components/app/MobileTabBar';
import { JobWatcher } from '@/components/jobs/JobWatcher';
import { SignInScreen } from '@/components/auth/SignInScreen';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { AddServerForm } from '@/components/servers/AddServerForm';
import { GuestBanner } from '@/components/invite/GuestBanner';
import { ConnectionBanner } from '@/components/servers/ConnectionBanner';
import { ServerSwitcher } from '@/components/servers/ServerSwitcher';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { useServerList } from '@/hooks/useServers';

/** The signed-in app: sidebar on desktop, top bar plus bottom tabs on phones. */
export function AppLayout() {
  const account = useActiveAccount();
  if (!account)
    return (
      <div className="flex min-h-svh flex-col">
        <header className="flex items-center justify-between px-4 py-3">
          <Link
            to="/"
            aria-label="Print Portal home"
            className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Logo />
          </Link>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center">
          <SignInScreen />
        </main>
      </div>
    );
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <DesktopTopBar />
        <MobileTopBar />
        <main className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-24 md:px-6 md:pt-2 md:pb-8">
          <AppBody />
        </main>
      </SidebarInset>
      <MobileTabBar />
      {/* Keyed by account so a switch never keeps polling the previous account's jobs. */}
      <JobWatcher key={account.pubkey} />
    </SidebarProvider>
  );
}

function DesktopTopBar() {
  return (
    <header className="sticky top-0 z-20 hidden h-14 items-center gap-2 px-4 md:flex">
      <SidebarTrigger />
      <div className="flex-1" />
      <ThemeToggle />
    </header>
  );
}

function MobileTopBar() {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur supports-backdrop-filter:bg-background/80 md:hidden">
      <Link
        to="/"
        aria-label="Print Portal home"
        className="shrink-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <LogoMark />
      </Link>
      <ServerSwitcher className="min-w-0 flex-1 py-1" />
      <ThemeToggle className="shrink-0" />
      <AccountMenu className="shrink-0" />
    </header>
  );
}

/** The routed page, or the "add a server" welcome when there is none yet. */
function AppBody() {
  const { servers } = useServerList();
  const onServers = useMatch('/app/servers');
  const onSettings = useMatch('/app/settings');
  if (!servers.length && !onServers && !onSettings) return <NoServers />;
  return (
    <>
      <ConnectionBanner />
      <GuestBanner />
      <Outlet />
    </>
  );
}

function NoServers() {
  return (
    <div className="mx-auto w-full max-w-lg">
      <EmptyState icon={PrinterIcon} title="Add your first print server">
        Print servers are run by someone with a printer: you, your office or a friend. Paste the address they shared
        with you to get started.
      </EmptyState>
      <div className="paper p-5">
        <AddServerForm />
      </div>
    </div>
  );
}
