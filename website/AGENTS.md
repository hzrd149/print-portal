# Website

- From the root, run `bun run --cwd website test <test-file>` for one component suite (Vitest with happy-dom). Pages CI also runs `bun run --cwd website lint` separately from `verify`.
- Use `useObservableValue` instead of applesauce’s `use$` so the React Compiler recognizes the hook. Components shared with the napplets must work without website providers.
- Edit gateway setup text in `src/components/gateway/steps.ts`, shared by the landing page and in-app dialog. Keep commands and labels aligned with `../gateway/README.md`.
- `src/components/brand/icon.svg` is the master for the website, print napplet and gateway. From the root, run `bun scripts/icons.ts` (Inkscape and ImageMagick) and commit the generated assets.
- A reload reuses a CEP-75 sign-in: `src/lib/sessions.ts` keeps each session key's secret, its authorization `exp` and the server's CEP-75 advertisement in localStorage under `print-portal-web:sessions`, per server and account, and `sessionConnector` in `src/lib/connections.ts` passes them back to `nostrTransport` (`sessionKey`, `authorization.serverSupport`) until 5 minutes before expiry. Signing a kind-27519 authorization (or a renewal) stores it, a `logout` call forgets it, and removed accounts lose theirs (`src/lib/nostr.ts`). The secret is only a session key with a server grant of at most 24 hours; never store one in the napplets or the gateway.
