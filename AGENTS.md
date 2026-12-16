# Print Portal

## Run and verify

- Use the Bun version pinned in root `package.json` and install from the root with `bun install --frozen-lockfile`. Keep `bun run --bun` when adding scripts for Node-shebang tools. TypeScript 7 has no JS compiler API.
- Run one workspace with `bun run <workspace>:test`. For one server case, use `bun test server/tests/portal.test.ts -t "<name>"` (in-memory transport, fake CUPS). For a website component test, use `bun run --cwd website test <test-file>` (Vitest with happy-dom).
- Before committing, run `bun run verify`: guidance checks, six workspace test suites, type checks, then both napplet builds and the website build. For CUPS integration, `bun run server:test:cups` uses a private scheduler rather than a physical printer.
- Checks outside `verify`: Pages CI runs `bun run --cwd website lint`; Docker CI runs `bun run client:smoke` (Node and Deno) and `bun run client:check:jsr` (publish dry run). After napplet source or dependency changes, run the affected app's Chromium check: `bun run napplet:test:conformance` or `bun run letter-forge:test:conformance`.
- Commit each finished feature, fix, dependency bump or docs rewrite. This checkout is shared: inspect `git status` and `git diff --cached`, then `git commit --only -m "<message>" -- <your paths>`.

## Protocol and printing

- `server/src/index.ts` wires an outbound-only ContextVM server to SQLite and the local CUPS socket. The IPP and operator HTTP listeners belong to `gateway/`. To run a real server, set `OWNER` and `PRINTERS`; use one process per `DATA_DIR`.
- `server/src/cvm.ts` declares tool schemas and access levels; `server/src/portal.ts` owns policy and state. `_meta.clientPubkey` identifies a session. Resolve the actor through transport-authenticated identity or the legacy session binding, then check the allowlist. Even the owner needs a queue grant to print.
- Change a public tool, schema, limit or error in the same commit as `specs/cvm-print-portal.md`, `client/src/tools.ts` (including cache invalidation) and `website/src/build/context.md` (also published as `llms.txt`). `bun run test:guidance` checks these against each other.
- Use `@print-portal/client`’s `print()` and retain its `PrintState` across retries. A lost reply can mean the printer already has the job: the server records its UUID as `unknown` **before** the CUPS handoff. Retrying that UUID must never submit a second copy.
- Keep the client core and its `/napplet` adapter portable: no imports from sibling workspaces or runtime SDKs. Use relative `.ts` imports, erasable TypeScript and explicit types on exports. Keep `client/jsr.json` exports explicit and in sync with `client/package.json`; bump both versions with `server/package.json` and the default `clientVersion` in `client/src/nostr.ts`.

## Sandbox and shared UI

- For `napplet/` and `letter-forge/`, install the authoring skills with `bunx --bun skills add napplet/napplet`; see `docs/context-map.md` for capability boundaries. Use `@napplet/sdk`, OUTBOX first for Nostr, and handle missing optional domains. No direct network calls, browser storage or host DOM. Use buttons and Enter handlers: sandboxed `<form>` submissions silently fail.
- In both apps, `@/` resolves to **`website/src/`**. Share provider-free components and theme tokens; include imported components in Tailwind `@source` scanning. Edit each app's `src/naps.ts` for manifest capabilities; keep assets out of `public/` so `dist/` contains only `index.html`.
- Check napplet layouts at 200×160, 320×560, 900×600 and full screen in both themes. In Letter Forge, change `src/render/scene.ts` for layout shared by preview and PDF; both must draw at true size.
- In website components, use `useObservableValue` instead of applesauce’s `use$` so the React Compiler recognizes the hook. Gateway setup text shown in the website comes from `website/src/components/gateway/steps.ts`; update it with `gateway/README.md` when commands, ports or operator labels change.
- Edit icon masters at `website/src/components/brand/icon.svg` or `letter-forge/assets/icon.svg`, then run `bun scripts/icons.ts` (Inkscape and ImageMagick) and commit the generated assets.
