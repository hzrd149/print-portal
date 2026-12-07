import { LinkButton } from '@/components/app/LinkButton';
import { FileQuestionIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';

export function NotFoundPage() {
  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="This page jammed"
      className="py-20"
      action={<LinkButton to="/">Back to the start</LinkButton>}
    >
      We couldn't find that page. It may have moved, or the link may be incomplete.
    </EmptyState>
  );
}
