import { randomBytes } from 'node:crypto';
import { createAdminHandler, type AdminCore } from './admin.ts';
import { readConfig } from './config.ts';
import { GatewayCore } from './core.ts';
import { createIppHandler } from './ipp.ts';
import { PrinterSharing } from './sharing.ts';

const help = `Usage: bun gateway [options]
  --data-dir PATH   Store the identity, configuration and spool here
  --service         Use the system service data directory instead of desktop storage
  --ipp-port PORT   Loopback IPP port (default: 8631)
  --admin-port PORT Loopback operator portal port (default: 8632)
  -h, --help        Show this help`;

async function main() {
  const config = readConfig(process.argv.slice(2));
  if (!config) return console.log(help);
  process.umask(0o077);
  const hostname = '127.0.0.1';
  const ippOrigin = `ipp://${hostname}:${config.ippPort}`;
  const adminOrigin = new URL(`http://${hostname}:${config.adminPort}`).origin;
  const setupCode = randomBytes(24).toString('base64url');
  const core = new GatewayCore(config.dataDir);
  const sharing = new PrinterSharing(config.dataDir, config.ippPort, core);
  const adminCore: AdminCore = {
    snapshot() {
      const { npub, dataDir, servers, printers, jobs } = core.snapshot();
      const names = new Map(printers.map((p) => [p.id, p.name]));
      return {
        npub,
        dataDir,
        sharing: sharing.snapshot(),
        servers,
        printers: printers.map((p) => ({ ...p, uri: `${ippOrigin}/printers/${encodeURIComponent(p.id)}` })),
        jobs: jobs.map((j) => ({
          id: j.id,
          printer: names.get(j.printerId) ?? 'Removed printer',
          status: j.status,
          reason: j.reason,
          uuid: j.uuid,
          created: j.created,
        })),
      };
    },
    addServer: (address, name) => core.addServer(address, name),
    renameServer: (server, name) => core.renameServer(server, name),
    removeServer: (server) => core.removeServer(server),
    setSharing: (address) => sharing.set(address),
    publicCertificate: () => sharing.publicCertificate(),
    refresh: (server) => core.refresh(server),
    configurePrinter: (id, enabled, name) => core.configurePrinter(id, enabled, name),
    replaceIdentity: (secret) => core.replaceIdentity(secret),
    startIdentityPairing: () => core.startIdentityPairing(),
    finishIdentityPairing: (id) => core.finishIdentityPairing(id),
    cancelIdentityPairing: () => core.cancelIdentityPairing(),
    cancelJob: (id) => core.cancelJob(id),
  };
  const listeners: Bun.Server<undefined>[] = [];
  try {
    const options = {
      hostname,
      development: false,
      idleTimeout: 120,
      error: () => new Response('Gateway request failed', { status: 500 }),
    };
    listeners.push(Bun.serve({ ...options, port: config.ippPort, fetch: createIppHandler(core, ippOrigin) }));
    listeners.push(
      Bun.serve({
        ...options,
        port: config.adminPort,
        maxRequestBodySize: 16384,
        fetch: createAdminHandler(adminCore, adminOrigin, setupCode),
      }),
    );
    await new Promise<void>((resolve) => {
      const stop = () => {
        process.off('SIGTERM', stop);
        process.off('SIGINT', stop);
        resolve();
      };
      process.on('SIGTERM', stop);
      process.on('SIGINT', stop);
      console.log(
        `Operator portal: ${adminOrigin}\nTerminal setup code: ${setupCode}\nData directory: ${config.dataDir}`,
      );
    });
  } finally {
    sharing.close();
    await Promise.all(listeners.map((server) => server.stop()));
    await core.close();
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Gateway failed');
    process.exitCode = 1;
  });
}
