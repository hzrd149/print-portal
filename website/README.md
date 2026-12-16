# Print Portal website

The public landing site, the full Print Portal web app (print, follow your jobs and, for admins and the owner, run the server) and the VR print station at `/vr`. It talks to the same ContextVM print server as the napplet, through `@print-portal/client`.

## Run it

```bash
bun install                  # at the repository root
bun run website:dev              # http://localhost:5190
bun run website:build            # website/dist/
bun run website:test             # Vitest (happy-dom) and Testing Library, on Bun
bun run --cwd website lint   # oxlint
VR_HTTPS=1 bun run website:dev -- --host   # HTTPS on the LAN, for a VR headset
```

`WEB_BASE` sets the public path for hosting under a subfolder, for example `WEB_BASE=/print/ bun run website:build`; the default is `/`, which is how https://print-portal.ink/ is served. `VITE_PORT` changes the dev port. Route pages and the app layout are code-split in `src/routes.tsx`, and `vite.config.ts` splits the first load into vendor chunks, so the landing page does not download the app.

## The VR station

`/vr` is a cyberpunk WebXR print station for a Meta Quest, a SteamVR headset, a phone or a desktop (code in `src/vr/`). You stand on a glowing platform in a synthwave void. Documents in the print tray float as holographic shards on your left; drop one into the printer's intake slot, set it up on the settings panel and hit PRINT. The printed page slides out, and the job rides a conveyor belt as a status card. Throw a running job's card into the shredder to cancel it, or a finished one to archive it.

It is the same app, not a separate client: the accounts, saved servers, connections, cached tool results, print tray (staged files, settings, the send queue with its upload cap), local library and job notifications are shared with `/app`. Stage files in the app and enter VR to print them, or add files in VR (**+ LOAD FILE**, the gate's **Add files** and **Add a folder**, or drag and drop). Settings chosen in VR are the tray's batch settings; per-document settings made in the app still apply. No admin tools in VR.

Before entering, a 2D gate signs in (the app's sign-in panel, plus scanning a bunker:// QR code with the headset's cameras where the browser offers one), picks or adds a server, and offers **ENTER VR** (WebXR `immersive-vr`) or **ENTER 3D** (mouse and touch). When a print server asks to sign in again, or a large file needs the file host's approval, the station says "Approve the request on your signer".

WebXR and the camera need a secure context, so a headset needs HTTPS (or `localhost` through `adb reverse`). `VR_HTTPS=1` makes the dev server use a self-signed certificate (`@vitejs/plugin-basic-ssl`) and `-- --host` exposes it on the LAN; accept the certificate once in the headset browser. `/vr?server=nprofile1…` adds and selects a server, and links to the old standalone VR portal (`https://hzrd149.github.io/napplet-print-portal/?server=…`, which GitHub now redirects to `https://print-portal.ink/?server=…`) open there.

| Device                      | Point                      | Click / press | Grab and carry                    | Other                                                                       |
| --------------------------- | -------------------------- | ------------- | --------------------------------- | --------------------------------------------------------------------------- |
| Quest / SteamVR controllers | laser from each controller | trigger       | trigger or grip                   | thumbstick ↕ pushes or pulls a held item; ← → snap-turns 30°                |
| Hand tracking               | ray from the hand          | pinch         | pinch and hold                    |                                                                             |
| Desktop                     | mouse                      | click         | drag; the wheel sets the distance | drag empty space to look; arrow keys look; `P` prints; `Esc` opens the menu |
| Phone                       | touch                      | tap           | drag                              | drag empty space to look                                                    |

Clicking a shard loads it into the printer, or takes it back out. Clicking a job card shows its details, with REFRESH and CANCEL JOB.

## Deploy

Every build also writes `404.html` next to `index.html` (the `spaFallback` plugin in `vite.config.ts`, so `--outDir` and other `vite build` flags apply), a copy of `index.html` that static hosts serve for unknown paths, so deep links such as `/app/jobs` reach the router. Under a subpath it first sends visitors of paths outside `WEB_BASE` to the site's start page.

- **GitHub Pages.** `.github/workflows/pages.yml` publishes this website as the repository's Pages site at the custom domain https://print-portal.ink/ (the VR station at https://print-portal.ink/vr), on every push to `master` that touches it, built with `WEB_BASE=/`; its `404.html` is the SPA fallback. The domain is set in the repository's Pages settings (with a GitHub Actions deploy the `CNAME` file in `public/` is only a record of it) and needs DNS pointing at GitHub Pages. GitHub redirects the old `https://hzrd149.github.io/napplet-print-portal/…` addresses to the domain. The job runs the client and website tests, the website lint and the type-checks first. Old links keep working: the standalone VR portal used to sit at the root and took `?server=`, which now opens `/vr`, and the website used to live under `/web/`, whose paths now open at the root.
- **nsite.** From the repository root, run `bun run website:deploy --dry-run` to build with `WEB_BASE=/` and preview deployment, or `bun run website:deploy` to build and publish `website/dist/`. The root `.nsite/config.json` publishes the named site `print-portal` and uses `/index.html` as the fallback for client-side routes. Link your signer from the root with `nsyte bunker use`, or pass `--sec` to the deploy command. To publish an existing root-base build without rebuilding, run `nsyte deploy ./website/dist --skip-secrets-scan` from the root. The deploy commands use `--skip-secrets-scan` because the scan flags the bundle's `bunker://` help text and crypto constants.

## Build your own client

The landing page's `#build` section and the "Build your own client" dialog (also on each server card in `/app/servers` and in the admin Share dialog) hand an AI app builder a prompt: **Open in Replit** (Replit Agent prefilled with the whole guide), **Copy prompt & open Shakespeare** (Shakespeare has no prefill link), **Copy prompt**, **Copy full context**, and a link to the hosted guide. A switch leaves the server address out, and the dialog says that the prompt goes to a third-party AI service.

The guide's one source is `src/build/context.md`. Every build (and the dev server) publishes it as `build/context.md` and `llms.txt` with a generic line instead of a server address; the app imports the same file with `?raw` and fills the address in. Prompts always link `https://print-portal.ink/build/context.md`, since the builders fetch it from outside. Keep the guide in step with `specs/cvm-print-portal.md`: `tests/guidance.test.mjs` fails when its tool names, constants, package ranges or error strings drift.

## Print from your computer (the gateway)

The landing page's `#gateway` section explains the [gateway](../gateway/README.md), the client that gives a Linux computer local CUPS printers forwarding to a Print Portal server, with the setup steps with copyable commands, and its trust model. In the app, **Print from your computer** on each server card in `/app/servers` (and **From a computer** in the admin Share dialog) opens the same steps with that server's nprofile in the add-server step. Both render `src/components/gateway/steps.ts`; `tests/guidance.test.mjs` checks its commands, ports and labels against the gateway's code.

## Layout

- `src/routes.tsx`: the route table. `/` (landing) and `/connect#server=<nprofile>` use `layouts/SiteLayout.tsx`; `/app/*` uses `layouts/AppLayout.tsx`; `/vr` is full screen.
- `src/vr/`: the VR station. `VrPage.tsx` (the route), `VrGate.tsx` (the 2D gate), `VrStation.tsx` (mounts three.js), `bridge.ts` and `useVrBridge.ts` (the shared state in, the scene's actions out), `scene/` (rendering and input only), `thumbs.ts`, `audio.ts`, `scanner.ts`, `vr.css` (the fonts and neon look, scoped to the route).
- `src/routes/<feature>/`: one folder per feature: `print`, `jobs` (jobs and usage), `admin` (dashboard, all jobs, printers, audit log, owner-only accounts), `servers`, `settings`, `landing`, `connect`.
- `src/providers/`: `AppProviders` (TanStack Query, applesauce `EventStore` and accounts, theme, servers, sign-in dialog).
- `src/lib/`: `nostr.ts` (the one applesauce context, accounts saved under `print-portal-web:*`; its helpers in `nostr/accounts.ts` and `nostr/nip05.ts`), `invite-link.ts` (invite link format, shared with the napplet), `servers.ts` (saved servers), `connections.ts` (one signed-in `PrintClient` per server), `sessions.ts` (CEP-75 session keys kept across reloads until they expire), `errors.ts` (kind error messages), `theme.ts`.
- `src/hooks/`: `useServers` (`useServer`, `useServerList`, `useServerClients`), `useTool` (TanStack Query over CVM tools), `useProfile`, `useTheme`, `useSignIn`, `useObservableValue`.
- `src/lib/print/` and `src/components/print/`: the print screen. `tray.ts` holds the batch tray and its submit queue (`queue.ts`, at most `max_pending_uploads` per server), `pages.ts` the page-range selection and N-up sheet maths, `note.ts` the quick-note PDF (pdf-lib), `pdf.ts` the lazy pdf.js previews, `stage.ts` staging and `/app?reprint=<server>:<job>`, `shared.ts` the files the service worker receives.
- `src/sw.ts`: the service worker (vite-plugin-pwa, `injectManifest`): offline app shell and the Web Share Target, which stores shared files and opens `/app?share=<id>`. The manifest lives in `vite.config.ts`; its icons are in `public/`.
- `src/components/`: `ui/` (shadcn, style `base-vega`), `app/` (shell, nav, page header, empty states), `auth/` (sign-in), `nostr/` (avatars and names), `servers/`, `brand/`, `theme/`.

Add shadcn components with `bunx --bun shadcn@latest add <name>`. With the React Compiler on, never call applesauce's `use$` directly; use `useObservableValue`.
