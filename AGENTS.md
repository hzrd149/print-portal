# Print Portal

Read the guide for each workspace you touch: [client](client/AGENTS.md), [server](server/AGENTS.md), [gateway](gateway/AGENTS.md), [website](website/AGENTS.md), [napplet](napplet/AGENTS.md), [letter-forge](letter-forge/AGENTS.md). Commands below run from the repository root.

## Run and verify

- Use the Bun version pinned in root `package.json` and install from the root with `bun install --frozen-lockfile`. Keep `bun run --bun` when adding scripts for Node-shebang tools. TypeScript 7 has no JS compiler API.
- Run one workspace with `bun run <workspace>:test`. Before committing, run `bun run verify`: guidance checks, six workspace test suites, type checks, then both napplet builds and the website build.
- Commit each finished feature, fix, dependency bump or docs rewrite. This checkout is shared: inspect `git status` and `git diff --cached`, then `git commit --only -m "<message>" -- <your paths>`.

## Protocol and printing

- Change a public tool, schema, limit or error in the same commit as `specs/cvm-print-portal.md`, `client/src/tools.ts` (including cache invalidation) and `website/src/build/context.md` (also published as `llms.txt`). `bun run test:guidance` checks these against each other.
- Use `@print-portal/client`’s `print()` and retain its `PrintState` across retries. A lost reply can mean the printer already has the job: the server records its UUID as `unknown` **before** the CUPS handoff. Retrying that UUID must never submit a second copy.
