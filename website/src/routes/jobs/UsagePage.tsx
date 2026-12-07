import { ChartColumnIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function UsagePage() {
  return (
    <Page>
      <PageHeader title="Usage" description="Today's quota and your printing over time." />
      <EmptyState icon={ChartColumnIcon} title="Usage charts are coming">
        Your daily quota and history will appear here.
      </EmptyState>
    </Page>
  );
}
