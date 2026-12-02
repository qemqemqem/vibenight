# Hosting a vibenight

Everything the person running the projector needs: starting the server, the
admin controls, the live settings, and how merging is kept safe. For making
pieces, see the [README](../README.md) (humans) and [AGENTS.md](../AGENTS.md)
(coding agents).

## Run it

```bash
npm install
npm run party      # runs the latest main: pulls every 15 s; merges go live on their own (see below)
npm start          # same, but serves your local ./library and never pulls
npm run dev -- <slug>   # loop one piece, for building it
```

With [just](https://just.systems), the [justfile](../justfile) has the
everyday commands. `just up` runs party mode in the background, and `just down`
stops it. `just status` shows what's playing and which commit of main is live,
and `just urls` prints the links. Run `just` to list the rest.

**Friends who aren't on your wifi:** `just funnel` puts the server on the
internet with [Tailscale Funnel](https://tailscale.com/kb/1223/funnel). Port 443
goes to the main server and 8443 to the pieces. It prints the main page and
phone page links to share. `just funnel-off` takes it off again. While the
funnel is on, `just up` and `just restart` keep giving out the public links.
Without them, a remote screen can't load any piece.

The server prints its URLs:

| | URL | what it's for |
|---|---|---|
| Projector | `http://localhost:7070/host?key=…` | Full-screen this on the projector machine and click once for sound. |
| Phones | `http://<lan-ip>:7070/` | Print a QR code for this. Everyone opens it. |
| Admin phone | the phone URL + `?key=…` | Host controls and ⚙️ Settings, on your own phone. |
| Dev view | `http://localhost:7070/dev?key=…` | Projector plus virtual phones side by side. |
| Pieces | `http://localhost:7071/` | Open any piece on its own. |

The key lives in `.data/admin-key` (or set `ADMIN_KEY`).

**Several projectors** can run at once (a second room, a TV by the bar). Each
runs the piece with the same player input and the same random seed, so games
stay in step. Phones and results follow the first projector opened; if it
closes, the next one takes over.

**The library on the projector:** move the mouse and press 📚 (or `L`) to pick
what plays from an alphabetical grid. The pick stays on screen, with no time
limit and replaying when it ends, until you pick another or press **↩ Back to rotation**.

**Projector keys:** `→` next · `P` pause · `H` hide the current piece · `R` reload it · `L` library · `Q` QR code · `S` settings · `Esc` close. Moving the mouse shows 📚, ⚙️ and **QR** buttons in the top-left.

**Admin phone:**
- Next now, Pause, and Hide this.
- In the library: ⚡ Now plays any piece immediately; Hide and Unhide take pieces in and out of the rotation.
- ⚙️ Settings.

## Live settings

Open ⚙️ Settings on the admin phone, or on the projector itself: move the
mouse and a ⚙️ button appears in the top-left, or press `S`. Every change
applies immediately and is saved to `.data/settings.json`, so it survives restarts. You can also edit that
file before starting. Run lengths apply from the next piece; everything else
applies at once.

| setting | default | what it does |
|---|---|---|
| **Run length** | | |
| Shortest run | 30 s | Timer pieces run at least this long at 1× pace, whatever their vibe.yaml says. |
| Longest run | 60 s | Timer pieces are capped at this. |
| Game cap | 300 s | Self-ending games are stopped by this time. |
| Lobby length | 0 | Join countdown for games; 0 = each game decides (usually 20 s). Joining stays open after it, up to the game's player limit. |
| **Pace** | | |
| Quiet-room speed | 1.75× | Clock speed when no phone is interacting. |
| Busy-room speed | 0.5× | Clock speed with three or more engaged phones. |
| End idle games after | 20 s | Self-ending games with players end after this long without input; 0 = never. |
| **Votes** | | |
| Skip votes needed | 0.5 | Share of connected phones that must vote skip. |
| Linger adds | 15 s | Time each linger vote adds to a timer piece. |
| Linger cap | 1× | How much lingering can stretch a run (1 = up to double). |
| **What plays** | | |
| 👀 Vibes · 🧸 Toys · 🎮 Games | all on | Which kinds rotate. Games only gives a WarioWare-style run of party games; Vibes only gives background mode. "Play next" requests play whatever their kind. |
| **Projector** | | |
| Show the join QR code | off | A QR code for the phone page in the bottom-right. Also the **QR** button and the `Q` key on the projector. |
| **Rotation** | | |
| New pieces play next | on | A piece that was just merged or updated jumps the queue. |
| Recent-piece boost | 3× | Extra shuffle weight for recently built pieces; 0 = off. |
| Counts as recent for | 30 min | How long the boost takes to fade. |
| Pause between pieces | 1 s | Time from one piece ending to the next one loading. |

The definitions live in `engine/server/settings.js`; adding a knob there adds it to the phone.

### How the rotation picks

Phones show the real lineup under **Up next**: the shuffle pick is rolled ahead
of time, so what they see is what plays.

1. Someone's **Play next** request, in order, one slot per phone.
2. **Fresh** pieces: merged or updated since they last played.
3. A weighted **shuffle** that avoids the last three pieces. The weight goes up
   with 🔥/👍 ratings and lingers, down with 👎 and skips, and up for recently
   built pieces.

Pieces needing more players than there are phones connected are skipped. A
piece that crashes twice is benched until someone pushes a fix.

### Pace

Each piece's clock runs faster in a quiet room and slower in a busy one.
Controller input, reactions, ratings, linger votes and joins all count. A small
label at the right end of the time bar shows the current speed.

## Server config

Set these as environment variables.

| env | default | |
|---|---|---|
| `PORT` | 7070 | Main origin: phones, projector, WebSocket. |
| `PIECES_PORT` | 7071 | Pieces origin. |
| `PUBLIC_URL` | `http://<lan-ip>:7070/` | The URL phones should open. |
| `PIECES_ORIGIN` | same host, `PIECES_PORT` | Set this when pieces get their own domain. |
| `ADMIN_KEY` | random, saved in `.data/` | Needed for the projector page and admin phones. |
| `LIBRARY_DIR` | `./library` | |
| `DATA_DIR` | `./.data` | Admin key, settings, stats, the synced clone. |
| `SYNC_REPO` | this repo's `origin` | What `npm run party` clones. |

`npm run party` runs a supervisor:
- It keeps a live clone of `main` in `.data/live` (your working checkout is never
  touched), pulls every 15 s and runs the server from it.
- New and updated pieces show up on their own.
- Changes to the projector, phone page or SDK make every connected browser reload.
- Changes to server code restart the server, running `npm ci` first if
  dependencies changed. Browsers reconnect and reload.
- Settings, stats and the admin key live in `.data/` and survive restarts.

`npm start` serves your own checkout instead, for testing local changes.

Ratings and play counts are kept in `.data/stats.json`.

## On a real server

See [deploy/README.md](../deploy/README.md): a dedicated Hetzner box at
vibenight.limitcycle.ai behind Cloudflare, set up by one script
(`deploy/setup.sh`), with the security reasoning.

## How merging stays safe

`.github/workflows/vibe-gate.yml` runs on every PR from the base branch's copy
(`pull_request_target`), so a PR can't rewrite its own checks. It posts two
statuses that branch protection requires:

- **`vibenight/policy`** (`engine/ci/policy-core.js`):
  - every file is under `library/<slug>/`;
  - a new piece's author is the PR author;
  - existing pieces are changed only by their author or `editors`;
  - `vibe.yaml` is valid;
  - size limits hold.
- **`vibenight/smoke`** (`engine/ci/smoke.js`): the piece loads in a headless
  projector with fake phones and doesn't crash, freeze or stay blank.

Library-only PRs that pass are squash-merged by the workflow. Engine changes
need a login in `.github/MAINTAINERS` (deputize someone by adding theirs) and
are merged by hand.

These checks guard against accidents and keep the engine safe. They aren't a
fortress against a determined collaborator with push access. The real boundary
is that the server never runs library code: pieces run only in browsers, on
their own origin, sandboxed away from the engine's page and socket.

## Tests

```bash
npm test
npm run check -- <slug>   # what CI runs for a piece
```
