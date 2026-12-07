// A fake print server for the jobs tests: answers CVM tools from a table.
import type { Link } from '@print-portal/client/cvm';
import type { Connector } from '@/lib/connections';
import type { Job, JobStats } from '../../../../napplet/src/protocol';

export interface FakeServer {
  jobs: Job[];
  stats?: JobStats;
  calls: { name: string; args: Record<string, unknown> }[];
}

const session = 'd'.repeat(64);

/** A connector whose servers answer from `servers[pubkey]`; jobs_cancel flips a job to `cancelled`. */
export function fakeConnector(servers: Record<string, FakeServer>, user: string): Connector {
  return async (ref) => {
    const s = servers[ref.pubkey];
    const answer = (name: string, args: Record<string, unknown>): unknown => {
      s.calls.push({ name, args });
      switch (name) {
        case 'auth_challenge':
          return { session, challenge: 'x', server: ref.pubkey };
        case 'login':
          return { pubkey: user, admin: 0, owner: 0, enabled: 1, printers: 'office', daily_jobs: 10 };
        case 'printers_list':
          return { printers: ['office'], formats: { office: ['application/pdf'] }, options: {}, max_blob_bytes: 0 };
        case 'jobs_list':
          return { jobs: s.jobs.slice(Number(args.offset ?? 0), Number(args.offset ?? 0) + 50) };
        case 'jobs_get': {
          const job = s.jobs.find((j) => j.id === args.id);
          if (!job) throw Error('Job unavailable');
          return job;
        }
        case 'jobs_cancel': {
          const job = s.jobs.find((j) => j.id === args.id);
          if (!job) throw Error('Job unavailable');
          job.status = 'cancelled';
          return job;
        }
        case 'jobs_stats':
          return s.stats;
        default:
          return {};
      }
    };
    const client = {
      callTool: async ({ name, arguments: args }: { name: string; arguments?: Record<string, unknown> }) => {
        try {
          const result = answer(name, args ?? {});
          return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (e) {
          return { isError: true, content: [{ type: 'text', text: (e as Error).message }] };
        }
      },
      close: async () => {},
    } as unknown as Link['client'];
    return { client, session, close: () => client.close() } satisfies Link;
  };
}
