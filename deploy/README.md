# Running vibenight on its own server

The plan: a small dedicated Hetzner box, used for nothing else, serving
**vibenight.limitcycle.ai** (phones and projector) and
**vibenight-pieces.limitcycle.ai** (the pieces), behind Cloudflare. Stand it up
before the party, then tear it down afterwards.

## Why it's built this way

Pieces are code from the party, merged automatically, so treat them as untrusted.

- **A dedicated box.** Nothing else lives on it: no other apps, no secrets, no
  tokens. The repo is public, so the server needs no GitHub credentials.
- **The server never runs piece code.** It only serves pieces as files and
  relays WebSocket messages. Pieces run in browsers.
- **Pieces get their own origin** (`vibenight-pieces.…`, inside sandboxed
  iframes), so a piece can't read the engine's page, storage, admin key or
  socket. The WebSocket also refuses connections from any other origin.
  - The pieces hostname must be first-level (`vibenight-pieces.limitcycle.ai`, not
    `pieces.vibenight.…`): Cloudflare's free certificate only covers `*.limitcycle.ai`.
- **Engine code changes only when you deploy it.** The service keeps a separate
  clone (in `.data/`) for the library and pulls it every 15 s; `/opt/vibenight`
  itself is root-owned and read-only to the service.
- **The process is boxed in.**
  - Node runs as an unprivileged `vibenight` user, listening on localhost only.
  - Caddy terminates HTTPS in front of it.
  - systemd's sandbox makes the filesystem read-only apart from `.data`, with no
    capabilities, no new privileges and memory and task caps.
- **The network is narrow.**
  - Ports 80/443 accept only Cloudflare's IP ranges (ufw), and SSH is keys-only.
  - Cloudflare's proxy hides the server's IP and absorbs abuse.
  - Unattended security upgrades are on.

## Steps

1. **Create the server** in the Hetzner console:
   - **CPX21** (3 vCPU, 4 GB, ~$9/month) is plenty; it only serves files and relays messages.
   - **Location:** Hillsboro, OR (closest to the Bay Area; controller latency matters).
   - **Image:** Ubuntu 24.04.
   - **SSH key:** add one, including the laptop's (`~/.ssh/id_ed25519.pub`) if Claude is to run the setup.
   - Optionally, add a Hetzner Cloud Firewall with the same rules as below (TCP 22
     from anywhere; TCP 80/443 from Cloudflare's ranges).
2. **Point DNS at it** in Cloudflare (limitcycle.ai → DNS). These records
   override the `*` wildcard, which points at the main limitcycle server:
   - `A  vibenight         <server IPv4>   Proxied`
   - `A  vibenight-pieces  <server IPv4>   Proxied`
3. **Run the setup** (about 3 minutes):
   ```bash
   scp deploy/setup.sh root@<server-ip>:/root/
   ssh root@<server-ip> bash /root/setup.sh
   ```
   It prints the projector and admin URLs, with the admin key. The key lives in
   `/opt/vibenight/.data/admin-key`.
4. **Check it:** open `https://vibenight.limitcycle.ai/` on a phone, and
   `https://vibenight.limitcycle.ai/host?key=…` on the projector machine. To skip
   the click-for-sound step on a dedicated projector, launch Chrome with
   `--autoplay-policy=no-user-gesture-required --kiosk`.

**Deploying engine changes:** `ssh root@<server-ip> bash /opt/vibenight/deploy/update.sh`.
Library pieces show up on their own about 15 s after they merge.

**Logs:** `journalctl -u vibenight -f` (and `-u caddy`).

## Afterwards

- Copy `.data/stats.json` and `.data/settings.json` off the server if you want the night's ratings.
- Delete the two DNS records, then delete the server in the Hetzner console.
- Without the records, the names fall back to the wildcard, so remove them before
  anything else ends up served there.
