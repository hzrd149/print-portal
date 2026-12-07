import { ScrollTextIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function AuditPage() {
  return (
    <Page>
      <PageHeader title="Audit log" description="Who changed what, and when." />
      <EmptyState icon={ScrollTextIcon} title="The audit log is coming">
        Admin changes on this server will appear here.
      </EmptyState>
    </Page>
  );
}
