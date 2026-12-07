import { ServerIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { AddServerForm } from '@/components/servers/AddServerForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useServerList, useServerStatuses } from '@/hooks/useServers';
import { ServerCard } from './ServerCard';

export function ServersPage() {
  const { active } = useServerList();
  const handles = useServerStatuses();
  return (
    <Page className="max-w-4xl">
      <PageHeader title="Servers" description="Print servers saved in this browser." />
      {handles.length ? (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-label="Saved servers">
          {handles.map((handle) =>
            handle.server ? (
              <li key={handle.server.pubkey} className="min-w-0">
                <ServerCard handle={handle} server={handle.server} active={handle.server.pubkey === active?.pubkey} />
              </li>
            ) : null,
          )}
        </ul>
      ) : (
        <EmptyState icon={ServerIcon} title="No servers yet" className="py-6">
          Add the address a print server's operator shared with you.
        </EmptyState>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Add a server</CardTitle>
          <CardDescription>Paste an nprofile, an npub or a share link.</CardDescription>
        </CardHeader>
        <CardContent>
          <AddServerForm activate={!handles.length} />
        </CardContent>
      </Card>
    </Page>
  );
}
