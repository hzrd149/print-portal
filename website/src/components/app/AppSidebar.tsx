import { Link, useMatch } from 'react-router';
import { Logo } from '@/components/brand/Logo';
import { ServerSwitcher } from '@/components/servers/ServerSwitcher';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { useServer } from '@/hooks/useServers';
import { AccountMenu } from './AccountMenu';
import { visibleNav, type NavItem } from './nav';

function NavEntry({ item }: { item: NavItem }) {
  const active = !!useMatch({ path: item.to, end: item.end ?? false });
  const { setOpenMobile } = useSidebar();
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        tooltip={item.label}
        render={<Link to={item.to} aria-current={active ? 'page' : undefined} onClick={() => setOpenMobile(false)} />}
      >
        <Icon />
        <span>{item.label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Desktop sidebar (and the mobile "More" sheet): server switcher, nav by role, account. */
export function AppSidebar() {
  const roles = useServer();
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader className="gap-3">
        <Link
          to="/"
          className="flex items-center rounded-lg px-1 py-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 group-data-[collapsible=icon]:px-0"
          aria-label="Print Portal home"
        >
          <Logo className="group-data-[collapsible=icon]:[&>span:last-child]:hidden" />
        </Link>
        <div className="group-data-[collapsible=icon]:hidden">
          <ServerSwitcher />
        </div>
      </SidebarHeader>
      <SidebarContent>
        {visibleNav(roles).map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <NavEntry key={item.to} item={item} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <AccountMenu showName className="group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:p-0" />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
