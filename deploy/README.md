# Running vibenight on a server

The plan: put it on a small VPS (e.g. Hetzner) for the night under two
subdomains, then tear it down. Nothing here has been deployed yet.

## Why two hostnames

Pieces are untrusted code from the party. They're served from a second origin
(`vibenight-pieces.…`), so they can't read the engine's page, storage or
WebSocket. The WebSocket also refuses connections from any other origin.

## Steps (Debian/Ubuntu)

1. Create DNS A records for `vibenight.<domain>` and `vibenight-pieces.<domain>` pointing at the box.
2. Install Node 22, git and Caddy.
3. Get the code and an admin key:
   ```bash
   sudo useradd --system --home /opt/vibenight vibenight
   sudo git clone https://github.com/qemqemqem/vibenight /opt/vibenight
   cd /opt/vibenight && sudo npm ci --omit=dev
   sudo mkdir .data && sudo chown vibenight .data
   ```
4. Copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`, put in your hostnames, then `sudo systemctl reload caddy`.
5. Copy `deploy/vibenight.service` to `/etc/systemd/system/`, put in your hostnames, then
   `sudo systemctl enable --now vibenight`.
6. `sudo journalctl -u vibenight` prints the projector and admin URLs (the key is in `/opt/vibenight/.data/admin-key`).

`--sync 15` keeps a separate clone in `.data/library-repo` and pulls it every
15 s, so merged pieces appear on their own. The engine checkout in
`/opt/vibenight` changes only when you `git pull` and restart it yourself.

## The projector

Any browser pointed at `https://vibenight.<domain>/host?key=…`, full-screen.
To skip the click-for-sound step on a dedicated machine, launch Chrome with
`--autoplay-policy=no-user-gesture-required --kiosk`.

## Afterwards

`sudo systemctl disable --now vibenight`, delete the DNS records, and destroy the box.
Copy `.data/stats.json` off first if you want the night's ratings.
