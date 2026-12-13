# The forge: wishes that come true

An opt-in add-on for a party: guests wish for a piece (or a remix of what's on
screen) from their phones, the room 🔥-votes, and a local Claude Code session
builds the top wish. It's checked like a PR and then plays next, credited to
whoever wished for it.

Off by default. Nothing changes for a normal `npm start` or `npm run party`.

## Run it

```bash
npm start -- --forge                       # or FORGE=1 npm start
FORGE_AUTHOR=your-github-login npm start -- --forge
FORGE_BUILDER=fake npm start -- --forge    # rehearse without spending anything
```

- `FORGE_AUTHOR`: the GitHub login built pieces are signed with (default: `git config github.user`).
  It stays in vibe.yaml for GitHub's sake, but the screen, the phones and the
  library show a wished piece as by whoever wished it (its `lineage.json`).
- `FORGE_BUILDER`: `claude` (default), `fake` (copies a template, for testing) or `off` (collect wishes only).
- `FORGE_CLAUDE`: the Claude Code command, if `claude` isn't on the PATH.
- `FORGE_EFFORT`: Claude Code's `--effort` for each build (default `high`, about 12 minutes a wish).
  Avoid `xhigh`: its builds think for about 20 minutes before writing anything and hit the 25-minute cap.
- `FORGE_MAX_TURNS` (default 120) and `FORGE_MODEL` (default: Claude Code's own).
- `FORGE_PARALLEL`: how many wishes build at once (default 2).
- `FORGE_STALL_MINUTES` (default 10): a build with no word from Claude Code for
  this long is stopped. Healthy builds go quiet for up to about 5 minutes.
- `FORGE_BUDGET_USD`: stop building once the last 24 hours of builds cost this
  much (a build that was killed before reporting its cost counts as $3). Off by default.
- `FORGE_CANARY=1`: after the forge's code or its build settings change, build
  one small test piece before any guest's wish, and stop if it fails. Off by
  default: each test build costs about what a wish does.
- `FORGE_KEEP=0`: don't open PRs for built pieces (see Keeping pieces below).

`npm run party` runs the latest `main` from a separate clone, so it doesn't have
the forge unless it's merged there. Use `npm start -- --forge` on this branch.

## What guests see

- **Phone:** a ✨ forge panel with **Make a wish** and **Remix "<what's on>"**, the
  wish being built with its live progress, and the top wishes with 🔥 vote
  buttons. Each phone can have two wishes waiting. A wish starts with its
  author's vote.
- **Projector:** a strip on the right showing what's being built ("Writing
  index.html…") and the top three wishes. While a forged piece plays it says who
  wished for it.
- **Your wishes (phone):** every wish you made or added a "yes, and" to, with
  where it is: its place in line, the build's progress ("Writing index.html… ·
  6 min in · usually ~12 min"), ready (▶ plays it next, and "saved for good" once
  its PR merged), or why it didn't happen. A failure says whose fault it was: 😿
  the piece didn't pass its checks (try wishing it differently), or 🔧 the forge
  broke (the wish keeps its place and is built once the forge is fixed).
- **When the forge stops,** phones show one calm line ("🔧 The forge broke and is
  resting until the host fixes it. Wishes are saved…") and the projector's strip
  says "The forge is resting · your wishes are saved".
- **Admin phone:** 🚫 veto and ⚡ build-next on every wish, and a 🔑 Forge health
  card: building or stopped and why, the last good build, what builds cost in
  the last 24 hours, the last 8 builds, whether pieces are being saved to
  GitHub, and **Retry now** / **Pause building**.
- **Admin projector:** a red "The forge stopped" banner with the reason and a
  **Retry forge** button, only when something stopped it (not when the host paused it).

## How a wish is built

1. Every 2 s, if nothing is building, the wish with the most 🔥 is picked
   (⚡ jumps the line; ties go to the oldest).
2. A temp folder gets copies of AGENTS.md, the SDK, the templates, and for a
   remix the piece being remixed. The builder never sees the repo.
3. `claude -p` runs there with only Read, Write, Edit, Glob and Grep: no shell,
   no web. The wish is passed as a quoted creative brief, not as instructions.
4. The result must have a valid vibe.yaml signed by `FORGE_AUTHOR` and pass the
   same headless smoke test as CI. If it fails, Claude gets one try to fix it.
5. It's copied into `library/wish-…/`. The server's scan sees a new piece and
   plays it next.

> **Known gap (accepted for now).** The temp folder isn't a jail. With the
> current flags the builder can read and write files anywhere the server's user
> can, so a wish that steers it can leak a file into a piece or write straight
> into `library/`, skipping the checks. A canary test confirmed both. That's fine
> with trusted friends; before taking wishes from strangers, switch the builder
> to `--restricted --strict-mcp-config --tools Read,Edit,Write,Glob,Grep
> --permission-prompts none` (details in `claudeBuild()` in
> `engine/server/forge.js`).

Wishes are saved in `.data/forge.json`, with the forge's health (see below).

## When it breaks

A failed build is one of two kinds:

- **The wish's:** the builder ran, but the piece fails its checks. The wish is
  marked failed and its author is told to try wishing it differently. This says
  nothing about the forge's health.
- **The forge's:** Claude Code crashed, stalled, or hit the 25-minute cap. The
  wish goes back in line with its votes (after 3 such tries it's set aside), and
  its wishers are told it wasn't their wish's fault. **Two in a row stop the
  forge** (the breaker): nothing new starts until the host taps Retry, which also
  puts the wishes the forge gave up on in the last day back in line.

Other stops: the budget (`FORGE_BUDGET_USD`), a builder that can't start (not
signed in, `claude` missing), a failed test build (`FORGE_CANARY`), and the
host's own Pause. A stop survives a restart. `GET /api/forge/health` gives the
public state; with `?key=<admin key>` (not through a tunnel) it adds the host's
detail: reasons, costs, recent builds and GitHub.

## Keeping pieces

With the scribe's GitHub token (`SCRIBE_GITHUB_TOKEN`, Contents and Pull
requests on this repo), the forge's keeper (`engine/server/forge-keeper.js`)
opens a PR for each piece it builds, from its own clone in
`.data/forge-git/repo`: branch `forge/<slug>`, only that folder. The PR goes
through vibe-gate like any other and merges itself; the live clone's next pull
then swaps the untracked folder for the tracked one. Every 10 minutes it also
sweeps the live clone for untracked `library/wish-*` folders that have no PR
yet, so a failed push or a restart can't lose a piece, and follows its open
PRs. A PR whose checks fail, or a token that isn't `FORGE_AUTHOR`'s (the PRs
would fail the author check), shows on the admin card. Without a token, forged
pieces stay untracked folders: keep the good ones by opening a PR.
