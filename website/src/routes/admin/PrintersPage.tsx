import { WrenchIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function PrintersPage() {
  return (
    <Page>
      <PageHeader title="Printers" description="Queues and who may print to them." />
      <EmptyState icon={WrenchIcon} title="Printer settings are coming">
        Queues and per-account grants will appear here.
      </EmptyState>
    </Page>
  );
}
