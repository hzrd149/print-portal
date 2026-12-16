# Shared client

- Keep the core and `/napplet` adapter portable: no imports from sibling workspaces or runtime SDKs. Use relative `.ts` imports, erasable TypeScript (Node strips types), and explicit types on exports for JSR.
- List public exports individually in `jsr.json` and keep them in sync with `package.json`. Bump both versions with `../server/package.json` and the default `clientVersion` in `src/nostr.ts`.
- From the root, run `bun run client:smoke` (Node and Deno) and `bun run client:check:jsr` (publish dry run). Docker CI runs both separately from `verify`.
