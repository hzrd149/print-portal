import {
  ChartColumnIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  PrinterIcon,
  ScrollTextIcon,
  ServerIcon,
  SettingsIcon,
  UsersIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';

export type NavRole = 'user' | 'admin' | 'owner';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  role: NavRole;
  /** Match only this exact path (index routes). */
  end?: boolean;
  /** Shown in the mobile bottom bar (the rest go in the "More" sheet). */
  primary?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: 'Printing',
    items: [
      { to: '/app', label: 'Print', icon: PrinterIcon, role: 'user', end: true, primary: true },
      { to: '/app/jobs', label: 'Jobs', icon: ListChecksIcon, role: 'user', primary: true },
      { to: '/app/usage', label: 'Usage', icon: ChartColumnIcon, role: 'user', primary: true },
    ],
  },
  {
    label: 'Admin',
    items: [
      { to: '/app/admin', label: 'Dashboard', icon: LayoutDashboardIcon, role: 'admin', end: true },
      { to: '/app/admin/jobs', label: 'All jobs', icon: ListChecksIcon, role: 'admin' },
      { to: '/app/admin/printers', label: 'Printers', icon: WrenchIcon, role: 'admin' },
      { to: '/app/admin/accounts', label: 'Accounts', icon: UsersIcon, role: 'owner' },
      { to: '/app/admin/audit', label: 'Audit log', icon: ScrollTextIcon, role: 'admin' },
    ],
  },
  {
    label: 'This browser',
    items: [
      { to: '/app/servers', label: 'Servers', icon: ServerIcon, role: 'user' },
      { to: '/app/settings', label: 'Settings', icon: SettingsIcon, role: 'user' },
    ],
  },
];

/** The nav groups a user with these roles on the active server may see. */
export function visibleNav(roles: { isAdmin: boolean; isOwner: boolean }): NavGroup[] {
  const allowed = (role: NavRole) => role === 'user' || (role === 'admin' && roles.isAdmin) || roles.isOwner;
  return NAV.map((group) => ({ ...group, items: group.items.filter((item) => allowed(item.role)) })).filter(
    (group) => group.items.length,
  );
}
