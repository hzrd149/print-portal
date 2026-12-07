import { PrinterIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function PrintPage() {
  return (
    <Page>
      <PageHeader title="Print" description="Drop files, pick a printer and send them off." />
      <EmptyState icon={PrinterIcon} title="Printing arrives here soon">
        The drop zone, batch tray and previews are on their way.
      </EmptyState>
    </Page>
  );
}
