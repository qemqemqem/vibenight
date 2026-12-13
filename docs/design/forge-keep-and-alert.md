# The forge: keep every piece, and speak up when it breaks

*Proposal, 2026-12-12. Built the same day, with one change: instead of an
off-site push (ntfy), phones show the status of your own wishes ("Your wishes")
and admin phones get a forge health card. The canary and the budget are opt-in
(`FORGE_CANARY=1`, `FORGE_BUDGET_USD`) because each costs money. How it works
now: [docs/FORGE.md](../FORGE.md).*

On 2026-12-11 the forge built 16 pieces from guests' wishes. Then it broke and
failed 11 more. Two things went wrong, and this proposal fixes both:

1. **The 16 pieces existed only on the server**, as untracked folders in the
   live clone. Re-cloning the live checkout or taking the box down would have
   lost them. They were copied into git by hand the next day (#103).
2. **Nobody was told the forge was broken.** At 20:40 a change (#99) made every
   build think for about 20 minutes before writing a file. The 25-minute limit
   then killed each build. Wishes are built one at a time, so the forge failed
   from 20:40 until 01:15. During that time:
   - the projector's forge strip showed the same stage line for 20 minutes
     at a stretch;
   - each wisher's phone said *"Your wish didn't come out right this time. Try
     wishing it a different way?"*, which blamed the wish. So guests reworded
     their wishes and sent them again: Anna sent hers three times and Nad sent
     theirs twice, and every copy failed;
   - the host only noticed that "stuff wasn't getting built".

   #104 sets the effort back to `high`. This proposal is about the next time
   something breaks, whatever the cause.

## Part 1: every forged piece goes to GitHub on its own

**Goal:** a forged piece is on GitHub within minutes of being built. It goes
through the same checks as any other PR, and nobody has to do anything by hand.

**How it works:**
1. The forge builds a piece, and it plays at once from the live library, as it
   does now. Nothing changes for the room.
2. A small *keeper* (`engine/server/forge-keeper.js`) opens a PR. It's plain
   code, not a Claude session:
   - it works in its own clone, `.data/forge-git/` (like the scribe's
     `.data/scribe/repo`);
   - it makes a branch `forge/<slug>` from `origin/main`, copies the piece
     folder in, commits it as `Forge: <title> (wished by <names>)` and pushes it;
   - it runs `gh pr create`. The PR body gives the wish, who wished it, the
     remix parent and how long the build took.
3. vibe-gate checks the PR and merges it.
4. The live clone's next `git reset --hard` swaps the untracked folder for the
   tracked copy, which has the same bytes. `reset --hard` overwrites untracked
   files that are in its way, so the pull can't get stuck on them. (The rescue
   PR on 2026-12-12 tested exactly this.)
5. If the PR's checks fail, it stays open and Part 2 tells the host.

**A sweep catches anything missed.** At startup and every 10 minutes, the
keeper lists the untracked `library/wish-*` folders in the live clone. It opens
a PR for any folder that doesn't have one yet. This covers:
- a failed push;
- an expired token;
- a restart halfway through.

On its own, the sweep would have saved the 16 pieces from 2026-12-11.

**Credentials:** reuse `SCRIBE_GITHUB_TOKEN`. It's a fine-grained token for this
repo only, with Contents and Pull requests set to read/write, and it's already
on the box. The keeper hands it only to its own `git` and `gh` calls, never to
the builder (`index.js` already strips it from the environment). Its owner (`qemqemqem`) is also the forge's `FORGE_AUTHOR`, so these
PRs pass the gate's rule that a new piece's author must be the PR's author. The
token expires around 2027-01-09, close to the planned takedown. When it fails
with a 401, that should raise an alert (Part 2).

**Keep everything, or only the good ones?** Keep everything. A forged piece is
about 70 KB. The room's 👎 already lowers a piece's rotation weight, and a piece
can be set to `enabled: false` later. *(Another option: open the PR only once
the piece's first play scores above zero. That's more moving parts for little
gain.)*

**Rejected:** building into `.data/forged/`, outside the git checkout, and
having the library scan read both folders. That avoids untracked files, but it
still doesn't get the pieces onto GitHub, and they're still lost at takedown.

## Part 2: say when it's broken, and to whom

### Telling a broken forge from a bad wish

A *wish failure* is the wish's own bad luck: the piece failed its checks twice.
A *forge failure* is the machine's fault:
- the build hit the time limit;
- Claude Code exited with an error;
- the builder couldn't start;
- the API refused the request;
- the keeper couldn't push.

On 2026-12-11 every failure was a forge failure, and every guest was told it
was a wish failure.

### Catching it early

| Signal | Fires when | On 2026-12-11 it would have fired at |
|---|---|---|
| **Stalled build** | A build makes no tool call (no read, write or edit) for 10 minutes. Healthy builds pause for up to about 5 minutes: 3.1 before #99, and 4.6 at `high` and 5.0 at `medium` in the 2026-12-12 tests. The xhigh stalls lasted 17–20 minutes. | 20:50, 15 minutes before the first timeout |
| **Failures in a row** | 2 forge failures in a row | 21:30 |
| **Canary after a deploy** | `forge.js` changed, so the server builds one tiny test wish ("a single bouncing ball") that guests never see. It fires if that build stalls (as above) or hasn't passed within 20 minutes. | 20:50, before any guest's wish was hurt |
| **Builder can't run** | Already handled: the builder pauses (`off-setup`). Today that's only a log line. | n/a |
| **Keeper problems** | The push failed, the PR failed its checks, or the token was refused | n/a |

The canary is the strongest guard: it tests the change itself, not the guests'
wishes. It costs one small build (about $2 at `high`) each time the forge's
code or settings change.

### What happens next

1. **Circuit breaker.** After 2 forge failures in a row, the forge stops picking
   up wishes. Waiting wishes stay `open`; they don't become `failed`. A wish
   that died from a forge failure goes back into the queue with its votes. It
   restarts when the host taps **Retry forge** or a canary passes.
2. **Wishers hear the truth:**
   - for a wish failure (as now): "😿 Your wish didn't come out. Try wishing it
     a different way?";
   - for a forge failure: "🔧 The forge broke while building your wish. It's
     not your wish's fault. It's saved and will be built once the forge is
     fixed."
3. **The room sees it.** The projector's forge strip says "🔧 The forge is
   resting: your wishes are saved", not a stage line that never moves.
4. **The host is told.** The host may not be looking at a screen, so there are
   two ways:
   - **In the room**, on the projector's admin view and on admin phones: a red
     banner with the reason ("3 builds in a row hit the 25-minute limit since
     20:40"), and buttons for **Retry forge** and **Pause forge**. ⚙️ Settings
     gets a forge health line: the last success, the median build time, and
     failures in a row.
   - **Off-site, as a push to Andrew's phone**: one message when an incident
     starts and one when it's fixed, never one per failed wish. The options:
     - **ntfy.sh (recommended).** The server sends a plain HTTPS POST to a
       secret topic, and the ntfy app on the phone shows it. No account or SDK
       is needed, and the topic name goes in `/etc/vibenight/forge.env`.
       Messages pass through ntfy's public server, so they hold the reason and
       a link, never the wish text.
     - **A GitHub issue assigned to `qemqemqem`.** The GitHub app notifies him.
       This needs Issues permission added to the token.
     - **A Discord webhook** into a channel he watches.
5. **For tools:** `GET /api/forge/health` returns the same health data as JSON,
   so a Claude session (or the morning summary) can check it.

### Testing it without spending money

`FORGE_BUILDER=fake` already exists. Add two more modes:
- `fake-stall`: never writes a file;
- `fake-crash`: exits with an error.

Unit tests can then cover the watchdog, the breaker, the re-queue, both phone
messages and the alert throttle. The keeper gets a test against a local bare
git remote, with `gh` stubbed out.

## Build order

1. **Keeper and sweep** (Part 1). This stops the losses.
2. **Sorting failures by kind, re-queueing, and honest phone messages.** This
   stops guests blaming their own wishes.
3. **Watchdog, breaker, and the projector and admin banners.**
4. **The off-site push.** Andrew picks the channel.
5. **The canary after deploys.**

Steps 1–3 need no new accounts. Step 4 needs one decision: which channel.
