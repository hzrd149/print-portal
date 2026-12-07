import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { writePrivate } from './identity';
import { createIppHandler, type IppCore } from './ipp';

function lanAddresses() {
  return Object.values(networkInterfaces()).flatMap((interfaces) =>
    (interfaces ?? [])
      .filter(
        (i) => i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
      )
      .map((i) => i.address),
  );
}

function certificate(dataDir: string, address: string) {
  const dir = join(dataDir, `tls-${address}`);
  if (!existsSync(dir)) {
    const tmp = mkdtempSync(join(dataDir, 'new-tls-'));
    try {
      const result = Bun.spawnSync(
        [
          'openssl',
          'req',
          '-x509',
          '-newkey',
          'rsa:3072',
          '-sha256',
          '-nodes',
          '-keyout',
          join(tmp, 'key.pem'),
          '-out',
          join(tmp, 'cert.pem'),
          '-days',
          '365',
          '-subj',
          '/CN=Print Portal Gateway',
          '-addext',
          `subjectAltName=IP:${address}`,
          '-addext',
          'basicConstraints=critical,CA:FALSE',
          '-addext',
          'extendedKeyUsage=serverAuth',
        ],
        { stdout: 'ignore', stderr: 'ignore' },
      );
      if (result.exitCode !== 0) throw Error('Could not generate the LAN certificate');
      renameSync(tmp, dir);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) };
}

const digest = (authorization: string) => createHash('sha256').update(authorization).digest();

export class PrinterSharing {
  private listener?: Bun.Server<undefined>;
  private address = '';
  private error?: string;
  private readonly settings: string;

  constructor(
    private readonly dir: string,
    private readonly port: number,
    private readonly core: IppCore,
    private readonly interfaces = lanAddresses,
  ) {
    this.settings = join(dir, 'sharing.json');
    if (existsSync(this.settings)) {
      try {
        const { address, verifier } = JSON.parse(readFileSync(this.settings, 'utf8'));
        if (address) this.bind(address, verifier);
      } catch {
        this.error = 'Saved LAN sharing could not start. Choose a current interface to enable it again.';
      }
    }
  }

  snapshot() {
    return {
      address: this.address,
      addresses: this.interfaces(),
      error: this.error,
      origin: this.address ? `ipps://${this.address}:${this.port}` : '',
    };
  }

  private bind(address: string, verifier: string) {
    if (!this.interfaces().includes(address) || !/^[a-f0-9]{64}$/.test(verifier))
      throw Error('Invalid LAN configuration');
    const expected = Buffer.from(verifier, 'hex');
    const fetch = createIppHandler(this.core, `ipps://${address}:${this.port}`, (request) =>
      timingSafeEqual(expected, digest(request.headers.get('authorization') ?? '')),
    );
    this.listener = Bun.serve({
      hostname: address,
      port: this.port,
      tls: certificate(this.dir, address),
      development: false,
      fetch,
      error: () => new Response(null, { status: 500 }),
    });
    this.address = address;
  }

  set(address: string) {
    if (!address) {
      writePrivate(this.settings, '{}');
      this.close();
      this.error = undefined;
      return;
    }
    if (this.listener) throw Error('Switch to local only before changing the LAN address');
    const password = randomBytes(24).toString('base64url');
    const verifier = digest(`Basic ${Buffer.from(`print:${password}`).toString('base64')}`).toString('hex');
    this.bind(address, verifier);
    try {
      writePrivate(this.settings, JSON.stringify({ address, verifier }));
    } catch (error) {
      this.close();
      throw error;
    }
    this.error = undefined;
    return password;
  }

  publicCertificate() {
    return this.address ? readFileSync(join(this.dir, `tls-${this.address}`, 'cert.pem'), 'utf8') : undefined;
  }

  close() {
    void this.listener?.stop(true);
    this.listener = undefined;
    this.address = '';
  }
}
