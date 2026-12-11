# Running vibenight on its own server

The plan: a small dedicated Hetzner box, used for nothing else, serving
**vibenight.limitcycle.ai** (phones and projector) and
**vibenight-pieces.limitcycle.ai** (the pieces), behind Cloudflare. It can stay
up all the time: it keeps itself on the latest `main`.

**Open to everyone.** Anyone can open the phone page, and anyone can open the
projector page (`/host`) to watch the show. The admin key only adds the host
controls (Pin, Skip, the library, the player list and Boot, settings,
next/pause/hide), on the projector (`/host?key=…`) or on a phone (`/?key=…`).

**Merging happens on GitHub, not here.** The `vibe-gate` workflow checks every PR
on GitHub's own runners and merges library PRs that pass. The server takes no
part in that and holds no GitHub credentials; it just notices the new `main`
within 15 s.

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
- **It runs whatever is on `main`, which only accepts PRs.** The service keeps
  a live clone of `main` (in `.data/live`), pulls it every 15 s and runs the
  server from it. New pieces and browser code go live by themselves, and
  server-code changes restart it.
  - `main` is protected: PRs only, CI required, and engine files can only be
    changed by maintainers.
  - The supervisor in `/opt/vibenight` is root-owned and read-only to the service.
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
   - **Type:** the smallest shared-vCPU type (CPX11, 2 vCPU, 2 GB) is plenty: the
     server only serves files and relays messages, and uses about 100 MB.
   - **Location:** Hillsboro, OR. It's the closest to the Bay Area, and every button
     press goes phone → server → projector, so distance is input lag.
     - Hetzner's US prices roughly tripled in June 2026, to about $20/month for a CPX11.
     - A box in Germany costs a few dollars but adds about 150 ms to every press,
       which racing and action games feel.
   - **Image:** Ubuntu 24.04.
   - **SSH key:** add one, including the laptop's (`~/.ssh/id_ed25519.pub`) if Claude is to run the setup.
   - Optionally, add a Hetzner Cloud Firewall with the same rules as below (TCP 22
     from anywhere; TCP 80/443 from Cloudflare's ranges).
2. **Point DNS at it** in Cloudflare (limitcycle.ai → DNS). These records
   override the `*` wildcard, which points at the main limitcycle server:
   - `A  vibenight         <server IPv4>   Proxied`
   - `A  vibenight-pieces  <server IPv4>   Proxied`

   No other Cloudflare changes are needed. limitcycle.ai already has SSL **Full
   (strict)**, **Always Use HTTPS off** (Caddy gets its certificate over plain HTTP
   through the proxy) and a cache rule that follows `Cache-Control`. The server
   marks everything `no-cache`, so new pieces are never served stale. WebSockets
   pass through the proxy.
3. **Run the setup** (about 3 minutes):
   ```bash
   scp deploy/setup.sh root@<server-ip>:/root/
   ssh root@<server-ip> bash /root/setup.sh
   ```
   It prints the URLs and the admin key. The key lives in
   `/opt/vibenight/.data/admin-key`.
4. **Check it:**
   - `https://vibenight.limitcycle.ai/` on a phone;
   - `https://vibenight.limitcycle.ai/host` on any screen, to watch;
   - `https://vibenight.limitcycle.ai/host?key=…` on the projector you run, for the host controls.

   To skip the click-for-sound step on a dedicated projector, launch Chrome with
   `--autoplay-policy=no-user-gesture-required --kiosk`.

**Updates are automatic:** anything merged to `main` is live within about 15 s
(browsers reload themselves, and the server restarts if its own code changed).
`deploy/update.sh` is only needed when the supervisor or the deploy files change.

**Logs:** `journalctl -u vibenight -f` (and `-u caddy`).

## The transcription page (optional)

`https://vibenight.limitcycle.ai/transcription?key=<admin key>` is for the host
only. Space turns it on: the screen goes red and the mic streams through the
server to Deepgram, which transcribes it live. Lines go on screen and into
`.data/transcripts/<time>.md`. It turns itself off after 90 s, with a big
10-second countdown first; Space during the countdown gives you another 90 s.

When a session ends, the transcript goes to a headless Claude Code (Opus 5.5)
running in its own clone, `.data/scribe/repo`. It works out which changes were
asked for, and its subagents open a PR for each one: library PRs that pass CI
merge themselves, and engine PRs wait for a maintainer. The page lists each run
and its PR links (logs: `.data/scribe/logs/`).

Its keys go in `/etc/vibenight/transcribe.env` (root-only, loaded by the
drop-in `/etc/systemd/system/vibenight.service.d/transcribe.conf`):

```
DEEPGRAM_API_KEY=…        # live transcription
SCRIBE_GITHUB_TOKEN=…     # fine-grained token: qemqemqem/vibenight only, Contents + Pull requests read/write
```

Restart with `systemctl restart vibenight` after changing them. The server
removes both from its environment at startup, so forge builders never see them.
The agent also uses the forge's `ANTHROPIC_API_KEY` and Claude Code, and needs
`gh` (installed by setup.sh). Without the token, transcripts are still saved,
but no agent runs.

This puts a GitHub token on the box, the one exception to "no tokens" above.
It can only push branches and open PRs on this repo, and `main` stays protected.

## Taking it down

- Copy `.data/stats.json` and `.data/settings.json` off the server if you want the ratings.
- Delete the two DNS records, then delete the server in the Hetzner console.
- Without the records, the names fall back to the wildcard, so remove them before
  anything else ends up served there.
