import { MenuIcon } from 'lucide-react';
import { Link, useMatch } from 'react-router';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { NAV, type NavItem } from './nav';

const PRIMARY = NAV.flatMap((group) => group.items).filter((item) => item.primary);
const tabClass =
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[0.7rem] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50';

function Tab({ item }: { item: NavItem }) {
  const active = !!useMatch({ path: item.to, end: item.end ?? false });
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={cn(tabClass, active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
    >
      <span className={cn('flex h-7 w-12 items-center justify-center rounded-full', active && 'bg-accent')}>
        <Icon className="size-5" aria-hidden />
      </span>
      {item.label}
    </Link>
  );
}

/** The phone navigation: the everyday tabs plus "More", which opens the sidebar sheet. */
export function MobileTabBar() {
  const { setOpenMobile } = useSidebar();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-backdrop-filter:bg-background/80 md:hidden"
    >
      <div className="mx-auto flex max-w-md gap-1 py-1">
        {PRIMARY.map((item) => (
          <Tab key={item.to} item={item} />
        ))}
        <button
          type="button"
          className={cn(tabClass, 'text-muted-foreground hover:text-foreground')}
          onClick={() => setOpenMobile(true)}
        >
          <span className="flex h-7 w-12 items-center justify-center rounded-full">
            <MenuIcon className="size-5" aria-hidden />
          </span>
          More
        </button>
      </div>
    </nav>
  );
}
