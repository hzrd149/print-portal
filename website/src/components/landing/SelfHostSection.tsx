import { BookOpenIcon, ContainerIcon, HardDriveIcon, TerminalIcon } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CodeBlock } from './CodeBlock';
import { COMPOSE_URL, DOCKER_GUIDE_URL, IMAGE, README_URL } from './links';
import { Section } from './Section';

const DOCKER = `# Get the compose file
curl -O ${COMPOSE_URL}

# Start it: your npub owns the server, one queue per network printer
OWNER=npub1... \\
CUPS_PRINTERS=office=ipp://192.168.1.50/ipp/print \\
docker compose up -d

# Print the server address (nprofile) to share
docker compose run --rm print-portal pubkey`;

const ENV_FILE = `# .env next to compose.yaml
OWNER=npub1...
CUPS_PRINTERS=office=ipp://192.168.1.50/ipp/print,lobby=ipps://lobby.lan/ipp/print`;

const HOST_CUPS = `# The queues your machine already has
lpstat -p

# Uncomment the /run/cups volume in compose.yaml, then:
OWNER=npub1... PRINTERS=office docker compose up -d
docker compose run --rm print-portal printers`;

const SOURCE = `# Needs Bun and a local CUPS scheduler
bun install --frozen-lockfile
bun run server:cli printers
bun run server:cli serve npub1... --printers office

# The nprofile to share
bun run server:cli pubkey`;

const ENV = [
  { name: 'OWNER', body: 'Your npub. The owner manages accounts and is read on every start.' },
  {
    name: 'CUPS_PRINTERS',
    body: 'name=ipp://… pairs, comma-separated. The image runs its own CUPS with one queue each.',
  },
  { name: 'PRINTERS', body: 'Queue names to offer when you use the host’s CUPS instead.' },
  { name: 'RELAYS', body: 'Optional relays to listen on. Two public ContextVM relays by default.' },
  { name: 'MAX_BLOB_MIB', body: 'Largest encrypted file it will fetch, default 50. 0 limits files to 2 MiB.' },
  { name: 'MAX_PENDING_UPLOADS', body: 'Unfinished uploads per user, 1 to 50, default 3. Raise it for big batches.' },
];

export function SelfHostSection() {
  return (
    <Section
      id="self-host"
      eyebrow="Self-host"
      title="Your own print server in five minutes"
      lede={
        <>
          The server runs in Docker next to your printer, with its own CUPS reachable only inside the container. It
          publishes no ports; it only needs to reach the relays, your printers and, for big files, HTTPS file hosts.
        </>
      }
    >
      <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
        <Tabs defaultValue="docker" className="min-w-0">
          <TabsList aria-label="Ways to run the server" className="h-auto w-full flex-wrap sm:w-fit">
            <TabsTrigger value="docker" className="h-8">
              <ContainerIcon aria-hidden />
              Docker
            </TabsTrigger>
            <TabsTrigger value="host" className="h-8">
              <HardDriveIcon aria-hidden />
              Host CUPS
            </TabsTrigger>
            <TabsTrigger value="source" className="h-8">
              <TerminalIcon aria-hidden />
              From source
            </TabsTrigger>
          </TabsList>
          <TabsContent value="docker" className="flex flex-col gap-4 pt-2">
            <CodeBlock label="Docker Compose" code={DOCKER} />
            <CodeBlock label="Or keep the settings in .env" code={ENV_FILE} />
            <p className="text-sm text-muted-foreground">
              The image <code className="rounded bg-muted px-1 py-0.5 text-[13px]">{IMAGE}</code> is built for amd64 and
              arm64. Keep the <code className="rounded bg-muted px-1 py-0.5 text-[13px]">data</code> volume: it holds
              the server key, so its address stays the same.
            </p>
          </TabsContent>
          <TabsContent value="host" className="flex flex-col gap-4 pt-2">
            <CodeBlock label="Print through the host's CUPS" code={HOST_CUPS} />
            <p className="text-sm text-muted-foreground">
              Use this when the machine already prints. Leave CUPS_PRINTERS unset and mount the socket directory
              read-only; no CUPS starts in the container.
            </p>
          </TabsContent>
          <TabsContent value="source" className="flex flex-col gap-4 pt-2">
            <CodeBlock label="Run from a checkout" code={SOURCE} />
            <p className="text-sm text-muted-foreground">
              Run it as an unprivileged user that may submit and cancel its own CUPS jobs, and never expose CUPS to the
              internet.
            </p>
          </TabsContent>
        </Tabs>

        <div className="flex flex-col gap-5">
          <div className="paper p-5 sm:p-6">
            <h3 className="text-lg font-semibold">The settings that matter</h3>
            <dl className="mt-4 flex flex-col gap-3 text-sm">
              {ENV.map(({ name, body }) => (
                <div key={name}>
                  <dt className="font-mono text-[13px] font-semibold text-primary">{name}</dt>
                  <dd className="text-muted-foreground">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
          <a
            href={DOCKER_GUIDE_URL}
            target="_blank"
            rel="noreferrer"
            className="group flex items-center gap-3 rounded-2xl border-2 border-dashed border-foreground/15 p-5 transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <BookOpenIcon className="size-6 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="block font-heading font-semibold">Read the full guide</span>
              <span className="block text-sm text-muted-foreground">
                Every option, host CUPS, keys and relays, in the README on GitHub.
              </span>
            </span>
          </a>
          <p className="text-sm text-muted-foreground">
            Then sign in here as the owner, open <strong className="text-foreground">Accounts</strong>, add the npubs
            that may print, and give yourself a printer too. More in the{' '}
            <a className="font-medium text-primary underline-offset-4 hover:underline" href={README_URL}>
              README
            </a>
            .
          </p>
        </div>
      </div>
    </Section>
  );
}
