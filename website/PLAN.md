# Print Portal website: plan

A public landing site plus a full print management web app in `website/`, built with React 19, shadcn (base-vega) and applesauce. It talks to the same CVM server as the napplet and inherits from the napplet and the old standalone VR portal: the napplet's tabs and role model, and the VR portal's sign-in, `PrintClient` and Blossom upload. The VR portal itself now lives here as the `/vr` route (phase 8).

## Decisions (from the interview, 2026-12-07)

| Topic | Decision |
| --- | --- |
| Shape | Landing pages and the app behind sign-in |
| Roles | Full parity: user printing and jobs, admin jobs and printers, owner accounts |
| Sign-in | NIP-07 extension, Nostr Connect (QR, bunker URL, NIP-05 bunker address), nsec |
| Servers | Many saved servers; switch between them; jobs from all servers in one view |
| Feel | Friendly print shop: warm, approachable, a little playful (paper, rounded shapes, good empty states) |
| Theme | Light and dark, follows the system, with a toggle |
| Devices | Mobile and desktop are equal; printing from a phone is a primary flow |
| PWA | Installable, with a Web Share Target ("Share → Print Portal") |
| Print extras | Multi-file batch, paste or type text and images, reprint and option presets |
| Preview | Full: pdf.js page thumbnails, click pages to build a range, live N-up and orientation simulation |
| Jobs | Live status polling with a timeline, browser notifications, quota and usage stats, search and filter |
| Admin extras | Dashboard overview and an audit log viewer (new server tools) |
| Nostr UI | Profiles everywhere: kind-0 avatars and names, NIP-05 badges, add accounts by searching names or follows |
| Code reuse | Extract a shared client package used by both `vr-portal/` and `website/` |
| Deploy | GitHub Pages and nsite. The server keeps serving no HTTP |
| Landing | Privacy story, self-host guide, links to the other clients, "connect" box (nprofile or share link) |
| Batch limit | Make the server's pending-upload cap configurable |
| Local data | Opt-in IndexedDB: kept files and filename→job mapping, with a size cap and a "forget" control |

## Phases

### 0. Shared client package

- Create the `client/` workspace (`@print-portal/client`). Move in `PrintClient`/`connectNostr` (`vr-portal/src/cvm.ts`), `uploadEncrypted` (`blossom.ts`), NIP-05 bunker lookup (`nip05.ts`), the account and login helpers in `nostr.ts` (taking the pool, store and manager as parameters instead of module singletons), document staging (`documents.ts`) and option rows (`options.ts`).
- Keep the package free of three.js and DOM-scene code, and import the shared modules from `napplet/src/` the way the server does.
- Switch `vr-portal/` to the package. Its tests keep passing. Move the `PrintClient` tests into the package.

### 1. Server additions (with tests and `specs/cvm-print-portal.md` in the same commits)

- `MAX_PENDING_UPLOADS` env / `serve --max-pending` (default 3), reported by `printers_list`.
- `jobs_stats` (user): today's usage against the quota, plus pages and jobs per day for the last N days.
- `admin_stats` (admin): queue health, active jobs, per-user usage.
- `admin_audit_list` (admin): paged and filterable by actor, target and action.

### 2. App foundation

Status: done (2026-12-07). React Router 7, the app shell, the friendly print-shop tokens, applesauce providers, the sign-in dialog, saved servers with one `PrintClient` per server, `useTool`, and Vitest. Feature pages are placeholders in their own folders under `website/src/routes/`.

- Router (TanStack Router or React Router), app shell layout, shadcn components, theme provider, and the friendly print-shop design tokens: warm paper neutrals, a CMYK accent set, rounded cards.
- applesauce `EventStore`, `RelayPool`, `AccountManager` with persistence, and `applesauce-react` providers.
- Sign-in dialog: extension, Nostr Connect QR, bunker URL, NIP-05, nsec. Account switcher.
- Server list (add by nprofile or share link, rename, remove) persisted locally, one `PrintClient` per server, login proof flow, automatic re-login on `Sign in again`.

### 3. Printing

Status: done (2026-12-07). Drop, pick, paste and quick-note intake, the batch tray with per-document settings and presets, the pdf.js preview with click-to-select page ranges and an N-up sheet simulation, a submit queue capped at `max_pending_uploads` with resume and Blossom for large files, reprint from `/app?reprint=<server>:<job>`, plus the PWA (manifest, offline shell, share target to `/app?share=<id>`) from phase 7.

- Drop zone and file picker, paste handler (images and text), and a quick-note editor that renders text to a PDF.
- Batch tray: per-file and print-all options from `printers_list` capabilities, presets, and an upload queue that respects the server's pending cap.
- Full preview: page thumbnails, page-range selection by click, N-up and orientation simulation.
- Large files: AES-GCM encryption, then Blossom upload (the user's kind-10063 servers, with a fallback).
- Share target: a service worker receives the POSTed files and opens the batch tray.

### 4. Jobs

Status: done (2026-12-07). Jobs across servers with search, filters and a deep-linked detail sheet (`components/jobs/`, `routes/jobs/`), live polling and a global `JobWatcher` with toasts and opt-in notifications, the Usage page, and Settings → Local data.

- Jobs list across servers with search and filters (status, printer, date, server) and local filenames from IndexedDB.
- Status timeline per job, polling of active jobs, notifications on finish or failure, cancel, and reprint from the kept file.
- Usage page: quota meter and history charts from `jobs_stats`.

### 5. Admin and owner

Status: done (2026-12-07). Dashboard, all jobs with filters and a detail sheet, printers with capabilities, the grant matrix and a share dialog, owner accounts with a follows-aware add palette, and the audit log as sentences; code in `src/routes/admin/` and `src/components/admin/`.

- Dashboard: `admin_stats`, queue cards, active jobs.
- All jobs (`admin_jobs_*`), printers and per-queue grants (`admin_printers_*`), share dialog (NAP-INTENT link and nprofile).
- Accounts (owner): add by npub, NIP-05 or profile search (follows first), enable or disable, admin role, profiles shown throughout.
- Audit log viewer.

### 6. Landing site

Status: done (2026-12-07). Hero with an animated printer, connect box, privacy story, how it works, features, self-host quick start, other clients, FAQ; nav with a mobile menu, Open Graph tags; routes code-split.

- Hero with the privacy story (no open ports, end-to-end encrypted over Nostr, npub allowlist), how it works, self-host quick start (Docker, `CUPS_PRINTERS`, `bun run server:cli pubkey`), other clients (napplet in Kehto Paja, VR portal), and a "Connect" box that takes an nprofile or share link straight into the app.

### 7. Ship

- PWA manifest, icons from `napplet/assets/`, offline app shell.
- Root scripts: `website:dev`, `website:build`, `website:test`, added to `verify` and `type-check`.
- GitHub Pages workflow (next to the VR portal's) and an nsyte config for nsite.
  - Status: done (2026-12-07). One Pages site: VR portal at `/napplet-print-portal/`, website at `/napplet-print-portal/web/` with a `404.html` SPA fallback; nsite `print-portal` via `bun run website:deploy`. Since phase 8 the website is the whole Pages site, at `/napplet-print-portal/`.
- Vitest plus Testing Library tests against the real `makeServer` over `InMemoryTransport`, like the VR portal's. Update the root README and CLAUDE.md.

### 8. VR view

Status: done (2026-12-07). The standalone `vr-portal/` moved into the website as `/vr` and was removed.

- Decisions: the website takes the GitHub Pages root and VR lives at `/vr` in the same app and build; the landing page, the site nav and the clients section link to it ("Enter VR"); old VR links (`/?server=`) redirect to `/vr`, and the old `/web/*` paths to the root.
- VR shares the 2D app's state: accounts, saved servers and the active server, `ConnectionPool` connections and the TanStack Query cache, the print tray (staged documents, batch settings, the send queue and its cap), the local library and the job watcher. Stage in `/app`, then print from VR; VR can also add files, a folder or dropped files. No admin panels in VR.
- `/vr` is lazily loaded and full screen inside the providers; three.js and the Orbitron and Share Tech Mono fonts load only there. A 2D gate reuses `SignInPanel` (plus a camera bunker QR scan), the server switcher and `AddServerForm`, then offers WebXR `immersive-vr` or the mouse and touch view.
- `VrBridge` (`src/vr/bridge.ts`) replaces the old `Session`: `useVrBridge` pushes snapshots of the shared state into it, and the scene's actions call the tray and tool functions the 2D app uses. Signer requests are counted (`lib/signing.ts`), so a NIP-46 approval during a re-login shows in the scene.
- The old boot terminal is gone, and so are the client package's pieces only it used (`PrintClient.printers()`, `jobs()`, `cancel()`, `activeSigner`, `loadProfile`). `VR_HTTPS=1` and `--host` carry over to the website's dev server.
- Tests: the bridge against the real tray (load, print, failure, shred to cancel or archive, settings, cues, signer prompts), the gate signed out and signed in with a fake connector (the station stubbed: jsdom has no WebGL), old-link redirects, and the bunker scan parser. The scene itself was checked in headless Chromium (SwiftShader WebGL) with the dev hook `window.portal.enter3D()`.
- Not carried over: the old portal remembered a printer per server (the tray keeps one printer choice for the session), staged at most 12 documents (the tray holds 30; the shelf shows 12 at a time plus the loaded one), and per-document settings cannot be edited in VR (the VR panel edits the batch settings).

### 9. Build your own client

Status: done (2026-12-07). A landing section (`#build`, in the nav) and a reusable `BuildClientDialog`, opened from the landing page (generic, or with a pasted server), each server card and the admin Share dialog.

- Content: one maintained guide, `src/build/context.md` (about 14 KB, checked against the spec and the server code), plus a short linked prompt and a condensed inline prompt in `src/build/prompts.ts`. A Vite plugin publishes the generic guide as `build/context.md` and `llms.txt`; the service worker leaves `.md` and `.txt` navigations to the network.
- Builders: Replit through its documented prefill (`?stack=Build&prompt=<lz-string>&referrer=`, up to 50,000 characters, so the whole guide goes in); Shakespeare has no prefill, so the dialog copies the prompt, toasts and opens `shakespeare.diy`; any other assistant gets Copy prompt and Copy full context.
- Sign-in advice: reuse the project's own Nostr login (Shakespeare's MKStack has one), else sigport (`@sigport/elements` 0.1, experimental), else a plain applesauce or NIP-07 signer.
- Privacy: the dialog says the prompt goes to a third-party AI service, and a switch leaves the server address out.
- Drift guard in `tests/guidance.test.mjs`; unit tests for the prompts, the Replit link and the dialog buttons.
- Not verified end to end: building and printing from an app either builder generated. Later: a Shakespeare starter repo opened through `shakespeare.diy/clone?url=`.

### 10. Invite links

Status: done (2026-12-07).

- Server: `admin_invites_create { pubkey, printers, daily_jobs?, expires?, max_jobs? }` (owner only; at least one limit, expiry within 90 days, 1 to 100 jobs) adds a guest account for a key the client generated. `users` gains `invite`, `expires` and `max_jobs` (migrated in place), `Account` gains `jobs_left`, `jobs_stats` gains `invite`. Expired invites are refused at login and on every call, sessions end at the expiry and `expire()` disables them; a used-up invite cannot start uploads or jobs. Invite audit rows are owner only. Tests in `server/tests/invites.test.ts`.
- Link: `<site>/invite#key=<nsec>&server=<nprofile>` (optional `by`, `name`), built and parsed by `napplet/src/invite.ts`; `WEB_APP_URL` is `https://print-portal.ink/`. The secret stays in the fragment and the link holds no limits.
- Owner: Create invite on the Accounts page (presets for expiry and print cap, custom values, daily quota), the link shown once with copy, QR and Web Share, never persisted; guest badge, limits and End invite on the account rows and sheet. The napplet's Accounts tab has the same flow, compact.
- Guest: `/invite` scrubs the fragment from history, shows the server and who shared it, warns that the key is kept in this browser, and on one click adds a `Guest (<server>)` account (next to a signed-in account, never replacing it), adds and activates the server and opens the app. A banner shows the remaining prints and the expiry, or a friendly "ask the owner for a new invite" once it ended.
- Tests: link building and parsing (napplet), the fragment scrub, the route signing in and adding the server, the dialog's tool arguments and that no nsec is stored, End invite, and the guest banner (website).
- Not done: extending an invite (re-enabling an expired one does not extend it; create a new invite).

## Implementation choices

- Router: React Router 7 (library mode, `createBrowserRouter`, `basename` from Vite's `BASE_URL` for GitHub Pages).
- Charts: shadcn charts (Recharts).
- Quick notes become PDFs through pdf-lib.
- Tests: Vitest (jsdom) and Testing Library in `website/`; `bun test` stays in the shared `client/` package.

## Later

- Syncing presets and filenames between devices (NIP-78, encrypted to yourself).
