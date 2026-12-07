// The route table. Each feature owns its folder under src/routes/.
// The landing page and the site layout load with the first chunk; the app shell
// and every app page are code-split and load on demand. The providers (Nostr,
// CVM connections) still wrap every route, so their chunks load everywhere.
// /vr (the WebXR print station, with three.js) is its own full-screen chunk.
import { lazy, Suspense, type ComponentType } from 'react';
import { Navigate, Outlet, useLocation, useParams, type RouteObject } from 'react-router';
import { PageLoading } from '@/components/app/PageLoading';
import { RequireRole } from '@/components/app/RequireRole';
import { SiteLayout } from '@/layouts/SiteLayout';
import { LandingPage } from '@/routes/landing/LandingPage';

/** `React.lazy` for a named export. */
function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}

const AppLayout = lazyNamed(() => import('@/layouts/AppLayout'), 'AppLayout');
const AccountsPage = lazyNamed(() => import('@/routes/admin/AccountsPage'), 'AccountsPage');
const AdminJobsPage = lazyNamed(() => import('@/routes/admin/AdminJobsPage'), 'AdminJobsPage');
const AuditPage = lazyNamed(() => import('@/routes/admin/AuditPage'), 'AuditPage');
const DashboardPage = lazyNamed(() => import('@/routes/admin/DashboardPage'), 'DashboardPage');
const PrintersPage = lazyNamed(() => import('@/routes/admin/PrintersPage'), 'PrintersPage');
const ConnectPage = lazyNamed(() => import('@/routes/connect/ConnectPage'), 'ConnectPage');
const InvitePage = lazyNamed(() => import('@/routes/invite/InvitePage'), 'InvitePage');
const JobsPage = lazyNamed(() => import('@/routes/jobs/JobsPage'), 'JobsPage');
const UsagePage = lazyNamed(() => import('@/routes/jobs/UsagePage'), 'UsagePage');
const NotFoundPage = lazyNamed(() => import('@/routes/NotFoundPage'), 'NotFoundPage');
const PrintPage = lazyNamed(() => import('@/routes/print/PrintPage'), 'PrintPage');
const ServersPage = lazyNamed(() => import('@/routes/servers/ServersPage'), 'ServersPage');
const SettingsPage = lazyNamed(() => import('@/routes/settings/SettingsPage'), 'SettingsPage');
const VrPage = lazyNamed(() => import('@/vr/VrPage'), 'VrPage');

/** The website used to live under /web/ on GitHub Pages; old links open the same path at the root. */
function LegacyWebRedirect() {
  const rest = useParams()['*'] ?? '';
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: `/${rest}`, search, hash }} replace />;
}

/** A lazily loaded page with the friendly loading sheet while its chunk arrives. */
function page(Page: ComponentType, label?: string) {
  return (
    <Suspense fallback={<PageLoading label={label} />}>
      <Page />
    </Suspense>
  );
}

export const routes: RouteObject[] = [
  { path: 'web/*', element: <LegacyWebRedirect /> },
  {
    path: 'vr',
    element: (
      <Suspense fallback={<PageLoading label="Booting the VR station" fullscreen />}>
        <VrPage />
      </Suspense>
    ),
  },
  {
    element: <SiteLayout />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: 'connect', element: page(ConnectPage, 'Connecting') },
      { path: 'invite', element: page(InvitePage, 'Opening your invite') },
      { path: '*', element: page(NotFoundPage) },
    ],
  },
  {
    path: 'app',
    element: (
      <Suspense fallback={<PageLoading label="Opening Print Portal" fullscreen />}>
        <AppLayout />
      </Suspense>
    ),
    children: [
      { index: true, element: page(PrintPage) },
      { path: 'jobs', element: page(JobsPage) },
      { path: 'usage', element: page(UsagePage) },
      {
        path: 'admin',
        element: (
          <RequireRole role="admin">
            <Outlet />
          </RequireRole>
        ),
        children: [
          { index: true, element: page(DashboardPage) },
          { path: 'jobs', element: page(AdminJobsPage) },
          { path: 'printers', element: page(PrintersPage) },
          { path: 'audit', element: page(AuditPage) },
          {
            path: 'accounts',
            element: <RequireRole role="owner">{page(AccountsPage)}</RequireRole>,
          },
        ],
      },
      { path: 'servers', element: page(ServersPage) },
      { path: 'settings', element: page(SettingsPage) },
      { path: '*', element: page(NotFoundPage) },
    ],
  },
];
