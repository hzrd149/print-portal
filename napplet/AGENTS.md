# Print napplet

- Install the authoring skills with `bunx --bun skills add napplet/napplet`. See the [capability map](../docs/context-map.md) and [authoring checklist](../docs/authoring-checklist.md) for SDK boundaries and frame sizes to check in both themes.
- Use `@napplet/sdk` for shell capabilities, OUTBOX first for Nostr, and handle missing optional domains. No direct network calls, browser storage or host DOM. Use buttons and Enter handlers: sandboxed `<form>` submissions silently fail.
- `@/` resolves to `../website/src/`. Import provider-free components and theme tokens; add shared components to Tailwind `@source` scanning in `src/styles.css`.
- Edit `src/naps.ts` for manifest capabilities. Keep assets out of `public/`: `dist/` must contain only `index.html`. After source or dependency changes, run `bun run napplet:test:conformance` from the root (real Chromium).
