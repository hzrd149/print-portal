// The route table. Each feature owns its folder under src/routes/.
import { Outlet, type RouteObject } from 'react-router';
import { RequireRole } from '@/components/app/RequireRole';
import { AppLayout } from '@/layouts/AppLayout';
import { SiteLayout } from '@/layouts/SiteLayout';
import { AccountsPage } from '@/routes/admin/AccountsPage';
import { AdminJobsPage } from '@/routes/admin/AdminJobsPage';
import { AuditPage } from '@/routes/admin/AuditPage';
import { DashboardPage } from '@/routes/admin/DashboardPage';
import { PrintersPage } from '@/routes/admin/PrintersPage';
import { ConnectPage } from '@/routes/connect/ConnectPage';
import { JobsPage } from '@/routes/jobs/JobsPage';
import { UsagePage } from '@/routes/jobs/UsagePage';
import { LandingPage } from '@/routes/landing/LandingPage';
import { NotFoundPage } from '@/routes/NotFoundPage';
import { PrintPage } from '@/routes/print/PrintPage';
import { ServersPage } from '@/routes/servers/ServersPage';
import { SettingsPage } from '@/routes/settings/SettingsPage';

export const routes: RouteObject[] = [
  {
    element: <SiteLayout />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: 'connect', element: <ConnectPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: 'app',
    element: <AppLayout />,
    children: [
      { index: true, element: <PrintPage /> },
      { path: 'jobs', element: <JobsPage /> },
      { path: 'usage', element: <UsagePage /> },
      {
        path: 'admin',
        element: (
          <RequireRole role="admin">
            <Outlet />
          </RequireRole>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'jobs', element: <AdminJobsPage /> },
          { path: 'printers', element: <PrintersPage /> },
          { path: 'audit', element: <AuditPage /> },
          {
            path: 'accounts',
            element: (
              <RequireRole role="owner">
                <AccountsPage />
              </RequireRole>
            ),
          },
        ],
      },
      { path: 'servers', element: <ServersPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
