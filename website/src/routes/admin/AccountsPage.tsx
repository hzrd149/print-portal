import { UsersIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';

// Placeholder: the feature agent for this area replaces the body.
export function AccountsPage() {
  return (
    <Page>
      <PageHeader title="Accounts" description="Who may sign in to this server." />
      <EmptyState icon={UsersIcon} title="Account management is coming">
        Add people by npub, set admins and quotas here.
      </EmptyState>
    </Page>
  );
}
