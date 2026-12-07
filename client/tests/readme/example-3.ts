import { MAX_BYTES, PDF, checkOptions, defaultOptions, describe, mib, type PrintOptions } from '@print-portal/client';
import type { PreparedDoc, PrintClient } from '@print-portal/client'; // context
declare const client: PrintClient; // context
declare const doc: PreparedDoc; // context

const { printers, formats, options, maxBlobBytes } = await client.printers();
const printer = printers[0];

// Every queue takes PDF; other formats only when its CUPS queue lists them.
const accepts = formats[printer] ?? [PDF];
if (!accepts.includes(doc.format.mime)) throw Error(`${printer} takes ${describe(accepts)}`);

// Over 2 MiB the document travels as an encrypted blob, up to the server's limit (0 = none).
if (doc.size > MAX_BYTES && doc.size > maxBlobBytes) throw Error(`${mib(doc.size)} is too large for this server`);

// Start from the queue's defaults, change only what it supports, and check early.
const caps = options[printer];
let settings: PrintOptions = {};
if (caps) {
  settings = { ...defaultOptions(caps), copies: 2 };
  if (caps.sides.supported.includes('two-sided-long-edge')) settings.sides = 'two-sided-long-edge';
  settings = checkOptions(settings, caps); // throws e.g. `Copies must be between 1 and 1`
}
