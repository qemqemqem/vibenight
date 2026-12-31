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
| Watch-only projector | `http://localhost:7070/host` | Anyone can open this: the same show, without the host controls. |
| Phones | `http://<lan-ip>:7070/` | Print a QR code for this. Everyone opens it. |
| Admin phone | the phone URL + `?key=…` | Host controls and ⚙️ Settings, on your own phone. |
| Dev view | `http://localhost:7070/dev?key=…` | Projector plus virtual phones side by side. |
| Pieces | `http://localhost:7071/` | Open any piece on its own. |

The key lives in `.data/admin-key` (or set `ADMIN_KEY`). Without it, `/host` still
plays the show but only watches: no Pin, Skip, library, player list, settings, 🔑 or admin keys
(`D` debug, `Q` QR code and `R` reload still work; there `Q` and the **QR** button
show or hide the code on that screen only).

**🔓 Unlock with a password.** Put a password in `.data/unlock-password` (or set
`UNLOCK_PASSWORD`) and a watch-only projector gets a 🔓 button. The right password
gives that screen the admin key, so it has the host controls from then on, reloads
included. Without a password there's no 🔓. Keep the password out of git: the repo is public.

**Several projectors** can run at once (a second room, a TV by the bar). Each
runs the piece with the same player input and the same random seed, so games
stay in step. Phones and results follow the first projector opened with the
key; if it closes, the next one takes over. A watch-only screen leads only while
no keyed projector is up.

**Library mode:** move the mouse and press **📚 Library** (or `L`) to pick what
plays from an alphabetical grid. The pick stays on screen until you pick another:
there's no time limit and no time bar, and a game starts again when it ends.
**📌 Pin** (or `K`) starts Library mode with whatever's on now, without restarting
it. Press it again, or **↩ Back to rotation** in the library, to go back to the
rotation. While it's on, 📌 stays faintly in its place when the other buttons fade.

**Projector keys:** `→` next · `K` pin · `X` skip · `D` debug · `P` pause · `H` hide the current piece · `R` reload it · `L` library · `U` players · `W` the podium after this piece · `A` edit-access requests · `Q` QR code · `M` mute · `S` settings · `Esc` close. Moving the mouse over the top-left shows 📌 Pin, ⏭ Skip, 🐞, 📚 Library, 👥, 🏆, ⚙️, 🔑, **QR** and 🔊 buttons there.

**Party points:** games give the phones that played them points, which add up over
the night. Every couple of games, the screen shows the podium for about ten
seconds, and sometimes a highlight from an earlier game before it. Everyone sees
their own total and place on their phone.
- **🏆** (or `W`, or "Show the podium after this" on an admin phone) brings it up
  after the current piece. Press it again to take that back.
- The scores start over by themselves once nobody has scored for 8 hours. To do it
  now, press **Start party points over from zero** at the bottom of ⚙️ Settings.
- The show never comes in Library mode, unless you ask for it. `→` skips it.
- What counts as a game's points, and how games register highlights, is in
  AGENTS.md, Party points and highlights.

**"Contribute on GitHub!"** shows in white just under those buttons, with a link
to the repo (it opens in a new tab), on watch-only screens too. It comes and goes
with the buttons, moves aside while the player list, library or settings are
open, and doesn't show when the server has no GitHub repo (see `REPO_URL`).

**🔊 Mute** (or `M`) silences that screen only, and any screen can use it,
watch-only ones too. It's remembered in that browser across reloads, and while
muted the pace label at the bottom right shows 🔇. Pieces make their sound in their own frame,
so the SDK there does the muting: it suspends the piece's AudioContexts and
mutes its audio and video elements.

**The player list on the projector:** move the mouse and press 👥 (or `U`). The
button shows how many phones are connected. The list drops down from the
top-left and shows every connected phone:
- **Playing** in the current piece, each with their player colour; a player
  whose phone has dropped out shows 📴 offline while they keep their slot (20 s).
- **Not playing:** phones on the remote, dimmed.
- **Booted** (see below).

Each row shows when that phone last did something (`now`, `12s`, `5m`, `2h`,
ticking live): controller input, reactions, votes, requests, joins.
Merely being connected doesn't count. It also shows their ⏭ skip and ⏳ linger
(🔁 again) votes on the current piece, the emoji their vote is, a pending 🙋 Play next
request, their GitHub login and 🔑 for an admin phone. Only keyed projectors
get the list; watchers and phones never do.

**Boot** takes a phone out:
- it leaves the current piece, so the piece sees it leave and its slot frees up;
- its skip and linger votes and its Play next request are dropped;
- until its owner taps Rejoin it doesn't count as a phone in the room: not for
  the skip votes needed, the pace, or a game's minimum players. Booting a ghost
  phone (left open in someone's pocket) can therefore complete a skip vote
  that's already in;
- the phone shows "The host took this phone out" with a **Tap to rejoin**
  button. Until then the server ignores everything it sends, so its controller
  can't drop it back in, and a reload or reconnect keeps it booted.

It isn't a ban. Rejoin brings them straight back: if they were playing and the
same piece is still on, they drop back into it mid-round (nothing restarts);
otherwise they're back on the remote and can join the next piece as usual. A
restart of the server forgets boots.

**🔑 Edit-access requests:** guests don't need push access to make pieces.
Anyone with a GitHub account can fork the repo and open a pull request from the
fork, and it's checked and merged just like a branch (see
[How merging stays safe](#how-merging-stays-safe)). Push access is a shortcut
for regulars: they can push branches here without a fork. They ask for it with
a GitHub issue form,
[`.github/ISSUE_TEMPLATE/access-request.yml`](../.github/ISSUE_TEMPLATE/access-request.yml):
- **Asking:** the bottom of the phone page has "✍️ Want to make pieces? Ask for
  edit access on GitHub", for everyone. It opens the form in a new tab with their
  name and GitHub login (if they gave one) filled in. GitHub has them sign in first.
- **Where requests land:** issues labelled `access-request`, titled
  `Edit access: <login or name>`. The issue's author is the account to add,
  unless they wrote another login in the form.
- **Seeing them:** move the mouse and press 🔑 (or `A`) on the projector. It opens
  the open requests on GitHub in a new tab. Its badge counts them, using GitHub's
  public search API at most every 5 minutes. Only keyed projectors have it.
- **Granting:** at https://github.com/qemqemqem/vibenight/settings/access, press
  **Add people** and enter their login, or run
  `gh api -X PUT repos/qemqemqem/vibenight/collaborators/<login>`. GitHub emails
  them an invitation, which they accept there or at
  https://github.com/qemqemqem/vibenight/invitations. Then close the issue.
- **Which repo:** the one the server runs from (`git remote get-url origin`, in the
  ssh or https form), or `REPO_URL`. If that isn't a GitHub repo, the link and 🔑
  don't show.

**⏭ Skip on the projector** (or `X`) moves on at once: it doesn't wait for the
phones' [skip votes](#skip-votes). It's greyed out in Library mode, where you pick
what's next.

**Admin phone:**
- Next now, Pause, and Hide this.
- In the library: ⚡ Now plays any piece immediately (in Library mode, it stays on); Hide and Unhide take pieces in and out of the rotation.
- ⚙️ Settings.

## 🎧 Let pieces hear the music

Press **V** (or 🎧) on the projector to let pieces react to what the laptop hears: levels, bass / mid / treble,
beats and a tempo guess (`vn.hearing`, `vn.onBeat`; see AGENTS.md). It's off until you turn it on, only that
screen listens, and nothing is recorded, played back or sent anywhere: just the numbers go to the piece.

- **This laptop's sound** (Spotify, YouTube, a Strudel tab): Chrome's share picker opens. On Windows pick
  **Entire screen** and switch on **Also share system audio**, then click **Hide** on the sharing bar. A
  screen share needs a click each time, so after the projector reloads press V again.
- **A microphone or audio input**: Chrome asks once, then the panel lists every input. This one comes back
  by itself after a reload.
- **No screen share:** install [VB-Cable](https://vb-audio.com/Cable/), set Spotify's output to **CABLE
  Input** (Windows Settings → Sound → App volume and device preferences), and pick **CABLE Output** in the
  panel. You won't hear Spotify yourself unless you also tick "Listen to this device" on CABLE Output.

The projector at `http://localhost` already counts as secure, so this works without https.

## Live settings

Open ⚙️ Settings on the admin phone, or on the projector itself: move the
mouse and a ⚙️ button appears in the top-left, or press `S`. Every change
applies immediately and is saved to `.data/settings.json`, so it survives restarts. You can also edit that
file before starting. Run lengths apply from the next piece; everything else
applies at once.

The grey line at the top of Settings is the commit the server runs and how old
it is (`fe29640 · 10m ago`; hover for its message), so you can see at a glance
whether a merge has reached the server.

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
| A newcomer adds | 10 s | A new phone arriving, or someone joining the game, mid-piece adds this much time (once per phone per piece). 0 = off. |
| Skip votes needed | 0.5 | Share of connected phones that must vote skip. |
| Skip votes speed up | 2 | Each skip vote speeds the clock: × (1 + this × votes / votes needed). 0 = votes only skip. |
| Linger adds | 15 s | Time each linger vote adds to a timer piece. |
| Linger cap | 1× | How much lingering can stretch a run (1 = up to double). |
| **What plays** | | |
| Party | Everything | Limits the room to one party's pieces: the shuffle, requests and the phones' library. You can still play anything from the library. The parties are the files in `parties/`; a piece joins with the party's slug in its `tags` (see AGENTS.md, Parties). |
| 👀 Vibes · 🧸 Toys · 🎮 Games | all on | Which kinds rotate. Games only gives a WarioWare-style run of party games; Vibes only gives background mode. "Play next" requests play whatever their kind. |
| A phone is idle after | 5 min | Only Vibes play while no phone is in use. A closed or locked phone stops counting by itself, usually within a minute; one left open stops after this long untouched. |
| **Party points** | | |
| Podium after every | 2 games | The show between games comes after this many games that gave points or registered a highlight. 0 = only when you ask for it. |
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
   with the phones' votes and lingers, down with 👎 and skips, and up for
   recently built pieces.

**With no phone in use, 2 and 3 pick only Vibes.** Toys and games come back with the
next piece once someone opens the page or touches their phone. If there are no Vibes
to play (the party has none, or they're turned off), the other kinds keep playing.

**Every emoji is a reaction and a vote.** A phone's vote on a play is the value
of the last emoji it sent during that play that has one: one vote per phone per
play, and its button stays lit on the phone.

| Emoji | Vote |
|---|---|
| 😍 | +2 |
| 🔥 ❤️ 👍 👏 🎉 😂 🤯 | +1 |
| 😱 💀 | none (a reaction only) |
| 👎 | −1.5 |

The values live in `engine/web/emoji.js`. Every tap also floats on the screen
with the sender's name and reaches the piece through `vn.onReact` (each phone
can send at most 4 a second).

**After a play, its players rate it.** Once the play is over and its controller
has closed, each phone that played it gets a sheet: 😍 👍 👎 (their vote so far
is lit), then **Play next game** (join the next play that takes players, now or
when one comes up) or **Go back**. It closes itself after 15 s. A rating there
replaces the phone's vote on that play, even though the play has finished.

**Votes can be taken back.** A second tap on ⏭ Skip or ⏳ Linger (🔁 Again)
withdraws it, and a linger vote takes back the seconds it added.

Pieces needing more players than there are phones connected are skipped. A
piece that crashes twice is benched until someone pushes a fix.

### Pace

Each piece's clock runs faster in a quiet room and slower in a busy one.
Controller input, reactions, linger votes and joins all count. A small
label at the right end of the time bar shows the current speed.

### Skip votes

Phones vote with ⏭ Skip. A second tap takes a vote back.

- **Votes needed:** N = max(1, ⌈skip share × connected phones⌉). With the
  default 0.5 that's 1 vote for 1–2 phones, 2 for 3–4, 3 for 5–6, and 5 for 10.
  At N votes the piece is skipped. The projector's own Skip isn't a vote: it
  moves on at once.
- **Each vote speeds it up:** the clock runs at the room's pace × (1 + speed-up
  × votes / N). With the default 2, one vote of three is 1.67×, two are 2.33×.
  In a quiet room that's on top of the 1.75×.
- **Self-ending games** aren't paced by the room, but skip votes speed up
  their time cap the same way. The game's own play is untouched, so the cap
  matters only for long games; N votes still skip it at once.
- **On screen:** the vote pill at the bottom centre says who's voting, in
  vote order: `⏭ Skip 2/3 · Ada · Bo   ⏩ faster`.
  - A name is in the player's colour if they're playing the current piece, and
    white otherwise. After three names it's `+N`.
  - Linger votes get a pill of their own below it: `⏳ +30s · Cy` (the time
    they've added) on a timer piece, `🔁 Again 1/3 · Cy` on a self-ending one.
  - A taken-back vote quietly drops out.
  - The pace label shows the combined speed (`⏩ 1.7× · skip votes`), and the
    phones' Skip button shows `1/3 · faster`.
- **Each new vote pops up** for about 3 s just above the pill: "Ada wants to
  skip ⏭", "Bo wants more time ⏳", "Cy wants it again 🔁".
  - At most three show at once, and a newer one pushes the oldest out.
  - Taking a vote back doesn't pop, and neither does the same person voting
    again within 10 s.
  - Nothing pops once the piece is ending.
- **When the votes skip a piece,** the screen says who for 5 s, over the
  switch to the next piece: `⏭ Skipped by Ada, Bo` (after three names,
  `+2 more`). The host's Skip and `→` aren't votes, so they say nothing.
- While the full-size info box (intro, lobby) is wide enough to reach the
  pill, the pill and its pops slide right to clear it. Pieces see the pill as
  `vn.overlays.votes`. The pops may briefly cover the piece, like reaction floats.
- In Library mode the clock is held, so votes don't speed the piece up (the pill
  doesn't say faster); N phone votes restart it, and the screen says
  `⏭ Restarted by Ada, Bo`.

## Server config

Set these as environment variables.

| env | default | |
|---|---|---|
| `PORT` | 7070 | Main origin: phones, projector, WebSocket. |
| `PIECES_PORT` | 7071 | Pieces origin. |
| `PUBLIC_URL` | `http://<lan-ip>:7070/` | The URL phones should open. |
| `PIECES_ORIGIN` | same host, `PIECES_PORT` | Set this when pieces get their own domain. |
| `ADMIN_KEY` | random, saved in `.data/` | Needed for the projector's host controls and admin phones. |
| `UNLOCK_PASSWORD` | `.data/unlock-password`, if any | The projector's 🔓 password: unlocks the host controls on a screen opened without the key. |
| `LIBRARY_DIR` | `./library` | |
| `DATA_DIR` | `./.data` | Admin key, settings, stats, party points and highlights (`scoreboard.json`, `highlights/`), the synced clone. |
| `SYNC_REPO` | this repo's `origin` | What `npm run party` clones. |
| `REPO_URL` | the server checkout's `origin`, if it's on GitHub | The GitHub repo behind the phones' edit-access link, the projector's 🔑 and its "Contribute on GitHub!" link (`https://github.com/owner/repo`, or the ssh form). Empty turns them off. |

`npm run party` runs a supervisor:
- It keeps a live clone of `main` in `.data/live` (your working checkout is never
  touched), pulls every 15 s and runs the server from it.
- New and updated pieces show up on their own.
- Changes to the projector, phone page or SDK make every connected browser reload.
- Changes to server code restart the server, running `npm ci` first if
  dependencies changed. Browsers reconnect and reload.
- Settings, stats and the admin key live in `.data/` and survive restarts.

`npm start` serves your own checkout instead, for testing local changes.

Vote totals, play counts and every emoji each piece has ever had are kept in
`.data/stats.json`. An emoji counts once per phone per play, so mashing it
doesn't inflate the number. The intro box shows a piece's top emoji counts,
👎 included (`🔥 212 · 😂 40 · 😍 31`), the phones' library cards its top
three, and the result box the phones' votes on that play. A stats file from
before this loads as it was: its 😍 / 👍 / 👎 ratings seed the emoji counts and
become the vote total, so every piece keeps its rotation weight.

## On a real server

See [deploy/README.md](../deploy/README.md): a dedicated Hetzner box at
vibenight.limitcycle.ai behind Cloudflare, set up by one script
(`deploy/setup.sh`), with the security reasoning.

## How merging stays safe

`.github/workflows/vibe-gate.yml` runs on every PR from the base branch's copy
(`pull_request_target`), so a PR can't rewrite its own checks. It posts two
statuses that branch protection requires:

- **`vibenight/policy`** (`engine/ci/policy-core.js`):
  - every file is under `library/<slug>/`, unless the author has push access or is
    in `.github/MAINTAINERS`;
  - a new piece's author is the PR author;
  - existing pieces are changed only by their author or `editors`, even when
    main's vibe.yaml is broken (the owner is read from its `author:` line; with
    none, only maintainers can change the folder);
  - `vibe.yaml` is valid;
  - size limits hold, and no file name has a control character in it;
  - the changed pages and scripts pass cheap safety checks
    (`engine/ci/scan-core.js`, a few milliseconds). They block only
    near-certain malice:
    - crypto-miners (`stratum+tcp://` pool addresses, known miner scripts);
    - code hidden in an encoded string and run (`eval(atob(…))`, Dean
      Edwards' packer);
    - cookies set for a whole domain (`domain=example.com`), which other
      limitcycle.ai sites would receive;
    - fields that ask the browser for a saved password, a one-time code or
      card details (`autocomplete="current-password"`, `cc-*`), passkey
      prompts (`navigator.credentials`) and crypto-wallet requests
      (`eth_requestAccounts` and the like).

    Anything with a plausible honest use only gets a note, in a collapsed
    section at the end of the bot comment: password-style fields (a secret word
    on a phone), forms that post to another site, `top.location` navigation
    (the projector's sandbox stops it anyway), `eval` of a long string (webpack
    dev builds), service workers, obfuscated code, and the like. Each block in
    the comment says what was found, why it isn't allowed, what to do instead,
    and how to appeal.
- **`vibenight/smoke`** (`engine/ci/smoke.js`): the piece loads in a headless
  projector with fake phones and doesn't crash, freeze or stay blank.

PRs that pass are squash-merged by the workflow, engine changes included. Engine
changes need push access to the repo or a login in `.github/MAINTAINERS`. A PR
that changes `.github/workflows/` can't be merged with the workflow's token, so
merge that one by hand.

**When the safety check is wrong**, a maintainer adds the `safety-ok` label to
the PR (`gh pr edit <n> --add-label safety-ok`). That reruns the gate, the
safety check's blocks become notes ("approved by a maintainer"), and the PR
merges as usual once smoke passes. Taking the label off reruns it again.
- It waives the safety check and nothing else: engine files, authorship,
  ownership, limits, symlinks and file names still apply.
- It counts only when someone in `.github/MAINTAINERS` added it. GitHub lets
  anyone with triage or write access label a PR, and that includes
  collaborators who can push.
- It covers the commits it was added to. A new push (or a reopen) takes it
  off, so a maintainer looks again.
- Other labels, and labels on closed PRs, don't run the gate.

**PRs from forks** go through the same gate. Anyone with a GitHub account can
fork the repo and open one, no push access needed. GitHub's "approve workflows
from first-time contributors" setting applies to the `pull_request` event, not
`pull_request_target`, so their PRs are checked and merged without waiting for
anyone. The `pull_request_target` allow rule below has to cover fork PRs too.
(As of December 2026 every PR has come from a collaborator, so the first
stranger's PR is the real test.) The PR template
(`.github/pull_request_template.md`) and `CONTRIBUTING.md` point contributors
at the README and AGENTS.md.

**The repo must allow `pull_request_target`.** Since December 2, 2026, GitHub
blocks that event in public repositories by default. Without an allowing policy,
every run fails at startup ("GitHub restricts `pull_request_target` on public
repositories by default") and no PR gets checked or merged. Fix it in the repo's
**Settings → Actions → Policies** (workflow execution protections): add an event
rule that allows `pull_request_target`. The workflow is built for that event: it
runs the base branch's code, and only reads the PR's files.

These checks guard against accidents and the openly malicious, and keep the
engine safe. They aren't a fortress: anyone determined can write around a
pattern check. The real boundary is that the server never runs library code:
pieces run only in browsers, on their own origin, sandboxed away from the
engine's page and socket.

The pieces origin adds a few backstops, since every piece shares it:
- It refuses service worker scripts (browsers mark them `Service-Worker: script`),
  so no piece can install a worker that outlives it.
- It sends a `Permissions-Policy` that turns off passkeys, sign-in and payment
  prompts. Otherwise a page on a limitcycle.ai subdomain could ask for a
  limitcycle.ai passkey.
- Static serving never follows a symlink out of the library and never
  redirects off-site.
- It refuses a vibe.yaml over 64 KB.
- Compiling TypeScript is capped at 5 MB and 10 s per file.

What no check stops: a piece can still read and write the localStorage that all
pieces share, and set cookies by less obvious code. A separate registrable
domain for pieces (not a limitcycle.ai subdomain) would close both.

## Tests

```bash
npm test
npm run check -- <slug>   # what CI runs for a piece
```
