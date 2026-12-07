import { Loader2Icon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { statusLabel, type ConnectionStatus } from '@/lib/connections';

const busy = (status: ConnectionStatus) => status === 'connecting' || status === 'signing' || status === 'verifying';

/** A colored dot for compact places (the server switcher). */
export function StatusDot({ status }: { status: ConnectionStatus }) {
  const color =
    status === 'ready'
      ? 'bg-success'
      : status === 'error'
        ? 'bg-destructive'
        : busy(status)
          ? 'bg-yellow animate-pulse'
          : 'bg-muted-foreground/40';
  return <span className={`inline-block size-2 shrink-0 rounded-full ${color}`} aria-hidden />;
}

export function ServerStatusBadge({ status }: { status: ConnectionStatus }) {
  const variant =
    status === 'ready' ? 'success' : status === 'error' ? 'destructive' : busy(status) ? 'warning' : 'secondary';
  return (
    <Badge variant={variant}>
      {busy(status) && <Loader2Icon className="animate-spin" aria-hidden />}
      {statusLabel(status)}
    </Badge>
  );
}
