import { Fragment } from 'react';
import { Link } from 'react-router';
import { useProfile } from '@/hooks/useProfile';
import type { AuditToken } from './audit';
import { shortJobId } from '@/components/jobs/job-model';

function Person({ pubkey, possessive }: { pubkey: string; possessive?: boolean }) {
  const profile = useProfile(pubkey);
  return (
    <span className="font-medium text-foreground" title={profile.npub}>
      {profile.name}
      {possessive ? "'s" : ''}
    </span>
  );
}

/** An audit sentence; people are shown by their profile name, values in ink. */
export function AuditSentence({ tokens }: { tokens: AuditToken[] }) {
  return (
    <span className="text-muted-foreground">
      {tokens.map((token, i) => (
        <Fragment key={i}>
          {token.t === 'text' && token.v}
          {token.t === 'value' && <span className="font-medium text-foreground">{token.v}</span>}
          {token.t === 'user' && <Person pubkey={token.pubkey} possessive={token.possessive} />}
          {token.t === 'job' && (
            <Link
              to={`/app/admin/jobs?job=${encodeURIComponent(token.id)}`}
              className="rounded bg-muted px-1 font-mono text-xs text-foreground underline-offset-2 hover:underline"
              title={token.id}
            >
              {shortJobId(token.id)}
            </Link>
          )}
        </Fragment>
      ))}
    </span>
  );
}
