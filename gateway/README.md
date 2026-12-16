# IPP gateway

Run the gateway on the Linux workstation that submits the PDFs. Each enabled local printer maps to one specific queue on one remote Print Portal server. All programs with access to the workstation's loopback interface can submit, inspect, and cancel jobs through IPP, sharing the gateway's account and daily quota on that server.

## Start and authorize

### Docker on Linux

```sh
docker run -d --name print-portal-gateway --restart unless-stopped \
  --network host --mount source=print-portal-gateway-data,target=/data \
  ghcr.io/hzrd149/print-portal-gateway:latest
docker logs print-portal-gateway
```

Open the loopback operator URL from the logs and enter its one-time setup code. Host networking lets the workstation reach the gateway's loopback listeners and lets Settings select a real LAN interface for optional IPPS sharing. No published ports, privileged mode, or CUPS socket mount are needed. Keep the named volume to preserve the gateway identity, printer URIs, and spool across upgrades; use a separate volume for the remote print server.

To build locally from the repository root, run `docker build -f gateway/Dockerfile -t print-portal-gateway .` and substitute `print-portal-gateway` for the image in the run command.

### From source

1. From the repository root, run `bun install --frozen-lockfile`, then `bun gateway` with Bun 1.4.5. Leave the process running. Both listeners bind to `127.0.0.1`: IPP defaults to port 8631 and the operator portal to port 8632. `--ipp-port` and `--admin-port` override these; keep the IPP port stable once queues are installed.
2. Open the exact **Operator portal** URL printed in the terminal and enter the one-time setup code. Keep this tab open; use **Refresh dashboard** to update it. Restart to issue a fresh code if you close the tab, sign out, or the session expires. For a headless machine, forward the portal to the same loopback port (for example, `ssh -N -L 127.0.0.1:8632:127.0.0.1:8632 user@host`).
3. Copy the gateway **npub** from Settings. Ask each server's owner to enable that account, and an admin to grant it print access to the desired queues. The gateway does not use your personal signed-in browser account.
4. Under Servers, add the server's `nprofile` and a display name. Refresh its queues after grant changes. Under Printers, select **Expose printer** and save the desired queue. Exposure is a local choice; readiness depends on the remote queue. Other servers' queues with the same name have different URIs.
5. Copy the printer's entire `ipp://127.0.0.1:8631/printers/…` URI. On the gateway host, use CUPS's `ipptool` and its standard test files to query it, then send a PDF. The second command submits a **real job** to the selected queue:

   ```sh
   uri='paste the complete printer URI here'
   ipptool -tv "$uri" get-printer-attributes.test
   ipptool -tv -f document.pdf "$uri" print-job.test
   ```

Use the Jobs section to inspect the local ID, queue and status or request cancellation. Renaming a printer does not change its URI. Clear **Expose printer** to stop accepting new submissions without redirecting them.

To try an installed queue with a local CUPS scheduler, use the same `uri` as above and choose an unused local queue name. This is a native driver negotiation check; some drivers require raster formats the gateway does not advertise.

```sh
lpadmin -p portal-smoke -E -v "$uri" -m everywhere
lpoptions -p portal-smoke -l
lp -d portal-smoke document.pdf   # submits a real job
lpstat -W all -o portal-smoke
lpadmin -x portal-smoke          # remove the local test queue when done
```

Documents up to 2 MiB travel in encrypted ContextVM chunks. Larger PDFs require blob downloads to be enabled on the remote service: the gateway uploads an encrypted copy to Blossom and passes its download information to the server. The gateway caps each job at 50 MiB and outstanding work at 128 active jobs and 128 MiB of unconfirmed documents. Remote limits can be lower.

## Share exposed printers on the LAN

The default is **This computer only**. In Settings → Printer sharing, select a private IPv4 interface and choose **Enable LAN printing**. This adds an IPPS listener on that address and the existing IPP port. Local printer URIs still work; the operator portal stays on loopback. Only queues marked **Expose printer** are available.

Copy the generated printing password (shown once), download the public LAN certificate, and trust that certificate on the client computers. Add each printer using its **LAN printer URI** and the username `print` with the password. All clients given this password share access to those queues, including job inspection and cancellation. Use **Switch to this computer only** to disconnect LAN clients immediately. Enabling it again issues a new password.

The gateway uses `openssl` on first enable to generate a certificate for the selected IP, valid for one year. Use a stable IP. The certificate and private key are in `tls-<address>/` inside the private data directory. To renew, disable sharing, move that directory aside, enable again, and distribute the new certificate. The interface selection and password verifier survive restart; if the saved address is unavailable, the gateway remains local and reports the issue in Settings.

## Remove a server

Under Servers, open **Options** on the server’s row, choose **Remove server…**, and confirm. The same dialog lets you rename the server or refresh its queues. Removal withdraws that server’s queues from the gateway. Finish or cancel its active jobs first. Other servers and terminal job history are preserved.

## Data and identity

Default Linux desktop storage is `$XDG_DATA_HOME/print-portal-gateway` or `~/.local/share/print-portal-gateway`. `--service` selects `/var/lib/print-portal-gateway` (pre-create an owner-only directory writable by the service account). `--data-dir /absolute/path` overrides either default. Settings displays the resolved path.

Run one instance per private data directory, owned by the account running the gateway. It contains signing credentials, durable configuration and job records, and spooled document bytes. Stop the process before backing up the entire directory; protect the backup as you would a signing key and the original documents. Reuse the directory on restart to keep the same identity and printer mappings. Do not remove credentials to recover from a read error.

To replace the gateway’s single identity, drain active jobs, then choose an option in **Settings**:

- **Generate new nsec** creates a fresh local key. The key stays in the private credential file; Settings shows its npub.
- **Replace identity** accepts a pasted nsec, an existing `nbunksec` signer session, or a preauthorized `bunker://` URI. The gateway does not open interactive signer approval URLs.
- **Pair with a remote signer** gives you a `nostrconnect://` link to copy into your signer. Approve it, then choose **Finish pairing and replace identity** within five minutes. The gateway saves the authorized session as an `nbunksec` in its private credential file. The link asks to sign kind 27519 (the CEP-75 authorization), kind 21316 (the legacy login proof) and kind 24242 (Blossom uploads); a signer paired before CEP-75 support that refuses kind 27519 still signs in with the legacy proof. Cancelling or letting the link expire keeps the old identity.

After replacement, authorize the new npub on each print server, refresh its queues and expose the desired printers again.

## Milestone scope

Run `bun gateway/scripts/cups-smoke.ts` from the repository root as an unprivileged Linux user to test native CUPS without changing system queues or printing on paper. It starts a private scheduler, installs a driverless queue with `lpadmin -m everywhere`, and checks PDF content and options received from `ipptool` and `lp`. It requires CUPS, its client and IPP tools, the CUPS sample PDF and `pdftotext`; missing prerequisites are reported as a skip.

This milestone targets explicit IPP/IPPS URIs and PDF documents on Linux. A passing Linux CUPS smoke test does not certify IPP Everywhere conformance or establish macOS/Windows compatibility. DNS-SD discovery, raster conversion and OS service installers are outside this milestone.
