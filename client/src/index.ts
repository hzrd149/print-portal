/**
 * `@print-portal/client`: a client for Print Portal servers, implementing
 * [the CVM interface](https://github.com/hzrd149/print-portal/blob/master/specs/cvm-print-portal.md).
 *
 * This core entry has no dependencies (WebCrypto only): `PrintClient` with
 * typed tool calls and automatic re-login, `prepare` and `fromBlob` to stage a
 * document, `print` (resumable uploads, never prints twice), `watchJob`, and
 * the protocol types and limits. Transports live in separate entries so a
 * bundle only pulls in what it uses: `./nostr` (ContextVM over relays),
 * `./napplet` (NAP-CVM in a napplet), `./blossom` (a Blossom blob uploader for
 * documents over 2 MiB) and `./address` (nprofile parsing).
 *
 * @example
 * ```ts
 * import { PrintClient, PrintError, prepare, watchJob } from "@print-portal/client";
 * import { nostrTransport } from "@print-portal/client/nostr";
 *
 * const client = new PrintClient(server, await nostrTransport(server), signer);
 * await client.login();
 * const { printers } = await client.printers();
 * try {
 *   const job = await client.print(await prepare(bytes), { printer: printers[0] });
 *   for await (const state of watchJob(client, job.id)) console.log(state.status, state.reason);
 * } catch (e) {
 *   if (e instanceof PrintError) console.log(e.kind, e.message);
 * }
 * ```
 *
 * @module
 */
export * from './protocol.ts';
export * from './formats.ts';
export * from './print-options.ts';
export * from './blob.ts';
export * from './tools.ts';
export * from './client.ts';
export * from './print.ts';
export * from './watch.ts';
export * from './errors.ts';
export * from './documents.ts';
export * from './jobs.ts';
