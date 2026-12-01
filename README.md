# vibenight

A party engine for vibecoding together. Everyone builds little visuals, toys and
games and opens pull requests. Each one merges itself once its checks pass, then
shows up in the rotation on the big screen. Phones are the remote (rate, skip,
linger, pick what's next, react) and the game controller.

- **`engine/`**: the server, the projector page, the phone page, the SDK and CI. Maintainers only.
- **`library/`**: the pieces. One folder each, with a `vibe.yaml`.

## Make something

Read **[AGENTS.md](AGENTS.md)**. It's the whole contract, written so your
coding agent can follow it. In short:

```bash
npm install && npx playwright install chromium
npm run new -- my-thing       # starter piece in library/my-thing/
npm run dev -- my-thing       # loop it with virtual phones
npm run check -- my-thing     # what CI checks
# open a PR; it merges itself when the checks pass
```

## Run the party

```bash
npm install
npm start                     # serves ./library and prints the URLs
npm run party                 # same, but keeps pulling main so merged pieces appear on their own
```

The server prints:

- **Projector**: `http://localhost:7070/host?key=…`. Open it full-screen on the projector machine and click once to enable sound.
  Keys: `→` next · `P` pause · `H` hide the current piece · `R` reload it · `Q` toggle a QR code.
- **Phones**: `http://<lan-ip>:7070/`. Print a QR code for this.
- **Admin**: the phone URL plus `?key=…`. That phone gets host controls (next, pause, hide, play anything now).
- **Dev view**: the projector plus virtual phones side by side.

The admin key lives in `.data/admin-key` (or set `ADMIN_KEY`). Ratings and stats are kept in `.data/stats.json`.

Pieces are served from a second port (7071), so they run on their own origin
and can't touch the engine's page, storage or socket.

### Config

| env | default | |
|---|---|---|
| `PORT` | 7070 | main origin: phones, projector, WebSocket |
| `PIECES_PORT` | 7071 | pieces origin |
| `PUBLIC_URL` | `http://<lan-ip>:7070/` | the URL phones should open |
| `PIECES_ORIGIN` | same host, `PIECES_PORT` | set it when pieces get their own domain |
| `ADMIN_KEY` | random, saved in `.data/` | needed for the projector page and admin phones |
| `LIBRARY_DIR` | `./library` | |
| `DATA_DIR` | `./.data` | |

With `--sync N` (`npm run party` uses 15), the server keeps a separate clone in
`.data/library-repo` and runs `git pull` on it every N seconds. Only the library
changes under a running server; engine code changes only when you redeploy.

To host it on a server instead of a laptop, see [deploy/README.md](deploy/README.md).

## How merging works

`.github/workflows/vibe-gate.yml` runs on every PR from the base branch's copy
(`pull_request_target`), so a PR can't change its own checks. It posts two
statuses that branch protection requires:

- `vibenight/policy`: the PR only touches pieces its author owns, and `vibe.yaml` is valid.
- `vibenight/smoke`: the piece loads in a headless projector page with fake players and doesn't crash, freeze or stay blank.

Library-only PRs that pass are squash-merged by the workflow. Engine changes
need a login in `.github/MAINTAINERS` and are merged by hand.

The checks guard against accidents and keep the engine safe. They aren't a
fortress against a determined collaborator with push access: the real security
boundary is that the server never runs library code. Pieces run only in
browsers, on their own origin.

## Tests

```bash
npm test
```
