import { ListChecksIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function AdminJobsPage() {
  return (
    <Page>
      <PageHeader title="All jobs" description="Every job on this server." />
      <EmptyState icon={ListChecksIcon} title="No jobs to show yet">
        All print jobs on this server will appear here.
      </EmptyState>
    </Page>
  );
}
