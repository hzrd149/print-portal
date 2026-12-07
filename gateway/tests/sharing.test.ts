import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrinterSharing } from '../src/sharing';
import type { IppCore } from '../src/ipp';
import { decodeIppResponse, encodeIppRequest, getAttribute, IppOperation, IppTag } from '@pnosolutions/ipp-core';

test.skipIf(!Bun.which('openssl'))(
  'LAN printing requires TLS and credentials, survives restart and switches off',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gateway-sharing-'));
    const host = '127.0.0.1';
    const reserve = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
    const port = reserve.port!;
    await reserve.stop(true);
    const core: IppCore = {
      snapshot: () => ({
        printers: [
          {
            id: 'office',
            name: 'Office',
            enabled: true,
            ready: true,
            maxBytes: 1024,
            capabilities: null,
            formats: ['application/pdf'],
          },
        ],
        jobs: [],
      }),
      getJob: () => undefined,
      submit: () => 42,
      cancelJob: () => {},
    };
    const start = () => new PrinterSharing(dir, port, core, () => [host]);
    let sharing = start();
    try {
      expect(sharing.snapshot().origin).toBe('');
      expect(() => sharing.set('0.0.0.0')).toThrow();
      const password = sharing.set(host)!;
      const cert = sharing.publicCertificate()!;
      expect(sharing.snapshot().origin).toBe(`ipps://${host}:${port}`);
      const url = `https://${host}:${port}/printers/missing`;
      const options = { tls: { ca: cert }, keepalive: false } as const;
      expect((await fetch(url, options)).status).toBe(401);
      const authorized = () =>
        fetch(url, {
          ...options,
          method: 'POST',
          headers: {
            'Content-Type': 'application/ipp',
            Authorization: `Basic ${Buffer.from(`print:${password}`).toString('base64')}`,
          },
        });
      expect((await authorized()).status).toBe(404);
      const printer = `${sharing.snapshot().origin}/printers/office`;
      const job = encodeIppRequest({
        operation: IppOperation.PrintJob,
        requestId: 1,
        groups: [
          {
            tag: IppTag.OperationAttributes,
            attributes: [
              { tag: IppTag.Charset, name: 'attributes-charset', value: 'utf-8' },
              { tag: IppTag.NaturalLanguage, name: 'attributes-natural-language', value: 'en' },
              { tag: IppTag.Uri, name: 'printer-uri', value: printer },
            ],
          },
        ],
        data: Buffer.from('%PDF-1.4\n'),
      });
      const printed = await fetch(printer.replace('ipps:', 'https:'), {
        ...options,
        method: 'POST',
        body: job,
        headers: {
          'Content-Type': 'application/ipp',
          Authorization: `Basic ${Buffer.from(`print:${password}`).toString('base64')}`,
        },
      });
      const result = decodeIppResponse(await printed.bytes());
      expect(result.statusCode).toBe(0);
      expect(getAttribute(result, 'job-id')).toBe(42);
      sharing.close();
      sharing = start();
      expect(sharing.publicCertificate()).toBe(cert);
      expect((await authorized()).status).toBe(404);
      sharing.set('');
      expect(sharing.snapshot().origin).toBe('');
      await expect(authorized()).rejects.toThrow();
      sharing = start();
      expect(sharing.snapshot().origin).toBe('');
    } finally {
      sharing.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
