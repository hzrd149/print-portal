# Print Portal

Print Portal is a private, invite-only print service over Nostr. A small server sits next to a printer, talks to its local CUPS scheduler, and accepts print jobs from allowlisted Nostr accounts over encrypted [ContextVM](https://contextvm.org) (CVM). It opens no inbound ports and serves no HTTP: it connects out to Nostr relays, and clients reach it through its `nprofile` address.

## Parts

| Part       | What it is                                                                                                       | Docs                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `server/`  | The print server: Bun, SQLite and the local CUPS socket. Ships as a Docker image with its own CUPS.              | This README                                              |
| `website/` | The landing page and full web app at https://print-portal.ink/, with a WebXR print station at `/vr`.             | [`website/README.md`](website/README.md)                 |
| `napplet/` | A sandboxed NIP-5D napplet for Nostr shells such as Kehto Paja, covering printing and administration.            | [Use the napplet](#the-napplet-in-kehto-paja)            |
| `gateway/` | A Linux workstation service that exposes remote Print Portal queues as local IPP printers, so any app can print. | [`gateway/README.md`](gateway/README.md)                 |
| `client/`  | `@print-portal/client` on JSR: the TypeScript client library behind the website, napplet and gateway.            | [`client/README.md`](client/README.md)                   |
| `specs/`   | The public CVM protocol: every tool, its arguments, results, errors and access level.                            | [`specs/cvm-print-portal.md`](specs/cvm-print-portal.md) |

## How it works

1. The operator runs the server with an **owner** npub and a list of CUPS queues. The server prints its address, an `nprofile` with its public key and relays.
2. The owner adds accounts (npubs) to the allowlist and grants them queues. Nobody else can sign in.
3. A client opens a CVM session under a session key that is not the user's key (the gateway generates a throwaway one; the web app keeps its key in the browser until the authorization expires, so a reload needs no new prompt) and has the user authorize it with [CEP-75](specs/cvm-print-portal.md#31-cep-75-authorization): the user's signer signs one kind-27519 authorization naming the server and that session key, valid for up to 24 hours and renewed in the background. Clients that do not own their transport, such as the napplet, use the legacy login instead: the user signs a short-lived kind-21316 proof for a server challenge, which binds the session for one hour. A session key that is itself an enabled account needs neither. Bindings live in memory, so a server restart signs everyone out; signing out ends both kinds.
4. The client uploads the document in 12 KiB chunks over CVM (up to 2 MiB). Larger documents are encrypted on the client (AES-256-GCM, a fresh key per file) and uploaded to a file host such as a Blossom server; the server downloads the ciphertext over HTTPS, checks its hash and decrypts it.
5. The server identifies the format from the bytes, checks the queue supports it and the requested settings, enforces the daily quota, records the job and hands it to CUPS over IPP.

### Privacy

What each party can see:

- **Relays** carry encrypted CVM messages. They can see that a session key talks to the server's key, when, and how much.
- **The napplet's login proof** is published through the shell to the server's relays (the shell signs by publishing). Kind 21316 is in the ephemeral range, so relays should not store it, but anyone subscribed at the time can see that your npub signed in to that server. The website and the gateway sign in with CEP-75 when the server supports it, and send the authorization (or, on older servers, the proof) only inside the encrypted CVM channel.
- **Your signer** sees each CEP-75 request as a kind-27519 event. That kind is the same for every ContextVM app, so a signer that approves kind 27519 automatically for any app lets that app sign you in to this print server as you. Do not blanket-approve kind 27519 (least of all as the server's owner or an admin): approve each request and check that its `aud` tag names the print server you meant.
- **The file host** (for documents over 2 MiB) stores only ciphertext and cannot read it. The web app's Blossom uploads are authorized with an event signed by your key, so the host learns your npub, the blob's size and its hash; the napplet's uploads go through the shell's NAP-UPLOAD, under whatever account the shell uses. The decryption key travels only inside the encrypted CVM channel. The server cannot delete the blob afterwards.
- **The print server and its operator** see your npub, the document, the printer, the settings and the job history. Filenames never reach the server: the CUPS job title is the job's UUID. Staged chunks and blob keys are deleted when the job is handed to CUPS or the upload expires (15 minutes); job metadata and the audit log are kept.
- **CUPS** keeps whatever its own configuration keeps (job history, possibly document files). With host CUPS that is the host's configuration.

The server publishes no announcement, profile or relay list. Knowing its address does not grant access.

## Run a server

You need a printer CUPS can reach and the npub of the person who will own the server.

### Run with Docker

The image bundles a CUPS scheduler reachable only through a Unix socket inside the container, and creates one driverless (IPP Everywhere) queue for each printer you name. Images for `linux/amd64` and `linux/arm64` are published to `ghcr.io/hzrd149/print-portal`.

The [gateway](gateway/README.md#docker-on-linux) has a separate image, `ghcr.io/hzrd149/print-portal-gateway`. The Docker workflow builds both images on pull requests without pushing. On the default branch it publishes `latest`; version tags such as `v1.2.3` publish `1.2.3` and `1.2`. Both images also receive a `sha-…` tag on published builds.

```sh
curl -O https://raw.githubusercontent.com/hzrd149/print-portal/master/compose.yaml
OWNER=npub1... CUPS_PRINTERS=office=ipp://192.168.1.50/ipp/print docker compose up -d
docker compose run --rm print-portal pubkey   # the server's nprofile, to share with users
docker compose run --rm print-portal link     # a Kehto Paja link that opens the napplet on it
```

You can put these variables in a `.env` file next to `compose.yaml` instead. Notes:

- `CUPS_PRINTERS` is a comma-separated list of `name=uri` pairs. The URI is the printer's `ipp://` or `ipps://` address, usually ending in `/ipp/print`. The printer must be on when the container starts, because CUPS asks it for its formats and options; after five failed tries the container starts without that queue and logs why. `PRINTERS` defaults to the queue names.
- The bridge network reaches printers by IP address or DNS name. For `.local` (mDNS) names, uncomment `network_mode: host` in `compose.yaml`.
- The `data` volume holds `portal.sqlite` and `server.key`, the server's identity. Keep and back it up, or users need a new address. To pin the identity instead, set `PRINT_NSEC`; anyone who can run `docker inspect` can read it, so keep `.env` private.
- The container publishes no ports. It needs outbound access to the relays, the printers and, for large documents, HTTPS file hosts.
- `docker compose run --rm print-portal <command>` runs any [CLI command](#cli). Set `PRINT_PORTAL_IMAGE` to use another image, or run `docker compose up -d --build` to build this checkout.

#### Use the host's CUPS instead

If the host already runs CUPS with working queues (`lpstat -p`), leave `CUPS_PRINTERS` unset and mount the host's socket directory by uncommenting this line in `compose.yaml`:

```yaml
volumes:
  - data:/data
  - /run/cups:/run/cups:ro
```

```sh
OWNER=npub1... PRINTERS=office docker compose up -d
docker compose run --rm print-portal printers   # should list the host's queues
```

Mount the directory, not `cups.sock`: CUPS recreates the socket when it restarts. Read-only is enough. The container's `bun` user (uid 1000) needs access to the socket, which is usually world-writable; check `ls -l /run/cups/cups.sock`. The server cancels only jobs it submitted, which the default CUPS policy allows. If the socket lives elsewhere, mount its directory and set `CUPS_SOCKET` (add it to `compose.yaml`'s `environment`). The startup log says "CUPS is not reachable" when the mount is missing and names any `PRINTERS` queue the host lacks. Jobs then go through the host's filters: PostScript queues need CUPS's `pstops` filter (Debian and Ubuntu: `cups-core-drivers`).

### Run from source

On Linux, install Bun 1.4.5 and set up a working CUPS queue (`lpstat -p`). Run the server as an unprivileged account that may submit and cancel its own CUPS jobs. This project does not change the system CUPS configuration; set its sharing and job retention to match your privacy needs, and do not expose CUPS to the internet.

```sh
bun install --frozen-lockfile
bun run server:cli printers                          # list local CUPS queues
bun run server:cli serve npub1... --printers office  # or OWNER=npub1... PRINTERS=office bun run server:cli serve
bun run server:cli pubkey                            # print the server nprofile
```

The server logs one line per event: logins, requests, refusals, CUPS handoffs and status changes. Run one process per data directory. Back up the database and key while the server is stopped.

The owner is read on every start and never stored. To hand the server over, restart it with the new owner's key: their account is created or enabled as an admin, and the previous owner keeps their account without owner rights.

### Configuration

| Variable              | Flag (`serve`)         | Default                                                 | Meaning                                                                                                                                          |
| --------------------- | ---------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OWNER`               | `[owner]` (positional) | required                                                | The owner's npub, nprofile or hex key. The positional argument wins over `OWNER`, which wins over the legacy `FIRST_ADMIN`.                      |
| `PRINTERS`            | `--printers`           | required (Docker: the `CUPS_PRINTERS` names)            | Comma-separated allowlist of CUPS queues to offer.                                                                                               |
| `RELAYS`              | `--relays`             | `wss://relay.contextvm.org,wss://bucket.coracle.social` | Comma-separated `ws://` or `wss://` relays the server listens on. `RELAY` is the legacy name.                                                    |
| `DATA_DIR`            |                        | `server/.data/` (Docker: `/data`)                       | Holds `portal.sqlite` and the generated `server.key`.                                                                                            |
| `PRINT_NSEC`          | `--cvm-key`            | generated `server.key`                                  | The server's secret key, nsec or hex. The flag puts it on the command line; prefer a file.                                                       |
| `PRINT_NSEC_FILE`     | `--key-file`           | generated `server.key`                                  | A file holding the server's secret key, read and never modified. Set at most one of `PRINT_NSEC` and `PRINT_NSEC_FILE`; the flags override both. |
| `CUPS_SOCKET`         |                        | `/run/cups/cups.sock`                                   | The CUPS Unix socket.                                                                                                                            |
| `MAX_BLOB_MIB`        | `--max-blob-mib`       | `50`                                                    | Largest document, in MiB (0 to 1024), the server downloads as an encrypted blob. `0` turns downloads off and limits documents to 2 MiB.          |
| `MAX_PENDING_UPLOADS` | `--max-pending`        | `3`                                                     | Unfinished uploads each user may hold at once, 1 to 50. Raise it for clients that send batches.                                                  |
| `LOG_LEVEL`           |                        | `warn`                                                  | Level for the ContextVM SDK's JSON logs (`info`, `debug`, `trace`, `silent`). The server's own log lines always print.                           |
| `CUPS_PRINTERS`       |                        | unset                                                   | Docker only: `name=ipp://…` pairs; starts the bundled CUPS with one queue each.                                                                  |
| `PRINT_PORTAL_IMAGE`  |                        | `ghcr.io/hzrd149/print-portal:latest`                   | `compose.yaml` only: the image to run.                                                                                                           |

Downloads use HTTPS only and never reach loopback or private addresses.

### CLI

`bun run server:cli <command>` from source, or `docker compose run --rm print-portal <command>` in Docker. `--help` works on every command.

| Command    | Does                                                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `serve`    | Starts the server. Takes `[owner]`, `--printers`, `--max-blob-mib`, `--max-pending`, `--key-file`, `--cvm-key`, `--relays`. |
| `printers` | Lists the local CUPS queues.                                                                                                |
| `pubkey`   | Prints the server's nprofile, creating its key on first use. Takes `--key-file`, `--cvm-key`, `--relays`.                   |
| `link`     | Prints a Kehto Paja link that opens the napplet on this server. Also takes `--napplet <naddr\|nevent>` and `--paja <url>`.  |

Pass `pubkey` and `link` the same key and relay options as `serve`, or they describe a different address.

## Use it

### The web app

Open https://print-portal.ink/, sign in with Nostr (browser extension, a signer app through a QR code, bunker link or NIP-05 address, or a key), and add the server's nprofile. Share links of the form `https://print-portal.ink/connect#server=nprofile1…` add the server and open the app in one step; admins find them, with the other share formats, under Printers → Share…. The VR station at https://print-portal.ink/vr uses the same accounts, servers and print tray. See [`website/README.md`](website/README.md).

### The napplet in Kehto Paja

The napplet runs inside a NIP-5D shell. It needs the shell's `identity`, `outbox` and `cvm` domains; `fs`, `theme`, `storage`, `common`, `upload` and `intent` are optional. When a required domain is missing, the napplet lists every domain, whether the shell offers it, and the fallback for optional ones. Files over 2 MiB need `upload`. `bun run server:cli link` prints a Kehto Paja link that opens the published napplet already pointed at your server, through the NAP-INTENT `napplet:print/open?server=nprofile1…`. Other napplets can open it the same way.

### The gateway

The gateway gives a Linux computer ordinary printers that forward to Print Portal servers, so any app can print from its usual print dialog. It needs Bun and, to print from apps, a local CUPS. It takes PDF only (CUPS converts what apps print) and has no printer discovery, so you add printers by URI. Its two listeners bind to `127.0.0.1` (IPP on 8631, the operator portal on 8632), and every program on the computer can print, list and cancel jobs through it.

1. **Run it.** From a checkout, `bun install --frozen-lockfile`, then `bun gateway` (`bun gateway --help` lists `--data-dir`, `--service`, `--ipp-port` and `--admin-port`). Leave it running.
2. **Sign in.** Open the operator portal URL it prints and enter the one-time setup code from the terminal.
3. **Its identity.** The gateway signs in as its own Nostr account, a key it generates in its data directory. Copy its npub from Settings and have the server's owner add it and grant it queues, like any user. To sign with a remote signer instead, use **Pair with a remote signer** (a `nostrconnect://` link) or paste a `bunker://` URI under Settings.
4. **Add a server.** Under Servers, paste the server's nprofile and a name. Under Printers, select **Expose printer** on the queues you want.
5. **Print from an app.** Copy the printer's `ipp://127.0.0.1:8631/printers/…` URI and add it to CUPS, then pick it in any print dialog:

   ```sh
   lpadmin -p print-portal -E -v 'ipp://127.0.0.1:8631/printers/…' -m everywhere
   lp -d print-portal document.pdf   # submits a real job
   ```

Optional LAN sharing (Settings → Printer sharing) adds password-protected IPPS on a private address; everyone with the password shares the same queues and jobs. In the web app, **Print from your computer** on each server card shows these steps with that server's address. See [`gateway/README.md`](gateway/README.md) for signers, LAN sharing, data and backups, and limits.

### Accounts, roles and grants

Access is an npub allowlist. Each account has a set of granted queues and a daily job quota, and can be disabled without being removed.

| Role  | Can                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| User  | Print on granted queues, see and cancel their own jobs, see their own usage.                                                                                                               |
| Admin | Also see and cancel every job, see queue and usage stats, grant or revoke queues for existing accounts, and read the audit log.                                                            |
| Owner | Also add, edit, disable and remove accounts, set quotas, and promote or demote admins. Only the owner can change the owner's own grants. The owner cannot be disabled, removed or demoted. |

Admin rights and print rights are separate: the owner cannot print until they grant themselves a queue. Removing an account signs out its sessions and drops its pending uploads; its job history stays.

### Invite a guest with a link

The owner can invite someone who has no Nostr account: in the web app's Accounts page choose **Create invite** (in the napplet, Accounts → **Invite…**), pick printers, an expiry (up to 90 days), a number of prints (up to 100) or both, and a daily quota. The owner's app generates a fresh Nostr key and registers only its public key with the server; the link it shows, `https://print-portal.ink/invite#key=nsec1…&server=nprofile1…`, carries the secret key. Opening it signs the guest in with that key in their browser, adds the server and opens the app, where they see what the invite still allows. The server is the source of truth for the limits: it refuses an expired invite, signs out its sessions at the expiry, disables it within a minute, and refuses new prints once the cap is used. The owner can end an invite early (disable it) or remove it; the guest's jobs and the audit history stay. Guests are never admins.

The trade-off: **the link is a password**. Anyone who gets it can print as the guest until the invite ends, so send it over a private channel and keep the limits small. The key sits in the URL fragment, which browsers never send to the web host, its logs or other sites, and the page removes it from the address bar at once; the guest's browser then keeps the key in local storage. The owner's app shows the link once and never stores it.

### Quotas

Each account may submit `daily_jobs` jobs per UTC day (the owner sets it per account). Jobs count, not pages or copies. Jobs whose handoff could not be confirmed (`unknown`) and cancelled jobs count; jobs CUPS rejected do not.

### Audit log

Every admin and owner change (account edits, grants and revokes, removals, admin cancellations) writes an audit row with the actor, target and details. Admins read it in the web app or through `admin_audit_list`; only the owner sees account edits and removals.

### Integrate

Other clients and compatible servers can speak the same protocol. [`specs/cvm-print-portal.md`](specs/cvm-print-portal.md) documents every tool, sign-in (CEP-75 and the legacy login proof), the upload flow and large documents.

In TypeScript, [`@print-portal/client`](client/README.md) on JSR implements it for Bun, Deno, Node, browsers and napplets: typed tool calls with CEP-75 sign-in (the legacy proof on older servers and in napplets) and automatic re-login, resumable uploads (chunks, or an encrypted Blossom blob over 2 MiB), a `print()` that never prints twice, and job watching. The core has no dependencies; the ContextVM transport (`/nostr`), napplet adapters (`/napplet`) and Blossom uploader (`/blossom`) are separate entries.

```sh
deno add jsr:@print-portal/client   # or: npx jsr add @print-portal/client, bunx jsr add @print-portal/client
```

It is released in lockstep with the server: bump `server/package.json`, `client/package.json` and `client/jsr.json` together, then run `bun run client:publish` (verify, smoke tests, then `jsr publish`, which signs in through the browser).

## Development

```sh
bun install --frozen-lockfile
bun run server:dev npub1...   # server with --watch (set PRINTERS)
bun run website:dev           # web app on http://localhost:5190
bun run napplet:dev           # napplet in Kehto Paja against live relays
bun run gateway               # IPP gateway
```

| Script                                                                               | Does                                                                                                            |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `bun run verify`                                                                     | Guidance lint, every workspace's tests, type checks, and the napplet and website builds. Run before committing. |
| `bun run test:guidance`                                                              | Static repository lint (`tests/guidance.test.mjs`).                                                             |
| `bun run type-check`                                                                 | Type checks every workspace with `tsc`.                                                                         |
| `bun run server:test`, `client:test`, `gateway:test`, `napplet:test`, `website:test` | One workspace's tests.                                                                                          |
| `bun run client:smoke`, `client:check:jsr`                                           | Runs the client core's smoke tests under Node and Deno, and the JSR publish dry run.                            |
| `bun run server:test:cups`                                                           | Runs the CUPS client against a private, throwaway `cupsd` with a paused null queue (Linux, CUPS 2.x tools).     |
| `bun run napplet:test:conformance`                                                   | Builds the napplet and runs napplet-conformance in real Chromium (`:ui` for a live runtime UI).                 |
| `bun run napplet:build`, `website:build`                                             | Production builds.                                                                                              |
| `bun run napplet:deploy`, `letter-forge:deploy`, `website:deploy`                    | Publish the napplets (pass `-- --dry-run` first) and the website nsite.                                         |
| `bun run format`                                                                     | Formats the repository with Prettier.                                                                           |

The server tests run the real tools over an in-memory transport with a fake CUPS; no test prints on a physical queue. The website is published to https://print-portal.ink/ by `.github/workflows/pages.yml`, and `.github/workflows/docker.yml` runs `bun run verify` and publishes the server image.

[`AGENTS.md`](AGENTS.md) covers shared verification and commit rules and links to each workspace’s guide. Napplet developer skills: `bunx --bun skills add napplet/napplet`.

## License

[MIT](LICENSE)
