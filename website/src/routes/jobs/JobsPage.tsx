import { ListChecksIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function JobsPage() {
  return (
    <Page>
      <PageHeader title="Jobs" description="Everything you sent, on every server." />
      <EmptyState icon={ListChecksIcon} title="No jobs to show yet">
        Your print jobs and their status will appear here.
      </EmptyState>
    </Page>
  );
}
