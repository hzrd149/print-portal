import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { npubEncode } from 'nostr-tools/nip19';
import { PrintClient, print, type PrintState, type ProofSigner, type Transport } from '@print-portal/client';
import { nostrTransport, type NostrTransportOptions } from '@print-portal/client/nostr';
import { blossomUploader } from '@print-portal/client/blossom';
import { parseServerAddress, type ServerRef } from '@print-portal/client/address';
import { sniffFormat } from '@print-portal/client/formats';
import { MAX_BYTES, TERMINAL_JOB_STATUSES, type Job } from '@print-portal/client/protocol';
import {
  NO_CAPABILITIES,
  checkOptions,
  type PrintCapabilities,
  type PrintOptions,
} from '@print-portal/client/print-options';
import { Identity, privateDir, startPairing, writePrivate } from './identity';

type Remote = Pick<PrintClient, 'pubkey' | 'printers' | 'upload' | 'submit' | 'job' | 'cancel'> & {
  close(): Promise<void>;
};
type Connect = (server: ServerRef, signer: ProofSigner) => Promise<Remote>;
interface Connection {
  client: Promise<Remote>;
  users: number;
  retired: boolean;
}

/**
 * Signs in to a remote server as the gateway identity: CEP-75 with that same
 * signer when the server supports it, else the legacy login proof. `open`
 * defaults to `nostrTransport`; tests pass a fake.
 */
export function remoteConnector(
  open: (
    server: ServerRef,
    options: NostrTransportOptions,
  ) => Promise<Omit<Transport, 'close'> & { close(): Promise<void> }> = nostrTransport,
): Connect {
  return async (server, signer) => {
    const transport = await open(server, { clientName: 'print-portal-gateway', authorization: { signer } });
    const client = new PrintClient(server, transport, signer);
    try {
      await client.login();
    } catch (error) {
      await transport.close().catch(() => {});
      throw error;
    }
    return Object.assign(client, { close: () => client.logout() });
  };
}

const connect: Connect = remoteConnector();

export interface GatewayJob {
  id: number;
  uuid: string;
  printerId: string;
  status: string;
  reason: string | null;
  created: number;
}

interface StoredJob extends GatewayJob {
  options: string;
  digest: string;
  attempted: number;
  confirmed: number;
  cancelling: number;
}

interface StoredPrinter {
  id: string;
  server: string;
  queue: string;
  name: string;
  enabled: number;
  ready: number;
  formats: string;
  capabilities: string;
  maxBytes: number;
}

interface StoredServer {
  pubkey: string;
  name: string;
  relays: string;
  error: string | null;
}

const active = `status NOT IN ('${TERMINAL_JOB_STATUSES.join("','")}')`;
const jobFields = 'id,uuid,printerId,status,reason,created';
const spoolLimit = 128 * 1024 * 1024;
const jobLimit = 50 * 1024 * 1024;
/** Thrown from `print()`'s state hook to stop before the next step (a cancel, a disabled printer, shutdown). */
class Halt extends Error {}
const reason = (error: unknown) => (error instanceof Error ? error.message.slice(0, 400) : 'Gateway operation failed');

export class GatewayCore {
  readonly dataDir: string;
  private readonly db: Database;
  private readonly spool: string;
  private readonly keyPath: string;
  private identity: Identity;
  private pairing?: {
    id: string;
    credential?: string;
    controller: AbortController;
    timer: ReturnType<typeof setTimeout>;
  };
  private readonly refreshes = new Map<string, Promise<void>>();
  private readonly connections = new Map<string, Connection>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private readonly workers = new Map<string, Promise<void>>();
  private readonly waiting = new Set<string>();
  private rotating = false;
  private closing = false;

  constructor(
    dataDir: string,
    private readonly openRemote: Connect = connect,
  ) {
    if (process.platform !== 'linux') throw Error('The gateway currently requires Linux credential storage');
    this.dataDir = resolve(dataDir);
    privateDir(this.dataDir);
    this.spool = join(this.dataDir, 'spool');
    privateDir(this.spool);
    this.keyPath = join(this.dataDir, 'identity.json');
    const state = join(this.dataDir, 'gateway.sqlite');
    const existing = existsSync(state);
    if (existing && !lstatSync(state).isFile()) throw Error('Expected a regular gateway database');
    this.db = new Database(state, { create: true });
    try {
      this.db.exec(`PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;
        CREATE TABLE IF NOT EXISTS installation(initialized INTEGER PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS servers(pubkey TEXT PRIMARY KEY,name TEXT NOT NULL,relays TEXT NOT NULL,error TEXT);
        CREATE TABLE IF NOT EXISTS printers(id TEXT PRIMARY KEY,server TEXT NOT NULL,queue TEXT NOT NULL,name TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0,ready INTEGER NOT NULL DEFAULT 0,formats TEXT NOT NULL,capabilities TEXT NOT NULL,
          maxBytes INTEGER NOT NULL,UNIQUE(server,queue));
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,uuid TEXT NOT NULL UNIQUE,printerId TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',reason TEXT,created INTEGER NOT NULL DEFAULT(unixepoch()),options TEXT NOT NULL,
          size INTEGER NOT NULL,digest TEXT NOT NULL,attempted INTEGER NOT NULL DEFAULT 0,confirmed INTEGER NOT NULL DEFAULT 0,
          cancelling INTEGER NOT NULL DEFAULT 0);
        UPDATE printers SET ready=0;`);
      // Only a new installation creates a credential. Losing it is a hard error.
      if (!existsSync(this.keyPath)) {
        const temp = `${this.keyPath}.tmp`;
        if (existsSync(temp) && !this.db.query('SELECT 1 FROM installation').get()) {
          // First-ever install crashed between flushing and renaming its key.
          // Restore those exact credential bytes; never generate a replacement.
          Identity.load(temp);
          renameSync(temp, this.keyPath);
        } else if (!existing) Identity.local().save(this.keyPath);
      }
      this.identity = Identity.load(this.keyPath);
      this.db.run('INSERT OR IGNORE INTO installation VALUES(1)');
      rmSync(`${this.keyPath}.tmp`, { force: true });
      this.cleanSpool();
    } catch (error) {
      this.db.close();
      throw error;
    }
    this.timers.push(
      setInterval(() => this.refreshAll(), 60_000),
      setInterval(() => this.work(), 10_000),
    );
    this.refreshAll();
    this.work();
  }

  private cleanSpool() {
    const needed = new Set(
      this.db
        .query<{ uuid: string }, []>(`SELECT uuid FROM jobs WHERE confirmed=0 AND cancelling=0 AND ${active}`)
        .all()
        .flatMap(({ uuid }) => [uuid, `${uuid}.blob`]),
    );
    for (const file of readdirSync(this.spool)) {
      if (/^[\da-f-]{36}(\.blob)?(\.tmp)?$/.test(file) && !needed.has(file))
        rmSync(join(this.spool, file), { force: true });
    }
  }

  private checkOpen() {
    if (this.closing || this.rotating) throw Error('Gateway is paused');
  }

  private servers() {
    return this.db
      .query<StoredServer, []>('SELECT * FROM servers ORDER BY name,pubkey')
      .all()
      .map((s) => ({ ...s, relays: JSON.parse(s.relays) as string[] }));
  }

  private printers() {
    return this.db
      .query<StoredPrinter, []>('SELECT * FROM printers ORDER BY name,id')
      .all()
      .map((p) => ({
        ...p,
        enabled: !!p.enabled,
        ready: !!p.ready,
        formats: JSON.parse(p.formats) as string[],
        capabilities: JSON.parse(p.capabilities) as PrintCapabilities | null,
      }));
  }

  snapshot() {
    return {
      dataDir: this.dataDir,
      npub: npubEncode(this.identity.pubkey),
      servers: this.servers().map((server) => ({ ...server, refreshing: this.refreshes.has(server.pubkey) })),
      printers: this.printers(),
      jobs: this.db.query<GatewayJob, []>(`SELECT ${jobFields} FROM jobs ORDER BY id DESC LIMIT 500`).all(),
    };
  }

  async addServer(address: string, name: string) {
    this.checkOpen();
    const { pubkey, relays } = parseServerAddress(address);
    if (this.refreshes.has(pubkey)) throw Error('Server refresh already in progress');
    const previous = this.servers().find((server) => server.pubkey === pubkey);
    const retired =
      previous && JSON.stringify(previous.relays) !== JSON.stringify(relays) ? this.retire(pubkey) : undefined;
    this.db.run(
      `INSERT INTO servers(pubkey,name,relays) VALUES(?,?,?) ON CONFLICT(pubkey) DO UPDATE
      SET name=excluded.name,relays=excluded.relays`,
      [pubkey, name.trim() || pubkey, JSON.stringify(relays)],
    );
    await Promise.all([this.refresh(pubkey), retired]);
  }

  renameServer(server: string, name: string) {
    this.checkOpen();
    if (!name.trim()) throw Error('Enter a server name');
    if (!this.db.run('UPDATE servers SET name=? WHERE pubkey=?', [name.trim(), server]).changes)
      throw Error('Unknown server');
  }

  async removeServer(server: string): Promise<boolean> {
    this.checkOpen();
    const removed = this.db.transaction(() => {
      const queues = 'SELECT id FROM printers WHERE server=?';
      if (this.db.query(`SELECT 1 FROM jobs WHERE ${active} AND printerId IN (${queues}) LIMIT 1`).get(server))
        return false;
      this.db.run('DELETE FROM printers WHERE server=?', [server]);
      this.db.run('DELETE FROM servers WHERE pubkey=?', [server]);
      return true;
    })();
    if (removed) {
      // An outstanding discovery must not restore removed queues, even after re-pairing.
      this.refreshes.delete(server);
      await this.retire(server);
    }
    return removed;
  }

  refresh(server: string) {
    this.checkOpen();
    const pending = this.refreshes.get(server);
    if (pending) return pending;
    const current = (): boolean => this.refreshes.get(server) === task;
    const task = this.discover(server, current).finally(() => {
      if (current()) this.refreshes.delete(server);
    });
    this.refreshes.set(server, task);
    return task;
  }

  private refreshAll() {
    if (this.closing || this.rotating) return;
    for (const { pubkey } of this.servers()) void this.refresh(pubkey).catch(() => {});
  }

  private async retire(server: string, entry = this.connections.get(server)) {
    if (!entry || entry.retired) return;
    if (this.connections.get(server) === entry) this.connections.delete(server);
    entry.retired = true;
    if (entry.users === 0) await entry.client.then((client) => client.close()).catch(() => {});
  }

  private async withRemote<T>(server: string, run: (remote: Remote) => Promise<T>) {
    let entry = this.connections.get(server);
    if (!entry) {
      const ref = this.servers().find((s) => s.pubkey === server);
      if (!ref) throw Error('Unknown server');
      entry = { client: this.openRemote(ref, this.identity.signer), users: 0, retired: false };
      this.connections.set(server, entry);
    }
    entry.users++;
    try {
      return await run(await entry.client);
    } catch (error) {
      await this.retire(server, entry);
      throw error;
    } finally {
      if (--entry.users === 0 && entry.retired) await entry.client.then((client) => client.close()).catch(() => {});
    }
  }

  private async discover(server: string, current: () => boolean) {
    try {
      const list = await this.withRemote(server, (remote) => remote.printers());
      if (!current()) return;
      this.db.transaction(() => {
        this.db.run('UPDATE printers SET ready=0 WHERE server=?', [server]);
        for (const queue of list.printers) {
          const formats = (list.formats[queue] ?? ['application/pdf']).filter((m) => m === 'application/pdf');
          this.db.run(
            `INSERT INTO printers(id,server,queue,name,ready,formats,capabilities,maxBytes) VALUES(?,?,?,?,?,?,?,?)
            ON CONFLICT(server,queue) DO UPDATE SET ready=excluded.ready,formats=excluded.formats,
            capabilities=excluded.capabilities,maxBytes=excluded.maxBytes`,
            [
              crypto.randomUUID(),
              server,
              queue,
              queue,
              formats.length ? 1 : 0,
              JSON.stringify(formats),
              JSON.stringify(list.options[queue] ?? null),
              Math.min(jobLimit, Math.max(MAX_BYTES, list.maxBlobBytes || 0)),
            ],
          );
        }
        this.db.run('UPDATE servers SET error=NULL WHERE pubkey=?', [server]);
      })();
    } catch (error) {
      if (!current()) return;
      this.db.run('UPDATE printers SET ready=0 WHERE server=?', [server]);
      this.db.run('UPDATE servers SET error=? WHERE pubkey=?', [reason(error), server]);
      throw error;
    }
  }

  configurePrinter(id: string, enabled: boolean, name: string) {
    this.checkOpen();
    if (!name.trim()) throw Error('Enter a printer name');
    if (!this.db.run('UPDATE printers SET enabled=?,name=? WHERE id=?', [+enabled, name.trim(), id]).changes)
      throw Error('Unknown printer');
  }

  startIdentityPairing() {
    this.checkOpen();
    this.cancelIdentityPairing();
    const controller = new AbortController();
    const { uri, credential } = startPairing(controller.signal);
    const id = crypto.randomUUID();
    this.pairing = { id, controller, timer: setTimeout(() => this.cancelIdentityPairing(), 300_000) };
    void credential.then(
      (key) => {
        if (this.pairing?.id === id) this.pairing.credential = key;
      },
      () => {
        if (this.pairing?.id === id) this.cancelIdentityPairing();
      },
    );
    return { uri, id };
  }

  cancelIdentityPairing() {
    if (!this.pairing) return;
    clearTimeout(this.pairing.timer);
    this.pairing.controller.abort();
    this.pairing = undefined;
  }

  async finishIdentityPairing(id: string) {
    if (!this.pairing || this.pairing.id !== id) throw Error('Pairing expired or cancelled');
    if (!this.pairing.credential) return false;
    await this.replaceIdentity(this.pairing.credential, this.pairing.controller.signal);
    return true;
  }

  async replaceIdentity(secret?: string, pairingSignal?: AbortSignal) {
    this.checkOpen();
    if (this.refreshes.size || this.workers.size || this.db.query(`SELECT 1 FROM jobs WHERE ${active} LIMIT 1`).get())
      throw Error('Wait for all jobs and gateway operations to finish before replacing the identity');
    this.rotating = true;
    try {
      const next = secret === undefined ? Identity.local() : await Identity.imported(secret.trim());
      try {
        pairingSignal?.throwIfAborted();
        this.db.run('UPDATE printers SET ready=0,enabled=0');
        next.save(this.keyPath);
      } catch (error) {
        await next.close();
        throw error;
      }
      const previous = this.identity;
      this.identity = next;
      this.cancelIdentityPairing();
      await Promise.all([...this.connections.keys()].map((server) => this.retire(server)));
      await previous.close();
    } finally {
      this.rotating = false;
    }
    this.refreshAll();
  }

  async submit(printerId: string, bytes: Uint8Array, options: PrintOptions): Promise<number> {
    this.checkOpen();
    const printer = this.printers().find((p) => p.id === printerId);
    if (!printer?.enabled || !printer.ready) throw Error('Printer is not accepting jobs');
    if (!bytes.length || bytes.length > printer.maxBytes) throw Error('Document exceeds the printer size limit');
    if (sniffFormat(bytes) !== 'application/pdf') throw Error('A PDF document is required');
    const checked = checkOptions(options, printer.capabilities ?? NO_CAPABILITIES);
    const usage = this.db
      .query<{ bytes: number; count: number }, []>(
        `SELECT COALESCE(SUM(CASE WHEN confirmed=0 AND cancelling=0 THEN size ELSE 0 END),0) AS bytes,COUNT(*) AS count FROM jobs WHERE ${active}`,
      )
      .get()!;
    if (usage.bytes + bytes.length > spoolLimit || usage.count >= 128) throw Error('Gateway spool is full');
    const uuid = crypto.randomUUID();
    writePrivate(join(this.spool, uuid), bytes);
    let id: number;
    try {
      id = Number(
        this.db.run('INSERT INTO jobs(uuid,printerId,size,digest,options) VALUES(?,?,?,?,?)', [
          uuid,
          printerId,
          bytes.length,
          createHash('sha256').update(bytes).digest('hex'),
          JSON.stringify(checked),
        ]).lastInsertRowid,
      );
    } catch (error) {
      this.removeBytes(uuid);
      throw error;
    }
    this.work(printer.server);
    return id;
  }

  getJob(id: number) {
    return this.db.query<GatewayJob, [number]>(`SELECT ${jobFields} FROM jobs WHERE id=?`).get(id) ?? undefined;
  }

  listJobs(printerId: string, which: 'all' | 'not-completed' | 'completed', limit?: number) {
    const filter = which === 'all' ? '' : which === 'completed' ? ` AND NOT (${active})` : ` AND ${active}`;
    return this.db
      .query<GatewayJob, [string, number]>(
        `SELECT ${jobFields} FROM jobs WHERE printerId=?${filter} ORDER BY id DESC LIMIT ?`,
      )
      .all(printerId, limit && limit > 0 ? limit : -1);
  }

  countActiveJobs(printerId: string) {
    return this.db
      .query<{ count: number }, [string]>(`SELECT COUNT(*) AS count FROM jobs WHERE printerId=? AND ${active}`)
      .get(printerId)!.count;
  }

  async cancelJob(id: number) {
    this.checkOpen();
    const job = this.stored(id);
    if (!job) throw Error('Unknown job');
    if (!TERMINAL_JOB_STATUSES.includes(job.status)) {
      if (!job.attempted) {
        this.db.run("UPDATE jobs SET status='cancelled',reason=NULL WHERE id=?", [id]);
        this.removeBytes(job.uuid);
      } else {
        this.db.run("UPDATE jobs SET cancelling=MAX(1,cancelling),reason='Cancellation requested' WHERE id=?", [id]);
        this.removeBytes(job.uuid);
        this.work(this.printers().find((p) => p.id === job.printerId)!.server);
      }
    }
    return this.getJob(id);
  }

  private stored(id: number) {
    return this.db.query<StoredJob, [number]>('SELECT * FROM jobs WHERE id=?').get(id);
  }

  private removeBytes(uuid: string) {
    for (const suffix of ['', '.blob']) rmSync(join(this.spool, uuid + suffix), { force: true });
  }

  private work(server?: string) {
    if (this.closing || this.rotating) return;
    if (server) this.waiting.add(server);
    else {
      for (const row of this.db
        .query<{ server: string }, []>(
          `SELECT DISTINCT p.server FROM jobs j JOIN printers p ON p.id=j.printerId WHERE ${active}`,
        )
        .all())
        this.waiting.add(row.server);
    }
    this.dispatch();
  }

  private dispatch() {
    if (this.closing || this.rotating) return;
    for (const server of this.waiting) {
      if (this.workers.size >= 8) break;
      if (this.workers.has(server)) continue;
      this.waiting.delete(server);
      const worker = this.workServer(server).finally(() => {
        this.workers.delete(server);
        this.dispatch();
      });
      this.workers.set(server, worker);
    }
  }

  private async workServer(server: string) {
    const jobs = this.db
      .query<{ id: number }, [string]>(
        `SELECT j.id FROM jobs j JOIN printers p ON p.id=j.printerId WHERE p.server=? AND ${active} ORDER BY j.id`,
      )
      .all(server);
    for (const { id } of jobs) {
      if (this.closing) break;
      try {
        await this.advance(id);
      } catch (error) {
        this.db.run(`UPDATE jobs SET reason=? WHERE id=? AND ${active}`, [reason(error), id]);
      }
    }
  }

  private async advance(id: number) {
    const job = this.stored(id)!;
    if (TERMINAL_JOB_STATUSES.includes(job.status)) return;
    const printer = this.printers().find((p) => p.id === job.printerId)!;
    if (!job.attempted && (!printer.enabled || !printer.ready)) return;
    await this.withRemote(printer.server, async (remote) => {
      if (job.attempted) {
        try {
          const requestCancel = this.stored(id)!.cancelling === 1;
          const result = requestCancel ? await remote.cancel(job.uuid) : await remote.job(job.uuid);
          this.confirm(job, printer.queue, result);
          if (requestCancel && result.status !== 'unknown')
            this.db.run('UPDATE jobs SET cancelling=2 WHERE id=?', [id]);
          return;
        } catch (error) {
          if (reason(error) !== 'Job unavailable' || job.confirmed) throw error;
          if (this.stored(id)!.cancelling) {
            this.db.run(
              "UPDATE jobs SET reason='Cancellation unconfirmed: the remote server has no record of this handoff. Check the printer.' WHERE id=?",
              [id],
            );
            return;
          }
        }
      }
      const maySend = () => {
        const current = this.stored(id)!;
        const mapping = this.printers().find((p) => p.id === job.printerId)!;
        return (
          !this.closing &&
          mapping.enabled &&
          mapping.ready &&
          !current.cancelling &&
          !TERMINAL_JOB_STATUSES.includes(current.status)
        );
      };
      if (!maySend()) return;
      const path = join(this.spool, job.uuid);
      const bytes = readFileSync(path);
      if (createHash('sha256').update(bytes).digest('hex') !== job.digest)
        throw Error('Spool document checksum mismatch');
      // The encrypted copy of a large document, kept so a retry does not upload it again.
      const blobPath = path + '.blob';
      let last: PrintState = {
        id: job.uuid,
        uploaded: false,
        blob: existsSync(blobPath) ? JSON.parse(readFileSync(blobPath, 'utf8')) : undefined,
      };
      try {
        const result = await print(
          remote,
          { id: job.uuid, bytes: new Uint8Array(bytes), digest: job.digest },
          {
            printer: printer.queue,
            options: JSON.parse(job.options),
            uploader: blossomUploader({ servers: ['https://blossom.primal.net'], signer: this.identity.signer }),
            onState: (state) => {
              const prev = last;
              last = state;
              if (state.blob && !prev.blob) {
                if (!maySend()) throw new Halt();
                writePrivate(blobPath, JSON.stringify(state.blob));
              }
              if (state.attempt && !prev.attempt) {
                if (!maySend()) throw new Halt();
                // Persist the ambiguous handoff before the RPC. Every subsequent attempt
                // checks this UUID first; a confirmed job is only ever polled/cancelled.
                this.db.run("UPDATE jobs SET attempted=1,status='unknown' WHERE id=?", [id]);
              }
            },
          },
        );
        this.confirm(job, printer.queue, result);
      } catch (error) {
        if (error instanceof Error && error.cause instanceof Halt) return;
        // These are explicit pre-handoff refusals from the protocol. Transport
        // failures (including timeouts) never establish rejection.
        const message = reason(error);
        if (message === 'Printer settings are unavailable; try again' && !job.attempted) {
          const cancelled = !!this.stored(id)!.cancelling;
          this.db.run('UPDATE jobs SET attempted=0,status=?,reason=? WHERE id=?', [
            cancelled ? 'cancelled' : 'pending',
            cancelled ? null : message,
            id,
          ]);
          if (cancelled) this.removeBytes(job.uuid);
          return;
        }
        if (
          ![
            'Daily job quota reached',
            'Printer access denied',
            `${printer.queue} cannot print this file type`,
            'This printer cannot print borderless',
            'Choose a paper size to print borderless',
          ].includes(message) &&
          !/^Copies must be between 1 and \d+$|^This printer does not support (that |page ranges$)/.test(message)
        )
          throw error;
        if (job.attempted) throw error; // An earlier timed-out RPC could still be completing.
        const cancelled = !!this.stored(id)!.cancelling;
        this.db.run('UPDATE jobs SET status=?,reason=? WHERE id=?', [
          cancelled ? 'cancelled' : 'rejected',
          message,
          id,
        ]);
        this.removeBytes(job.uuid);
      }
    });
  }

  private confirm(job: StoredJob, queue: string, result: Job) {
    if (result.id !== job.uuid || result.printer !== queue || result.owner !== this.identity.pubkey)
      throw Error('Unexpected remote job identity');
    this.db.run('UPDATE jobs SET confirmed=1,status=?,reason=? WHERE id=?', [
      result.status,
      result.reason ?? null,
      job.id,
    ]);
    this.removeBytes(job.uuid);
  }

  async close() {
    if (this.rotating) throw Error('Identity replacement in progress');
    this.closing = true;
    this.cancelIdentityPairing();
    for (const timer of this.timers) clearInterval(timer);
    await Promise.allSettled([...this.refreshes.values(), ...this.workers.values()]);
    await Promise.all([...this.connections.keys()].map((server) => this.retire(server)));
    await this.identity.close();
    this.db.close();
  }
}
