# Print server

- `src/index.ts` wires the outbound-only ContextVM server to SQLite and the local CUPS socket. For a live server set `OWNER` and `PRINTERS`; run only one process per `DATA_DIR`.
- `src/cvm.ts` declares tool schemas and access levels; `src/portal.ts` owns policy and state. `_meta.clientPubkey` identifies a session. Resolve the actor through the transport-authenticated identity or legacy session binding, then check the allowlist. Even the owner needs a queue grant to print.
- From the root, run `bun test server/tests/portal.test.ts -t "<name>"` for one case with in-memory transport and fake CUPS. For CUPS integration, `bun run server:test:cups` uses a private scheduler.
