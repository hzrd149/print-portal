import { LayoutDashboardIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function DashboardPage() {
  return (
    <Page>
      <PageHeader title="Dashboard" description="Queues, active jobs and who is printing." />
      <EmptyState icon={LayoutDashboardIcon} title="The dashboard is coming">
        Server health and activity will appear here.
      </EmptyState>
    </Page>
  );
}
