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
- **Admin phone:** 🚫 veto and ⚡ build-next on every wish.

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

Wishes are saved in `.data/forge.json`. Forged pieces sit in `library/` as
untracked folders: keep the good ones by opening a PR, delete the rest.
