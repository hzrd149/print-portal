# Print Portal website

The public landing site and the full Print Portal web app: print, follow your jobs and, for admins and the owner, run the server. It talks to the same ContextVM print server as the napplet and the VR portal, through `@print-portal/client`. See [`PLAN.md`](./PLAN.md) for the roadmap.

## Run it

```bash
bun install                  # at the repository root
bun run website:dev              # http://localhost:5190
bun run website:build            # website/dist/
bun run website:test             # Vitest (jsdom) and Testing Library
bun run --cwd website lint   # oxlint
```

`WEB_BASE` sets the public path for hosting under a subfolder, for example `WEB_BASE=/napplet-print-portal/ bun run website:build` for GitHub Pages. `VITE_PORT` changes the dev port.

## Layout

- `src/routes.tsx`: the route table. `/` (landing) and `/connect#server=<nprofile>` use `layouts/SiteLayout.tsx`; `/app/*` uses `layouts/AppLayout.tsx`.
- `src/routes/<feature>/`: one folder per feature: `print`, `jobs` (jobs and usage), `admin` (dashboard, all jobs, printers, audit log, owner-only accounts), `servers`, `settings`, `landing`, `connect`.
- `src/providers/`: `AppProviders` (TanStack Query, applesauce `EventStore` and accounts, theme, servers, sign-in dialog).
- `src/lib/`: `nostr.ts` (the one applesauce context, accounts saved under `print-portal-web:*`), `servers.ts` (saved servers), `connections.ts` (one signed-in `PrintClient` per server), `errors.ts` (kind error messages), `theme.ts`.
- `src/hooks/`: `useServers` (`useServer`, `useServerList`, `useServerClients`), `useTool` (TanStack Query over CVM tools), `useProfile`, `useTheme`, `useSignIn`, `useObservableValue`.
- `src/lib/print/` and `src/components/print/`: the print screen. `tray.ts` holds the batch tray and its submit queue (`queue.ts`, at most `max_pending_uploads` per server), `pages.ts` the page-range selection and N-up sheet maths, `note.ts` the quick-note PDF (pdf-lib), `pdf.ts` the lazy pdf.js previews, `stage.ts` staging and `/app?reprint=<server>:<job>`, `shared.ts` the files the service worker receives.
- `src/sw.ts`: the service worker (vite-plugin-pwa, `injectManifest`): offline app shell and the Web Share Target, which stores shared files and opens `/app?share=<id>`. The manifest lives in `vite.config.ts`; its icons are in `public/`.
- `src/components/`: `ui/` (shadcn, style `base-vega`), `app/` (shell, nav, page header, empty states), `auth/` (sign-in), `nostr/` (avatars and names), `servers/`, `brand/`, `theme/`.

Add shadcn components with `bunx --bun shadcn@latest add <name>`. With the React Compiler on, never call applesauce's `use$` directly; use `useObservableValue`.
